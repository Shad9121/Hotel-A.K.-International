// Offer tests. They need TEST_DATABASE_URL and they empty that database's bookings, rooms, prices and offers.
const { test, describe, before, after } = require("node:test");
const assert = require("node:assert");
const { Client } = require("pg");
const { startServer, testDatabaseUrl } = require("./helpers");
const { migrate } = require("../db/migrate");
const { hashPassword } = require("../src/admin/auth");

const day = (offset) => new Date(Date.now() + offset * 86400000).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

describe("offers", { skip: !testDatabaseUrl() && "set TEST_DATABASE_URL to run" }, () => {
    let server, db, cookie;
    const page = async (url, headers = {}) => (await fetch(server.base + url, { headers })).text();
    const post = (url, data, headers = {}) => fetch(server.base + url, { method: "POST", redirect: "manual", body: new URLSearchParams(data), headers });
    const offer = { name: "New Year offer", kind: "percent", amount: "15", start: day(0), end: day(7), line: "Welcome the New Year with us.", rooms: "deluxe" };
    const add = (changes = {}, headers = { cookie }) => post("/admin/offers", { ...offer, ...changes }, headers);
    const stay = { arrive: day(5), leave: day(7), adults: "2", children: "0", rooms: "2" };
    const guest = { name: "Test Guest", phone: "90000 00000", email: "", city: "Ranchi", address: "", arrivalTime: "", idType: "aadhaar", note: "" };
    const book = (price, key) => post("/book/confirm", { ...stay, ...guest, type: "deluxe", price, requestKey: String(key).padStart(32, "0") });
    const rooms = () => page(`/book/rooms?${new URLSearchParams(stay)}`);
    const count = async () => (await db.query("SELECT count(*)::int AS n FROM offers")).rows[0].n;
    const idOf = async (name) => (await db.query("SELECT id FROM offers WHERE name = $1", [name])).rows[0].id;
    const turn = async (name, way) => post(`/admin/offers/${await idOf(name)}/${way}`, {}, { cookie });
    const empty = () => db.query("TRUNCATE bookings, online_bookings, rooms, room_prices, offers, admin_sessions, admins RESTART IDENTITY CASCADE");

    before(async () => {
        await migrate(testDatabaseUrl());
        db = new Client({ connectionString: testDatabaseUrl() });
        await db.connect();
        await empty();
        await db.query("INSERT INTO rooms (number, type) VALUES ('101','deluxe'), ('102','deluxe'), ('103','deluxe'), ('104','deluxe'), ('105','deluxe'), ('201','suite')");
        await db.query("INSERT INTO room_prices (type, price) VALUES ('deluxe', 1800), ('suite', 3500)");
        await db.query("INSERT INTO admins (username, password_hash) VALUES ('owner', $1)", [await hashPassword("a-test-password")]);
        server = await startServer({ DATABASE_URL: testDatabaseUrl() });
        cookie = (await post("/admin/login", { username: "owner", password: "a-test-password" })).headers.get("set-cookie").split(";")[0];
    });
    after(async () => {
        server.stop();
        await empty();
        await db.end();
    });

    test("without an offer there is no popup and no struck price", async () => {
        const html = await rooms();
        assert.doesNotMatch(html, /class="offer"|class="offer-strip"|<s class="old">/);
        assert.match(html, /₹1,800 \+ taxes/);
    });

    test("only the logged-in owner can add an offer, and only a sensible one", async () => {
        assert.strictEqual((await add({}, {})).status, 303);
        assert.strictEqual((await add({}, { cookie, origin: "https://example.com" })).status, 403);
        const wrong = [{ name: "" }, { kind: "free" }, { amount: "0" }, { amount: "91" }, { amount: "1.5" },
            { kind: "rupees", amount: "1800" }, { start: "soon" }, { end: day(-1), start: day(-3) },
            { start: day(3), end: day(2) }, { rooms: "" }, { rooms: "penthouse" }, { rooms: "standard" }];
        for (const changes of wrong) {
            assert.strictEqual((await add(changes)).status, 400, JSON.stringify(changes));
        }
        assert.strictEqual(await count(), 0);
    });

    test("a running offer lowers the price and opens a popup on the booking pages", async () => {
        const saved = await add();
        assert.match(saved.headers.get("location"), /offerSaved/);
        const html = await rooms();
        assert.match(html, /class="offer"[\s\S]*New Year offer[\s\S]*15% off[\s\S]*Deluxe Room/);
        assert.match(html, /class="offer-strip"/);
        assert.match(html, /<s class="old">₹1,800<\/s> <span class="visually-hidden">Offer price <\/span>₹1,530 \+ taxes/);
        assert.match(html, /<s class="old">₹7,200<\/s>[\s\S]{0,80}₹6,120 \+ taxes/);
        assert.doesNotMatch(html, /<s class="old">₹3,500/, "the suite is not in this offer");
        assert.match(await page("/book"), /class="offer"/);
        assert.match(await page("/admin/offers", { cookie }), /New Year offer[\s\S]*Running/);
    });

    test("only one offer can be on for any date", async () => {
        const clash = await add({ name: "Second", start: day(7), end: day(9) });
        assert.strictEqual(clash.status, 409);
        assert.match(await clash.text(), /New Year offer[\s\S]*already runs on these dates/);
        assert.match((await add({ name: "Later", start: day(20), end: day(25), amount: "50" })).headers.get("location"), /offerSaved/);
        assert.match(await rooms(), /₹1,530 \+ taxes/, "an offer that has not started changes nothing");
        await assert.rejects(db.query(
            "INSERT INTO offers (name, kind, amount, start_date, end_date, rooms) VALUES ('x','percent',10,$1,$1,'{deluxe}')", [day(1)]),
        { code: "23P01" });
    });

    test("a website booking gets the offer price, a front desk booking does not", async () => {
        const made = await book("1530", 1);
        assert.strictEqual(made.status, 303);
        const confirmed = await page(made.headers.get("location"));
        assert.match(confirmed, /Offer<\/dt><dd>New Year offer/);
        assert.match(confirmed, /₹6,120 \+ taxes/);
        const room = (await db.query("SELECT id FROM rooms WHERE number = '105'")).rows[0].id;
        await post("/admin/bookings", { guest_name: "Walk In", phone: "90000 11111", room_id: room, check_in: day(1), check_out: day(2), adults: "1" }, { cookie });
        const { rows } = await db.query("SELECT guest_name, price_per_night, offer_name FROM bookings WHERE guest_name = 'Walk In' OR offer_name IS NOT NULL ORDER BY id LIMIT 3");
        assert.deepStrictEqual(rows.map((r) => [r.price_per_night, r.offer_name]),
            [[1530, "New Year offer"], [1530, "New Year offer"], [1800, null]]);
        assert.match(await page("/admin/bookings", { cookie }), /New Year offer/);
        assert.match(await page("/admin/bookings.csv", { cookie }), /"1530","3060","New Year offer"/);
    });

    test("turning the offer off brings back the usual price, and the guest is told", async () => {
        await turn("New Year offer", "off");
        assert.doesNotMatch(await rooms(), /class="offer"|<s class="old">/);
        const late = await book("1530", 2);
        assert.strictEqual(late.status, 409);
        assert.match(await late.text(), /price of this room has just changed[\s\S]*name="price" value="1800"/);
        assert.match((await turn("New Year offer", "on")).headers.get("location"), /offerOn/);
        assert.match(await rooms(), /₹1,530 \+ taxes/);
    });

    test("a rupee discount bigger than a later, lower price is left out", async () => {
        await turn("New Year offer", "off");
        await add({ name: "Flat", kind: "rupees", amount: "300" });
        assert.match(await rooms(), /₹300 off[\s\S]*₹1,500 \+ taxes/);
        await db.query("UPDATE room_prices SET price = 250 WHERE type = 'deluxe'");
        assert.doesNotMatch(await rooms(), /class="offer"|<s class="old">/);
    });
});
