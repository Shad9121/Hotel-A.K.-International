// Attendance tests. They need TEST_DATABASE_URL and they empty that database's staff and logins.
const { test, describe, before, after } = require("node:test");
const assert = require("node:assert");
const { Client } = require("pg");
const { startServer, testDatabaseUrl } = require("./helpers");
const { migrate } = require("../db/migrate");
const { hashPassword } = require("../src/admin/auth");

const dayAt = (offset) => new Date(Date.now() + offset * 86400000).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const today = dayAt(0);

describe("staff attendance", { skip: !testDatabaseUrl() && "set TEST_DATABASE_URL to run" }, () => {
    let server, db, cookie, id;
    const get = (url, headers = { cookie }) => fetch(server.base + url, { headers, redirect: "manual" });
    const page = async (url) => (await get(url)).text();
    const post = (url, fields = {}, headers = { cookie }) => fetch(server.base + url, {
        method: "POST", redirect: "manual", headers, body: new URLSearchParams(fields),
    });
    const addStaff = (fields) => post("/admin/attendance/staff",
        { name: "Test Person", phone: "90000 00001", job: "Reception", joined_on: dayAt(-10), ...fields });
    const marks = async () => (await db.query("SELECT staff_id, to_char(day, 'YYYY-MM-DD') AS day, status FROM attendance ORDER BY day, staff_id")).rows;
    const mark = (status, date = today, staff = id) => post("/admin/attendance/mark", { date, staff_id: staff, status });
    const count = async () => (await db.query("SELECT count(*)::int AS n FROM staff")).rows[0].n;

    before(async () => {
        await migrate(testDatabaseUrl());
        db = new Client({ connectionString: testDatabaseUrl() });
        await db.connect();
        await db.query("TRUNCATE attendance, staff, admin_sessions, admins RESTART IDENTITY CASCADE");
        await db.query("INSERT INTO admins (username, password_hash) VALUES ('owner', $1)", [await hashPassword("a-test-password")]);
        server = await startServer({ DATABASE_URL: testDatabaseUrl() });
        cookie = (await post("/admin/login", { username: "owner", password: "a-test-password" }, {})).headers.get("set-cookie").split(";")[0];
    });
    after(async () => {
        server.stop();
        await db.end();
    });

    test("only the logged-in owner can see or change staff", async () => {
        assert.strictEqual((await get("/admin/attendance", {})).status, 303);
        assert.strictEqual((await get("/admin/attendance.csv", {})).status, 303);
        const person = { name: "Intruder", phone: "90000 00009", job: "Other", joined_on: today };
        assert.strictEqual((await post("/admin/attendance/staff", person, {})).status, 303);
        assert.strictEqual((await post("/admin/attendance/staff", person, { cookie, origin: "https://example.com" })).status, 403);
        assert.strictEqual(await count(), 0);
    });

    test("staff can be added once, with sensible details only", async () => {
        for (const wrong of [{ name: "" }, { phone: "abc" }, { job: "Owner" }, { joined_on: dayAt(1) }, { joined_on: "2026-02-30" }]) {
            assert.strictEqual((await addStaff(wrong)).status, 400, JSON.stringify(wrong));
        }
        assert.strictEqual((await addStaff()).status, 303);
        assert.strictEqual((await addStaff({ name: "test person" })).status, 409);
        assert.strictEqual(await count(), 1);
        id = (await db.query("SELECT id FROM staff")).rows[0].id;
        assert.match(await page("/admin/attendance/staff"), /Test Person/);
    });

    test("a mark is saved, changed and removed", async () => {
        await mark("present");
        await mark("half_day");
        assert.deepStrictEqual(await marks(), [{ staff_id: id, day: today, status: "half_day" }]);
        assert.match(await page("/admin/attendance"), /class="half_day" name="status" value="" aria-pressed="true"/);
        await mark("");
        assert.deepStrictEqual(await marks(), []);
    });

    test("no marks for the future, before joining or with unknown words", async () => {
        for (const res of [await mark("present", dayAt(1)), await mark("present", dayAt(-11)), await mark("sick"), await mark("present", today, 999999)]) {
            assert.match(res.headers.get("location"), /msg=attendanceInvalid/);
        }
        assert.deepStrictEqual(await marks(), []);
    });

    test("marking the rest present keeps what was already marked", async () => {
        await addStaff({ name: "Second Person", phone: "90000 00002" });
        await mark("leave");
        await post("/admin/attendance/rest", { date: today });
        assert.deepStrictEqual((await marks()).map((row) => row.status), ["leave", "present"]);
    });

    test("the monthly report and Excel file count each person's days", async () => {
        const month = today.slice(0, 7);
        assert.match(await page(`/admin/attendance/report?month=${month}`), /title="Leave"/);
        await addStaff({ name: "=HYPERLINK(1)", phone: "90000 00003" });
        const res = await get(`/admin/attendance.csv?month=${month}`);
        assert.match(res.headers.get("content-disposition"), new RegExp(`attendance-${month}\\.csv`));
        const csv = await res.text();
        assert.match(csv, /"Test Person","\t90000 00001","Reception","0","0","1","0"/);
        assert.match(csv, /"\t=HYPERLINK\(1\)"/);
    });

    test("a person who left keeps their records and stays out of later days", async () => {
        await post(`/admin/attendance/staff/${id}/left`);
        assert.match(await page("/admin/attendance/staff"), /Left on/);
        assert.strictEqual((await marks()).length, 2);
        // Pretend they left some days ago
        await db.query("UPDATE staff SET left_on = $1 WHERE id = $2", [dayAt(-3), id]);
        assert.ok(!(await page("/admin/attendance")).includes("Test Person"));
        assert.ok((await page(`/admin/attendance?date=${dayAt(-5)}`)).includes("Test Person"));
        await post(`/admin/attendance/staff/${id}/back`);
        assert.ok((await page("/admin/attendance")).includes("Test Person"));
    });
});
