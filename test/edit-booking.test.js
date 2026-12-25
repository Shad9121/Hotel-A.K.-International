// Changing a booking from the admin panel. Needs TEST_DATABASE_URL and empties that database.
const { test, describe, before, after, beforeEach } = require("node:test");
const assert = require("node:assert");
const { Client } = require("pg");
const { startServer, testDatabaseUrl } = require("./helpers");
const { migrate } = require("../db/migrate");
const { hashPassword } = require("../src/admin/auth");

const day = (offset) => new Date(Date.now() + offset * 86400000).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const ROOM = { deluxe: 1, deluxe2: 2, suite: 3, noPrice: 4 };

describe("edit booking", { skip: !testDatabaseUrl() && "set TEST_DATABASE_URL to run" }, () => {
    let server, db, cookie;

    const get = (url, headers = { cookie }) => fetch(server.base + url, { redirect: "manual", headers });
    const post = (url, data, headers = { cookie }) => fetch(server.base + url, {
        method: "POST", redirect: "manual", body: new URLSearchParams(data), headers,
    });
    const empty = () => db.query("TRUNCATE bookings, online_bookings, rooms, room_prices, admin_sessions, admins RESTART IDENTITY CASCADE");

    // Puts a booking straight into the database and returns its id
    async function add(extra = {}) {
        const b = {
            room_id: ROOM.deluxe, guest_name: "Test Guest", phone: "90000 00000", adults: 2, children: 0, note: "",
            check_in: day(5), check_out: day(7), status: "booked", price_per_night: 1800, offer_name: "Winter", ...extra,
        };
        const names = Object.keys(b);
        return (await db.query(
            `INSERT INTO bookings (${names}) VALUES (${names.map((_, i) => `$${i + 1}`)}) RETURNING id`, Object.values(b))).rows[0].id;
    }
    const stored = async (id) => (await db.query(
        `SELECT room_id, guest_name, phone, adults, children, note, status, price_per_night, offer_name,
                to_char(check_in, 'YYYY-MM-DD') AS check_in, to_char(check_out, 'YYYY-MM-DD') AS check_out
         FROM bookings WHERE id = $1`, [id])).rows[0];
    const condition = async (id) => (await db.query("SELECT condition FROM rooms WHERE id = $1", [id])).rows[0].condition;

    // Sends the edit form as it stands for this booking, with some fields changed
    async function edit(id, changes = {}) {
        const now = await stored(id);
        return post(`/admin/bookings/${id}/edit`, {
            guest_name: now.guest_name, phone: now.phone, room_id: now.room_id, check_in: now.check_in, check_out: now.check_out,
            adults: now.adults, children: now.children, note: now.note, ...changes,
        });
    }
    const location = async (reply) => (await reply).headers.get("location") || "";

    before(async () => {
        await migrate(testDatabaseUrl());
        db = new Client({ connectionString: testDatabaseUrl() });
        await db.connect();
        await empty();
        await db.query("INSERT INTO admins (username, password_hash) VALUES ('owner', $1)", [await hashPassword("a-test-password")]);
        server = await startServer({ DATABASE_URL: testDatabaseUrl() });
        cookie = (await post("/admin/login", { username: "owner", password: "a-test-password" }, {})).headers.get("set-cookie").split(";")[0];
    });
    beforeEach(async () => {
        await db.query("TRUNCATE bookings, online_bookings, rooms, room_prices RESTART IDENTITY CASCADE");
        await db.query("INSERT INTO rooms (number, type) VALUES ('101','deluxe'), ('102','deluxe'), ('201','suite'), ('301','standard')");
        await db.query("INSERT INTO room_prices (type, price) VALUES ('deluxe', 2000), ('suite', 4000)");
    });
    after(async () => {
        server.stop();
        await empty();
        await db.end();
    });

    test("editing needs a login", async () => {
        const id = await add();
        assert.strictEqual((await get(`/admin/bookings/${id}/edit`, {})).headers.get("location"), "/admin/login");
        assert.strictEqual(await location(post(`/admin/bookings/${id}/edit`, { guest_name: "Intruder" }, {})), "/admin/login");
        assert.strictEqual((await stored(id)).guest_name, "Test Guest");
    });

    test("the list offers Edit only for bookings that can still change", async () => {
        const open = await add();
        const done = await add({ status: "cancelled", check_in: day(20), check_out: day(21) });
        const html = await (await get("/admin/bookings?show=all")).text();
        assert.ok(html.includes(`/admin/bookings/${open}/edit`));
        assert.ok(!html.includes(`/admin/bookings/${done}/edit`));
        for (const url of [`/admin/bookings/${done}/edit`, "/admin/bookings/999/edit", "/admin/bookings/abc/edit"]) {
            assert.match((await get(url)).headers.get("location"), /msg=changed/, url);
        }
        assert.match(await location(edit(done, { guest_name: "Other" })), /msg=changed/);
    });

    test("the edit page shows the booking, with typed text kept as text", async () => {
        const id = await add({ guest_name: '"><script>alert(1)</script>', note: "Late arrival" });
        const res = await get(`/admin/bookings/${id}/edit`);
        assert.strictEqual(res.status, 200);
        const html = await res.text();
        assert.ok(!html.includes("<script>alert(1)"));
        assert.ok(html.includes("Late arrival"));
        for (const number of ["101", "102", "201", "301"]) assert.ok(html.includes(`>${number}</b>`), number);
    });

    test("a longer stay keeps the agreed rate and offer", async () => {
        const id = await add();
        assert.match(await location(edit(id, { check_out: day(9), guest_name: "New Name", adults: "3", note: "One more night" })), /msg=edited/);
        const after = await stored(id);
        assert.deepStrictEqual([after.check_out, after.price_per_night, after.offer_name, after.guest_name, after.adults, after.note],
            [day(9), 1800, "Winter", "New Name", 3, "One more night"]);
    });

    test("a room of the same type keeps the rate, another type takes its own price", async () => {
        const id = await add();
        await edit(id, { room_id: ROOM.deluxe2 });
        assert.deepStrictEqual([(await stored(id)).room_id, (await stored(id)).price_per_night, (await stored(id)).offer_name], [ROOM.deluxe2, 1800, "Winter"]);
        await edit(id, { room_id: ROOM.suite });
        assert.deepStrictEqual([(await stored(id)).price_per_night, (await stored(id)).offer_name], [4000, null]);
        await edit(id, { room_id: ROOM.noPrice });
        assert.strictEqual((await stored(id)).price_per_night, null);
        // Nobody had arrived, so no room needs cleaning
        assert.strictEqual(await condition(ROOM.suite), "ready");
    });

    test("nights that another booking holds are refused and nothing changes", async () => {
        const id = await add();
        await add({ guest_name: "Neighbour", check_in: day(8), check_out: day(10) });
        const res = await edit(id, { check_out: day(9) });
        assert.strictEqual(res.status, 409);
        assert.match(await res.text(), /already booked/);
        assert.strictEqual((await stored(id)).check_out, day(7));
        assert.match(await location(edit(id, { check_out: day(8) })), /msg=edited/);
    });

    test("wrong details are refused", async () => {
        const id = await add();
        await db.query("UPDATE rooms SET condition = 'closed' WHERE id = $1", [ROOM.deluxe2]);
        const before = await stored(id);
        for (const wrong of [{ check_out: day(5) }, { check_in: day(-1) }, { check_out: "2027-02-31" }, { guest_name: "" }, { phone: "abc" },
            { adults: "0" }, { children: "99" }, { room_id: "55" }, { room_id: ROOM.deluxe2 }]) {
            assert.strictEqual((await edit(id, wrong)).status, 400, JSON.stringify(wrong));
        }
        assert.deepStrictEqual(await stored(id), before);
    });

    test("a staying guest keeps their check-in day and leaves the old room for cleaning", async () => {
        const id = await add({ status: "checked_in", check_in: day(-1), check_out: day(1) });
        assert.match(await location(edit(id, { check_in: day(0) })), /msg=changed/);
        assert.strictEqual((await edit(id, { check_out: day(-1) })).status, 400);
        // The form does not send a date that is fixed
        const form = { guest_name: "Test Guest", phone: "90000 00000", room_id: ROOM.suite, check_out: day(2), adults: "2", children: "0", note: "" };
        assert.match(await location(post(`/admin/bookings/${id}/edit`, form)), /msg=moved/);
        const after = await stored(id);
        assert.deepStrictEqual([after.check_in, after.check_out, after.room_id, after.status, after.price_per_night],
            [day(-1), day(2), ROOM.suite, "checked_in", 4000]);
        assert.strictEqual(await condition(ROOM.deluxe), "cleaning");
    });

    test("a staying guest cannot move into a room that is not ready or still occupied", async () => {
        const id = await add({ status: "checked_in", check_in: day(-1), check_out: day(1) });
        await db.query("UPDATE rooms SET condition = 'cleaning' WHERE id = $1", [ROOM.deluxe2]);
        assert.strictEqual((await edit(id, { room_id: ROOM.deluxe2 })).status, 400);
        // Someone who should have left yesterday is still in the suite
        await add({ guest_name: "Overstay", room_id: ROOM.suite, status: "checked_in", check_in: day(-3), check_out: day(-1) });
        assert.strictEqual((await edit(id, { room_id: ROOM.suite })).status, 409);
        assert.strictEqual((await stored(id)).room_id, ROOM.deluxe);
        assert.strictEqual(await condition(ROOM.deluxe), "ready");
    });

    test("old dates that are left alone do not block a correction", async () => {
        const overdue = await add({ status: "checked_in", check_in: day(-3), check_out: day(-1) });
        assert.match(await location(edit(overdue, { phone: "91111 11111" })), /msg=edited/);
        const noShow = await add({ room_id: ROOM.deluxe2, check_in: day(-1), check_out: day(2) });
        assert.match(await location(edit(noShow, { phone: "92222 22222" })), /msg=edited/);
    });
});
