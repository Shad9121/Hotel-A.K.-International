// Website booking tests. They need TEST_DATABASE_URL and they empty that database.
const { test, describe, before, after } = require("node:test");
const assert = require("node:assert");
const { Client } = require("pg");
const { startServer, testDatabaseUrl } = require("./helpers");
const { migrate } = require("../db/migrate");
const { hashPassword } = require("../src/admin/auth");

const day = (offset) => new Date(Date.now() + offset * 86400000).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

describe("website booking", { skip: !testDatabaseUrl() && "set TEST_DATABASE_URL to run" }, () => {
    let server, db;
    const form = (extra) => ({
        arrive: day(5), leave: day(7), adults: "2", children: "0", rooms: "1", type: "deluxe",
        name: "Test Guest", phone: "90000 00000", email: "", city: "Ranchi", address: "", arrivalTime: "14:30", idType: "aadhaar", note: "",
        ...extra,
    });
    const key = (n) => String(n).padStart(32, "0");
    const get = (url) => fetch(server.base + url, { redirect: "manual" });
    const post = (url, data, headers) => fetch(server.base + url, { method: "POST", redirect: "manual", body: new URLSearchParams(data), headers });
    const confirm = (n, extra) => post("/book/confirm", { ...form(extra), requestKey: key(n) });
    const count = async (where = "true") => (await db.query(`SELECT count(*)::int AS n FROM bookings WHERE ${where}`)).rows[0].n;

    before(async () => {
        await migrate(testDatabaseUrl());
        db = new Client({ connectionString: testDatabaseUrl() });
        await db.connect();
        await db.query("TRUNCATE bookings, online_bookings, rooms, admin_sessions, admins RESTART IDENTITY CASCADE");
        await db.query("INSERT INTO rooms (number, type) VALUES ('101','deluxe'), ('102','deluxe'), ('201','suite'), ('301','standard'), ('302','standard')");
        await db.query("INSERT INTO admins (username, password_hash) VALUES ('owner', $1)", [await hashPassword("a-test-password")]);
        server = await startServer({ DATABASE_URL: testDatabaseUrl() });
    });
    after(async () => {
        server.stop();
        await db.end();
    });

    test("the home page booking bar leads to the rooms", async () => {
        assert.match(await (await get("/")).text(), /action="\/book"/);
        const res = await get(`/book?arrive=${day(5)}&leave=${day(7)}&guests=2`);
        assert.match(res.headers.get("location"), /^\/book\/rooms\?/);
        const html = await (await get(res.headers.get("location"))).text();
        assert.match(html, /2 rooms left/);
        assert.strictEqual((await get("/book")).status, 200);
    });

    test("wrong dates and details are refused", async () => {
        for (const wrong of [{ arrive: day(-1) }, { leave: day(5) }, { leave: day(60) }, { adults: "0" }, { rooms: "3", adults: "2" }]) {
            assert.strictEqual((await post("/book/review", form(wrong))).status, 400, JSON.stringify(wrong));
        }
        for (const wrong of [{ name: "" }, { phone: "123" }, { email: "nope" }, { city: "" }, { idType: "library" }]) {
            assert.strictEqual((await confirm(99, wrong)).status, 400, JSON.stringify(wrong));
        }
        assert.strictEqual(await count(), 0);
    });

    test("another website cannot send a booking", async () => {
        const res = await post("/book/confirm", { ...form(), requestKey: key(98) }, { origin: "https://example.com" });
        assert.strictEqual(res.status, 403);
    });

    test("a booking is confirmed at once, and sending it twice books once", async () => {
        assert.strictEqual((await post("/book/review", form())).status, 200);
        const first = await confirm(1);
        assert.match(first.headers.get("location"), /^\/book\/confirmed\/AKI-/);
        const second = await confirm(1);
        assert.strictEqual(second.headers.get("location"), first.headers.get("location"));
        assert.strictEqual(await count(), 1);
        assert.match(await (await get(first.headers.get("location"))).text(), /Thank you, Test Guest/);
        assert.strictEqual((await get("/book/confirmed/AKI-AAAAAAAA")).status, 404);
    });

    test("two guests cannot both get the last room", async () => {
        const results = await Promise.all([confirm(2), confirm(3)]);
        assert.deepStrictEqual(results.map((res) => res.status).sort(), [303, 409]);
        assert.strictEqual(await count(), 2);
    });

    test("the admin panel shows the website booking, with names as plain text", async () => {
        await confirm(4, { type: "suite", name: "<script>alert(1)</script>" });
        const login = await post("/admin/login", { username: "owner", password: "a-test-password" });
        const cookie = login.headers.get("set-cookie").split(";")[0];
        for (const url of ["/admin", "/admin/bookings"]) {
            const html = await (await fetch(server.base + url, { headers: { cookie } })).text();
            assert.match(html, /Website/, url);
            assert.match(html, /AKI-/, url);
            assert.match(html, /Ranchi/, url);
            assert.ok(!html.includes("<script>alert(1)"), url);
        }
    });

    test("the open panel is told about new website bookings", async () => {
        assert.strictEqual((await get("/admin/latest?after=0")).status, 303);
        const login = await post("/admin/login", { username: "owner", password: "a-test-password" });
        const headers = { cookie: login.headers.get("set-cookie").split(";")[0] };
        const ask = async (after) => (await fetch(`${server.base}/admin/latest?after=${after}`, { headers })).json();
        const all = await ask(0);
        assert.strictEqual(all.bookings.length, 3);
        assert.deepStrictEqual(all.bookings[0], { name: "Test Guest", room: "Deluxe Room", arrive: day(5).split("-").reverse().join("-") });
        assert.deepStrictEqual((await ask(all.latest)).bookings, []);
    });

    test("several rooms share the guests", async () => {
        await confirm(5, { type: "standard", rooms: "2", adults: "3", children: "1" });
        const { rows } = await db.query("SELECT adults, children FROM bookings b JOIN rooms r ON r.id = b.room_id WHERE r.type = 'standard' ORDER BY r.number");
        assert.deepStrictEqual(rows, [{ adults: 2, children: 1 }, { adults: 1, children: 0 }]);
    });

    test("one visitor cannot make bookings without limit", async () => {
        assert.strictEqual((await confirm(6, { arrive: day(20), leave: day(21) })).status, 303);
        assert.strictEqual((await confirm(7, { arrive: day(30), leave: day(31) })).status, 429);
    });
});
