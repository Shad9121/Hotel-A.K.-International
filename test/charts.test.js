// Dashboard graph tests. They need TEST_DATABASE_URL and they empty that database's bookings, rooms and staff.
const { test, describe, before, after } = require("node:test");
const assert = require("node:assert");
const { Client } = require("pg");
const { startServer, testDatabaseUrl } = require("./helpers");
const { migrate } = require("../db/migrate");
const { hashPassword } = require("../src/admin/auth");

const day = (offset) => new Date(Date.now() + offset * 86400000).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

describe("dashboard graphs", { skip: !testDatabaseUrl() && "set TEST_DATABASE_URL to run" }, () => {
    let server, db, cookie;
    const get = (url, headers = { cookie }) => fetch(server.base + url, { headers, redirect: "manual" });
    const numbers = async () => (await get("/admin/charts.json")).json();
    const empty = () => db.query("TRUNCATE attendance, staff, bookings, online_bookings, rooms, admin_sessions, admins RESTART IDENTITY CASCADE");

    before(async () => {
        await migrate(testDatabaseUrl());
        db = new Client({ connectionString: testDatabaseUrl() });
        await db.connect();
        await empty();
        await db.query("INSERT INTO admins (username, password_hash) VALUES ('owner', $1)", [await hashPassword("a-test-password")]);
        server = await startServer({ DATABASE_URL: testDatabaseUrl() });
        const login = await fetch(`${server.base}/admin/login`, {
            method: "POST", redirect: "manual", body: new URLSearchParams({ username: "owner", password: "a-test-password" }),
        });
        cookie = login.headers.get("set-cookie").split(";")[0];
    });
    after(async () => {
        server.stop();
        await empty();
        await db.end();
    });

    test("only the logged-in owner gets the numbers", async () => {
        assert.strictEqual((await get("/admin/charts.json", {})).status, 303);
    });

    test("an empty hotel gives zeros for every day", async () => {
        const data = await numbers();
        assert.strictEqual(data.totalRooms, 0);
        assert.strictEqual(data.days.length, 30);
        assert.strictEqual(data.months.length, 12);
        assert.deepStrictEqual(data.days.at(-1), { date: day(0), rooms: 0, money: 0, present: 0, half: 0, leave: 0, absent: 0, nights: 0 });
    });

    test("bookings, their amounts and attendance are counted on the right days", async () => {
        await db.query("INSERT INTO rooms (number, type) VALUES ('101','deluxe'), ('102','deluxe')");
        await db.query(
            `INSERT INTO bookings (room_id, guest_name, phone, adults, check_in, check_out, status, price_per_night) VALUES
             (1, 'Staying', '9000000000', 1, $1, $2, 'checked_in', 1000),
             (2, 'Cancelled', '9000000000', 1, $1, $2, 'cancelled', 5000),
             (2, 'No price', '9000000000', 1, $3, $1, 'booked', NULL)`, [day(-1), day(1), day(-2)]);
        await db.query("INSERT INTO staff (name, phone, job, joined_on) VALUES ('A','900001','Kitchen',$1), ('B','900002','Kitchen',$1)", [day(-5)]);
        await db.query("INSERT INTO attendance (staff_id, day, status) VALUES (1, $1, 'present'), (2, $1, 'half_day')", [day(0)]);

        const data = await numbers();
        const [before2, yesterday, today] = data.days.slice(-3);
        assert.deepStrictEqual([before2.rooms, yesterday.rooms, today.rooms], [1, 1, 1]);
        // The stay is two nights at 1000, counted on the day it was booked; the cancelled one is left out
        assert.strictEqual(today.money, 2000);
        assert.deepStrictEqual([today.present, today.half, today.leave, today.absent], [1, 1, 0, 0]);
        const month = data.months.at(-1);
        assert.strictEqual(month.money, 2000);
        // Counted from the first booking, two days ago, not from the start of the month
        assert.strictEqual(month.nights, Math.min(3, Number(day(0).slice(8))));
    });

    test("the dashboard has the graphs", async () => {
        const html = await (await get("/admin")).text();
        assert.match(html, /id="charts"/);
        assert.match(html, /\/js\/charts\.js/);
        assert.strictEqual((await get("/js/charts.js")).status, 200);
    });
});
