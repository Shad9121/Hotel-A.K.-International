// Admin panel tests. They need TEST_DATABASE_URL and they empty that database.
const { test, describe, before, after } = require("node:test");
const assert = require("node:assert");
const { Client } = require("pg");
const { startServer, testDatabaseUrl } = require("./helpers");
const { migrate } = require("../db/migrate");
const { hashPassword } = require("../src/admin/auth");

const day = (offset) => new Date(Date.now() + offset * 86400000).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

describe("admin panel", { skip: !testDatabaseUrl() && "set TEST_DATABASE_URL to run" }, () => {
    let server, db, cookie;

    const get = (url, headers = {}) => fetch(server.base + url, { redirect: "manual", headers: { cookie: cookie || "", ...headers } });
    const post = (url, data = {}, headers = {}) => fetch(server.base + url, {
        method: "POST", redirect: "manual", body: new URLSearchParams(data), headers: { cookie: cookie || "", ...headers },
    });
    const one = async (sql) => (await db.query(sql)).rows[0];
    const booking = (extra) => ({
        guest_name: "Test Guest", phone: "90000 00000", room_id: "1", check_in: day(0), check_out: day(2), adults: "2", children: "0", ...extra,
    });

    before(async () => {
        await migrate(testDatabaseUrl());
        db = new Client({ connectionString: testDatabaseUrl() });
        await db.connect();
        await db.query("TRUNCATE bookings, online_bookings, rooms, admin_sessions, admins RESTART IDENTITY CASCADE");
        await db.query("INSERT INTO admins (username, password_hash) VALUES ('owner', $1)", [await hashPassword("a-test-password")]);
        server = await startServer({ DATABASE_URL: testDatabaseUrl() });
    });
    after(async () => {
        server.stop();
        await db.end();
    });

    test("pages and actions need a login", async () => {
        for (const url of ["/admin", "/admin/rooms", "/admin/bookings"]) {
            assert.strictEqual((await get(url)).headers.get("location"), "/admin/login", url);
        }
        await post("/admin/rooms", { number: "999", type: "suite" });
        assert.strictEqual((await one("SELECT count(*)::int AS n FROM rooms")).n, 0);
    });

    test("a wrong password is refused and the right one logs in", async () => {
        assert.strictEqual((await post("/admin/login", { username: "owner", password: "wrong" })).status, 401);
        assert.strictEqual((await post("/admin/login", { username: "nobody", password: "wrong" })).status, 401);
        const res = await post("/admin/login", { username: "owner", password: "a-test-password" });
        assert.strictEqual(res.headers.get("location"), "/admin");
        const set = res.headers.get("set-cookie");
        assert.match(set, /HttpOnly/);
        assert.match(set, /SameSite=Strict/);
        cookie = set.split(";")[0];
        assert.strictEqual((await get("/admin")).status, 200);
    });

    test("another website cannot send a form", async () => {
        const res = await post("/admin/rooms", { number: "999", type: "suite" }, { origin: "https://example.com" });
        assert.strictEqual(res.status, 403);
    });

    test("rooms can be added once", async () => {
        assert.match((await post("/admin/rooms", { number: "101", type: "deluxe" })).headers.get("location"), /roomAdded/);
        assert.match((await post("/admin/rooms", { number: "101", type: "suite" })).headers.get("location"), /roomExists/);
        assert.match((await post("/admin/rooms", { number: "102", type: "palace" })).headers.get("location"), /roomInvalid/);
        assert.match(await (await get("/admin/rooms")).text(), /101/);
    });

    test("a room cannot be booked twice for the same night", async () => {
        assert.match((await post("/admin/bookings", booking())).headers.get("location"), /booked/);
        assert.strictEqual((await post("/admin/bookings", booking({ check_in: day(1), check_out: day(3) }))).status, 409);
        // Arriving on the day the other guest leaves is allowed
        assert.match((await post("/admin/bookings", booking({ check_in: day(2), check_out: day(4) }))).headers.get("location"), /booked/);
    });

    test("wrong booking details are refused", async () => {
        for (const wrong of [{ check_in: day(-1) }, { check_out: day(0) }, { check_in: "2027-02-31" }, { guest_name: "" },
            { phone: "abc" }, { adults: "0" }, { room_id: "55" }]) {
            const res = await post("/admin/bookings", booking({ check_in: day(10), check_out: day(12), ...wrong }));
            assert.strictEqual(res.status, 400, JSON.stringify(wrong));
        }
    });

    test("names are shown as text, not run as code", async () => {
        await post("/admin/bookings", booking({ guest_name: "<script>alert(1)</script>", check_in: day(20), check_out: day(21) }));
        const html = await (await get("/admin/bookings")).text();
        assert.ok(!html.includes("<script>alert(1)"));
        assert.ok(html.includes("&lt;script&gt;alert(1)"));
    });

    test("check-in and check-out change the booking and the room", async () => {
        const later = (await one("SELECT id FROM bookings WHERE check_in > current_date + 1 ORDER BY check_in LIMIT 1")).id;
        assert.match((await post(`/admin/bookings/${later}/check-in`)).headers.get("location"), /early/);
        assert.match((await post("/admin/bookings/1/check-in")).headers.get("location"), /checkedIn/);
        assert.match((await post("/admin/bookings/1/cancel")).headers.get("location"), /changed/);
        assert.match((await post("/admin/rooms/1/delete")).headers.get("location"), /roomUsed/);
        assert.match((await post("/admin/bookings/1/check-out")).headers.get("location"), /checkedOut/);
        assert.strictEqual((await one("SELECT status FROM bookings WHERE id = 1")).status, "checked_out");
        assert.strictEqual((await one("SELECT condition FROM rooms WHERE id = 1")).condition, "cleaning");
        await post("/admin/bookings", booking({ guest_name: "Next Guest", check_out: day(1) }));
        const next = (await one("SELECT id FROM bookings WHERE guest_name = 'Next Guest'")).id;
        assert.match((await post(`/admin/bookings/${next}/check-in`)).headers.get("location"), /notReady/);
    });

    test("every page renders", async () => {
        for (const url of ["/admin", "/admin/rooms", "/admin/bookings", "/admin/bookings?show=checked_out"]) {
            assert.strictEqual((await get(url)).status, 200, url);
        }
    });

    test("bookings can be searched and filtered", async () => {
        const found = async (query) => Number((await (await get(`/admin/bookings?${query}`)).text()).match(/<strong>(\d+) bookings? found/)[1]);
        assert.strictEqual(await found("q=next+gu"), 1);
        assert.strictEqual(await found("q=9000000000&show=all"), 4);
        assert.strictEqual(await found("q=%25"), 0);
        assert.strictEqual(await found("q=%27+OR+1%3D1+--"), 0);
        assert.strictEqual(await found("show=checked_out"), 1);
        assert.strictEqual(await found("show=cancelled"), 0);
        assert.strictEqual(await found(`show=all&from=${day(15)}&to=${day(25)}`), 1);
    });

    test("the Excel file holds what the search shows, safely", async () => {
        await post("/admin/bookings", booking({ guest_name: "=1+1", check_in: day(30), check_out: day(31) }));
        const res = await get("/admin/bookings.csv?q=%3D1");
        assert.match(res.headers.get("content-type"), /text\/csv/);
        assert.match(res.headers.get("content-disposition"), /attachment; filename="?bookings-/);
        const lines = (await res.text()).split("\r\n");
        assert.strictEqual(lines.length, 2);
        assert.match(lines[0], /"Booking no","Guest","Phone"/);
        assert.ok(lines[1].includes('"\t=1+1","\t90000 00000"'), lines[1]);
        assert.strictEqual((await get("/admin/bookings.csv", { cookie: "" })).status, 303);
    });

    test("logout ends the session", async () => {
        await post("/admin/logout");
        assert.strictEqual((await get("/admin")).headers.get("location"), "/admin/login");
    });

    test("too many wrong passwords are blocked", async () => {
        cookie = "";
        for (let i = 0; i < 5; i++) await post("/admin/login", { username: "owner", password: "wrong" });
        assert.strictEqual((await post("/admin/login", { username: "owner", password: "a-test-password" })).status, 429);
    });
});
