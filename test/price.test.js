// Room price tests. They need TEST_DATABASE_URL and they empty that database's bookings, rooms and prices.
const { test, describe, before, after } = require("node:test");
const assert = require("node:assert");
const { Client } = require("pg");
const { startServer, testDatabaseUrl } = require("./helpers");
const { migrate } = require("../db/migrate");
const { hashPassword } = require("../src/admin/auth");

const day = (offset) => new Date(Date.now() + offset * 86400000).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

describe("room prices", { skip: !testDatabaseUrl() && "set TEST_DATABASE_URL to run" }, () => {
    let server, db, cookie;
    const page = async (url, headers = {}) => (await fetch(server.base + url, { headers })).text();
    const post = (url, data, headers = {}) => fetch(server.base + url, { method: "POST", redirect: "manual", body: new URLSearchParams(data), headers });
    const save = (prices, headers = { cookie }) => post("/admin/rooms/prices", prices, headers);
    const stay = { arrive: day(5), leave: day(7), adults: "2", children: "0", rooms: "2" };
    const guest = { name: "Test Guest", phone: "90000 00000", email: "", city: "Ranchi", address: "", arrivalTime: "", idType: "aadhaar", note: "" };
    const book = (price, key) => post("/book/confirm", { ...stay, ...guest, type: "deluxe", price, requestKey: String(key).padStart(32, "0") });
    const stored = async () => (await db.query("SELECT type, price FROM room_prices ORDER BY type")).rows;
    const empty = () => db.query("TRUNCATE bookings, online_bookings, rooms, room_prices, admin_sessions, admins RESTART IDENTITY CASCADE");

    before(async () => {
        await migrate(testDatabaseUrl());
        db = new Client({ connectionString: testDatabaseUrl() });
        await db.connect();
        await empty();
        await db.query("INSERT INTO rooms (number, type) VALUES ('101','deluxe'), ('102','deluxe'), ('103','deluxe'), ('104','deluxe')");
        await db.query("INSERT INTO admins (username, password_hash) VALUES ('owner', $1)", [await hashPassword("a-test-password")]);
        server = await startServer({ DATABASE_URL: testDatabaseUrl() });
        cookie = (await post("/admin/login", { username: "owner", password: "a-test-password" })).headers.get("set-cookie").split(";")[0];
    });
    after(async () => {
        server.stop();
        await empty();
        await db.end();
    });

    test("without a price the website says it is to be confirmed", async () => {
        assert.match(await page("/"), /Price per night<\/dt><dd><span class="gap">To be confirmed/);
    });

    test("only the logged-in owner can set prices, and only sensible ones", async () => {
        assert.strictEqual((await save({ price_deluxe: "1" }, {})).status, 303);
        assert.strictEqual((await save({ price_deluxe: "1" }, { cookie, origin: "https://example.com" })).status, 403);
        for (const wrong of ["0", "-5", "12.5", "100001", "free"]) {
            const res = await save({ price_suite: "3500", price_deluxe: wrong });
            assert.match(res.headers.get("location"), /priceInvalid/, wrong);
        }
        assert.deepStrictEqual(await stored(), []);
    });

    test("a saved price shows on the home page and the booking pages with the total", async () => {
        await save({ price_deluxe: "1800", price_suite: "" });
        assert.deepStrictEqual(await stored(), [{ type: "deluxe", price: 1800 }]);
        assert.match(await page("/"), /₹1,800 \+ taxes/);
        const rooms = await page(`/book/rooms?${new URLSearchParams(stay)}`);
        assert.match(rooms, /Total for 2 nights, 2 rooms<\/dt><dd>₹7,200 \+ taxes/);
        assert.match(await page("/admin/rooms", { cookie }), /name="price_deluxe" value="1800"/);
    });

    test("a booking keeps its price when the price changes later", async () => {
        const made = await book("1800", 1);
        assert.strictEqual(made.status, 303);
        await save({ price_deluxe: "2500" });
        assert.match(await page(made.headers.get("location")), /₹7,200 \+ taxes/);
        assert.match(await page("/admin/bookings", { cookie }), /₹3,600 \+ taxes/);
        assert.match(await page("/admin/bookings.csv", { cookie }), /"1800","3600"/);
    });

    test("a guest must see the new price before it is booked", async () => {
        const res = await book("1800", 2);
        assert.strictEqual(res.status, 409);
        assert.match(await res.text(), /price of this room has just changed[\s\S]*name="price" value="2500"/);
        assert.strictEqual((await db.query("SELECT count(*)::int AS n FROM online_bookings")).rows[0].n, 1);
    });

    test("a front desk booking takes the current price", async () => {
        const room = (await db.query("SELECT id FROM rooms WHERE number = '103'")).rows[0].id;
        await post("/admin/bookings", { guest_name: "Walk In", phone: "90000 11111", room_id: room, check_in: day(1), check_out: day(2), adults: "1" }, { cookie });
        const { rows } = await db.query("SELECT price_per_night FROM bookings WHERE guest_name = 'Walk In'");
        assert.deepStrictEqual(rows, [{ price_per_night: 2500 }]);
    });
});
