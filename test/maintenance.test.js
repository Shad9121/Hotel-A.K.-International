// Maintenance section of the admin panel. Needs TEST_DATABASE_URL and empties that database.
const { test, describe, before, after, beforeEach } = require("node:test");
const assert = require("node:assert");
const { Client } = require("pg");
const { startServer, testDatabaseUrl } = require("./helpers");
const { migrate } = require("../db/migrate");
const { hashPassword } = require("../src/admin/auth");

const day = (offset) => new Date(Date.now() + offset * 86400000).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const PDF = Buffer.from("%PDF-1.4 test");

describe("maintenance", { skip: !testDatabaseUrl() && "set TEST_DATABASE_URL to run" }, () => {
    let server, db, cookie;

    const get = (url, headers = { cookie }) => fetch(server.base + url, { redirect: "manual", headers });
    const post = (url, data, headers = { cookie }) => fetch(server.base + url, {
        method: "POST", redirect: "manual", body: data instanceof FormData ? data : new URLSearchParams(data), headers,
    });
    const page = async (url) => (await get(url)).text();
    const location = async (reply) => (await reply).headers.get("location") || "";
    const one = async (sql, values) => (await db.query(sql, values)).rows[0];
    const count = async (table) => (await one(`SELECT count(*)::int AS n FROM ${table}`)).n;
    const record = (id) => one(
        `SELECT m.*, c.name AS category, to_char(m.issued_on, 'YYYY-MM-DD') AS issued
         FROM maintenance m JOIN maintenance_categories c ON c.id = m.category_id WHERE m.id = $1`, [id]);
    const room = async (id = 1) => (await one("SELECT condition FROM rooms WHERE id = $1", [id])).condition;
    const history = async (id) => (await db.query("SELECT note FROM maintenance_history WHERE maintenance_id = $1 ORDER BY id", [id])).rows.map((r) => r.note).join(" | ");

    const fields = (extra = {}) => ({
        title: "AC not cooling", description: "Room stays warm", category_id: "3", location: "First floor", room_id: "",
        priority: "high", issued_on: day(0), estimated_cost: "", notes: "", assign: "none", ...extra,
    });
    // Sends the form the way the browser does when it holds files
    function multipart(values, files = []) {
        const form = new FormData();
        for (const [name, value] of Object.entries(values)) {
            for (const item of [value].flat()) form.append(name, item);
        }
        for (const [name, bytes, type] of files) form.append("files", new Blob([bytes], { type }), name);
        return form;
    }
    // Creates a record and returns its id
    async function create(extra = {}, files) {
        const reply = await post("/admin/maintenance", files ? multipart(fields(extra), files) : fields(extra));
        const id = (reply.headers.get("location") || "").match(/\/admin\/maintenance\/(\d+)/)?.[1];
        assert.ok(id, `not created: ${reply.status}`);
        return Number(id);
    }

    before(async () => {
        await migrate(testDatabaseUrl());
        db = new Client({ connectionString: testDatabaseUrl() });
        await db.connect();
        await db.query("TRUNCATE admin_sessions, admins RESTART IDENTITY CASCADE");
        await db.query("INSERT INTO admins (username, password_hash) VALUES ('owner', $1)", [await hashPassword("a-test-password")]);
        server = await startServer({ DATABASE_URL: testDatabaseUrl() });
        cookie = (await post("/admin/login", { username: "owner", password: "a-test-password" }, {})).headers.get("set-cookie").split(";")[0];
    });
    const empty = async () => {
        await db.query("TRUNCATE maintenance, maintenance_technicians, bookings, online_bookings, rooms, attendance, staff RESTART IDENTITY CASCADE");
        await db.query("DELETE FROM maintenance_categories WHERE id > 12");
        await db.query("UPDATE maintenance_categories SET active = true");
    };
    beforeEach(async () => {
        await empty();
        await db.query("INSERT INTO rooms (number, type) VALUES ('101','deluxe'), ('102','deluxe')");
        await db.query("INSERT INTO staff (name, phone, job, joined_on) VALUES ('Test Staff', '9000000001', 'Maintenance', '2020-01-01')");
    });
    after(async () => {
        server.stop();
        await empty();
        await db.query("TRUNCATE admin_sessions, admins RESTART IDENTITY CASCADE");
        await db.end();
    });

    test("nothing opens or saves without a login", async () => {
        const id = await create({}, [["a.pdf", PDF, "application/pdf"]]);
        const file = (await one("SELECT id FROM maintenance_files")).id;
        for (const url of ["", "/records", "/records.csv", "/new", `/${id}`, `/${id}/edit`, "/reports", "/reports.csv", "/categories", `/files/${file}`]) {
            assert.strictEqual((await get(`/admin/maintenance${url}`, {})).headers.get("location"), "/admin/login", url);
        }
        for (const url of ["", `/${id}/edit`, `/${id}/status`, "/categories", `/${id}/files/${file}/remove`]) {
            assert.strictEqual(await location(post(`/admin/maintenance${url}`, fields({ title: "Intruder", name: "X", status: "completed" }), {})), "/admin/login", url);
        }
        assert.strictEqual(await count("maintenance"), 1);
        assert.strictEqual((await record(id)).status, "pending");
        assert.strictEqual(await count("maintenance_files"), 1);
    });

    test("another website cannot send the form", async () => {
        const reply = await post("/admin/maintenance", fields(), { cookie, origin: "https://example.com" });
        assert.strictEqual(reply.status, 403);
        assert.strictEqual(await count("maintenance"), 0);
    });

    test("a new query is saved with its history and shown on every screen", async () => {
        // Repeated boxes are sent one by one, as the browser form does
        const id = await create({ room_id: "1", estimated_cost: "2500", custom_name: ["AC brand", "", "Empty"], custom_value: ["Sample", "ignored", ""] }, []);
        const saved = await record(id);
        assert.deepStrictEqual([saved.title, saved.category, saved.status, saved.priority, saved.room_id, saved.estimated_cost, saved.issued, saved.close_room],
            ["AC not cooling", "AC and Cooling", "pending", "high", 1, 2500, day(0), false]);
        assert.deepStrictEqual(saved.custom, [["AC brand", "Sample"]]);
        assert.match(await history(id), /created/i);
        for (const url of ["", "/records", `/${id}`]) {
            assert.ok((await page(`/admin/maintenance${url}`)).includes("AC not cooling"), url || "overview");
        }
        assert.strictEqual(await room(), "ready");
    });

    test("wrong details are refused and nothing is saved", async () => {
        for (const wrong of [{ title: "" }, { description: "" }, { category_id: "999" }, { category_id: "new", new_category: "" }, { location: "" },
            { room_id: "77" }, { priority: "extreme" }, { issued_on: day(1) }, { issued_on: "2026-02-31" }, { estimated_cost: "-5" },
            { estimated_cost: "12.5" }, { assign: "staff", staff_id: "55" }, { assign: "external", tech_name: "", tech_phone: "9000000009" },
            { assign: "external", tech_name: "Ravi", tech_phone: "abc" }, { assign: "everyone" }]) {
            const reply = await post("/admin/maintenance", fields(wrong));
            assert.strictEqual(reply.status, 400, JSON.stringify(wrong));
        }
        assert.strictEqual(await count("maintenance"), 0);
        assert.strictEqual(await count("maintenance_technicians"), 0);
    });

    test("work can go to staff, then to an outside technician, and the old choice is kept", async () => {
        const id = await create({ assign: "staff", staff_id: "1" });
        assert.match(await page(`/admin/maintenance/${id}`), /Test Staff/);
        const outside = { assign: "external", tech_name: "Ravi", tech_phone: "9000000009", tech_company: "Cool Co", tech_info: "" };
        assert.match(await location(post(`/admin/maintenance/${id}/edit`, fields(outside))), /msg=mSaved/);
        assert.match(await page(`/admin/maintenance/${id}`), /Ravi/);
        assert.strictEqual(await count("maintenance_assignments"), 2);
        assert.strictEqual(await count("maintenance_assignments WHERE ended_at IS NULL"), 1);
        assert.match(await history(id), /Test Staff.*Ravi/);
        // Saving the same person again changes nothing, and the same details are not stored twice
        await post(`/admin/maintenance/${id}/edit`, fields(outside));
        assert.strictEqual(await count("maintenance_assignments"), 2);
        await create(outside);
        assert.strictEqual(await count("maintenance_technicians"), 1);
    });

    test("details can be edited, and a new category added from the form", async () => {
        const id = await create();
        await post(`/admin/maintenance/${id}/edit`, fields({ title: "AC leaking", category_id: "new", new_category: "Lifts", priority: "urgent" }));
        const saved = await record(id);
        assert.deepStrictEqual([saved.title, saved.category, saved.priority], ["AC leaking", "Lifts", "urgent"]);
        assert.match(await history(id), /edited/i);
        // The same name in other letters uses the category that exists
        await create({ category_id: "new", new_category: "lifts" });
        assert.strictEqual(await count("maintenance_categories"), 13);
    });

    test("completing records date, time, remarks and cost, and reopening keeps the history", async () => {
        const id = await create();
        await post(`/admin/maintenance/${id}/status`, { status: "in_progress" });
        assert.strictEqual((await record(id)).status, "in_progress");
        const start = Date.now();
        assert.match(await location(post(`/admin/maintenance/${id}/status`, { status: "completed", remarks: "Gas refilled", actual_cost: "1800" })), /msg=mStatus/);
        const done = await record(id);
        assert.deepStrictEqual([done.status, done.remarks, done.actual_cost], ["completed", "Gas refilled", 1800]);
        assert.ok(Math.abs(done.completed_at.getTime() - start) < 60000);
        const detail = await page(`/admin/maintenance/${id}`);
        assert.match(detail, /Gas refilled/);
        assert.match(detail, /\d{2}-\d{2}-\d{4} at \d{1,2}:\d{2}/);
        // The status panel keeps the saved cost, so saving again does not wipe it
        assert.match(detail, /name="actual_cost"[^>]*value="1800"/);
        await post(`/admin/maintenance/${id}/status`, { status: "pending" });
        assert.strictEqual((await record(id)).completed_at, null);
        assert.match(await history(id), /In Progress.*Completed.*Gas refilled.*Pending/);
        assert.strictEqual((await post(`/admin/maintenance/${id}/status`, { status: "finished" })).status, 400);
        assert.strictEqual((await post(`/admin/maintenance/${id}/status`, { status: "completed", actual_cost: "lots" })).status, 400);
        assert.strictEqual((await record(id)).status, "pending");
    });

    test("a ticked room stays closed until all its work is done", async () => {
        const first = await create({ room_id: "1", close_room: "on" });
        assert.strictEqual(await room(), "closed");
        const second = await create({ room_id: "1", close_room: "on" });
        await post(`/admin/maintenance/${first}/status`, { status: "completed" });
        assert.strictEqual(await room(), "closed");
        await post(`/admin/maintenance/${second}/status`, { status: "completed" });
        assert.strictEqual(await room(), "cleaning");
        await post(`/admin/maintenance/${second}/status`, { status: "in_progress" });
        assert.strictEqual(await room(), "closed");
        // Moving the work to another room frees this one
        await post(`/admin/maintenance/${second}/edit`, fields({ room_id: "2", close_room: "on" }));
        assert.deepStrictEqual([await room(1), await room(2)], ["cleaning", "closed"]);
        await post(`/admin/maintenance/${second}/edit`, fields({ room_id: "2" }));
        assert.strictEqual(await room(2), "cleaning");
    });

    test("a room under repair stays closed when its guest leaves or moves", async () => {
        const stay = async (roomId) => (await one(
            `INSERT INTO bookings (room_id, guest_name, phone, adults, check_in, check_out, status)
             VALUES ($1, 'Guest', '9000000000', 1, $2, $3, 'checked_in') RETURNING id`, [roomId, day(-1), day(1)])).id;
        const leaving = await stay(1);
        await create({ room_id: "1", close_room: "on" });
        assert.match(await location(post(`/admin/bookings/${leaving}/check-out`, {})), /checkedOut/);
        assert.strictEqual(await room(1), "closed");
        await db.query("UPDATE rooms SET condition = 'ready' WHERE id = 1");
        await db.query("UPDATE maintenance SET close_room = false");
        const moving = await stay(2);
        await create({ room_id: "2", close_room: "on" });
        await post(`/admin/bookings/${moving}/edit`, {
            guest_name: "Guest", phone: "9000000000", room_id: "1", check_out: day(1), adults: "1", children: "0", note: "",
        });
        assert.strictEqual(await room(2), "closed");
    });

    test("a room with maintenance records cannot be deleted", async () => {
        await create({ room_id: "1" });
        assert.match(await location(post("/admin/rooms/1/delete", {})), /roomUsed/);
    });

    test("photos and PDF files are stored, shown only to the owner, and can be removed", async () => {
        const id = await create({}, [["kitchen photo.jpg", JPEG, "image/jpeg"], ["bill.pdf", PDF, "application/pdf"]]);
        const files = (await db.query("SELECT id, name, mime FROM maintenance_files ORDER BY id")).rows;
        assert.deepStrictEqual(files.map((f) => [f.name, f.mime]), [["kitchen photo.jpg", "image/jpeg"], ["bill.pdf", "application/pdf"]]);
        const photo = await get(`/admin/maintenance/files/${files[0].id}`);
        assert.strictEqual(photo.headers.get("content-type"), "image/jpeg");
        assert.strictEqual(photo.headers.get("x-content-type-options"), "nosniff");
        assert.deepStrictEqual(Buffer.from(await photo.arrayBuffer()), JPEG);
        const bill = await get(`/admin/maintenance/files/${files[1].id}`);
        assert.match(bill.headers.get("content-disposition"), /attachment/);
        const other = await create();
        await post(`/admin/maintenance/${other}/files/${files[0].id}/remove`, {});
        assert.strictEqual(await count("maintenance_files"), 2);
        assert.match(await location(post(`/admin/maintenance/${id}/files/${files[0].id}/remove`, {})), /msg=mFileRemoved/);
        assert.strictEqual(await count("maintenance_files"), 1);
        assert.match(await history(id), /removed.*kitchen photo\.jpg/i);
    });

    test("files that are not photos or PDF, too big or too many are refused", async () => {
        const refused = async (files) => (await post("/admin/maintenance", multipart(fields(), files))).status;
        assert.strictEqual(await refused([["virus.pdf", Buffer.from("<script>alert(1)</script>"), "application/pdf"]]), 400);
        assert.strictEqual(await refused([["big.pdf", Buffer.concat([PDF, Buffer.alloc(3 * 1024 * 1024)]), "application/pdf"]]), 400);
        assert.strictEqual(await refused(Array.from({ length: 6 }, (_, i) => [`${i}.pdf`, PDF, "application/pdf"])), 400);
        assert.strictEqual(await refused([["huge.pdf", Buffer.alloc(17 * 1024 * 1024), "application/pdf"]]), 413);
        assert.strictEqual(await count("maintenance"), 0);
        // Five in total, also when added later
        const id = await create({}, Array.from({ length: 4 }, (_, i) => [`${i}.pdf`, PDF, "application/pdf"]));
        const more = await post(`/admin/maintenance/${id}/edit`, multipart(fields(), [["5.pdf", PDF, "application/pdf"], ["6.pdf", PDF, "application/pdf"]]));
        assert.strictEqual(more.status, 400);
        assert.strictEqual(await count("maintenance_files"), 4);
    });

    test("records can be searched and filtered", async () => {
        const ac = await create({ room_id: "1", issued_on: day(-40) });
        await create({ title: "Tap leaking", category_id: "2", priority: "low" });
        await post(`/admin/maintenance/${ac}/status`, { status: "completed" });
        const found = async (query) => Number((await page(`/admin/maintenance/records?${query}`)).match(/<strong>(\d+) records? found/)[1]);
        assert.strictEqual(await found(""), 2);
        assert.strictEqual(await found(`q=MNT-000${ac}`), 1);
        assert.strictEqual(await found("q=tap"), 1);
        assert.strictEqual(await found("q=101"), 1);
        assert.strictEqual(await found("category=2"), 1);
        assert.strictEqual(await found("priority=low"), 1);
        assert.strictEqual(await found("status=completed"), 1);
        assert.strictEqual(await found(`from=${day(-7)}`), 1);
        assert.strictEqual(await found(`to=${day(-7)}`), 1);
        assert.strictEqual(await found("q=%27+OR+1%3D1+--"), 0);
        assert.strictEqual(await found("q=%25"), 0);
    });

    test("reports and Excel files show the right numbers, safely", async () => {
        const month = day(0).slice(0, 7);
        const a = await create({ title: "=1+1", custom_name: "x", custom_value: "y" });
        await create({ category_id: "2" });
        await post(`/admin/maintenance/${a}/status`, { status: "completed", actual_cost: "1500", remarks: "ok" });
        const report = await page(`/admin/maintenance/reports?month=${month}`);
        assert.match(report, /data-reported>2</);
        assert.match(report, /data-completed>1</);
        assert.match(report, /data-cost>₹1,500</);
        assert.match(await page("/admin/maintenance"), /data-total>2<[\s\S]*data-pending>1<[\s\S]*data-completed>1<[\s\S]*data-cost>₹1,500</);
        for (const url of ["/admin/maintenance/records.csv", `/admin/maintenance/reports.csv?month=${month}`]) {
            const res = await get(url);
            assert.match(res.headers.get("content-type"), /text\/csv/, url);
            const text = await res.text();
            assert.ok(text.includes('"\t=1+1"'), url);
            assert.ok(text.includes("1500"), url);
        }
        assert.strictEqual((await get("/admin/maintenance/reports?month=nonsense")).status, 200);
    });

    test("categories can be added once and turned off without touching old records", async () => {
        const id = await create({ category_id: "1" });
        assert.match(await location(post("/admin/maintenance/categories", { name: "Garden" })), /msg=mCatAdded/);
        assert.match(await location(post("/admin/maintenance/categories", { name: "garden" })), /msg=mCatExists/);
        assert.match(await location(post("/admin/maintenance/categories", { name: "" })), /msg=mCatInvalid/);
        await post("/admin/maintenance/categories/1/toggle", {});
        assert.ok(!(await page("/admin/maintenance/new")).includes(">Electrical<"));
        assert.ok((await page(`/admin/maintenance/${id}/edit`)).includes(">Electrical<"));
        assert.strictEqual((await record(id)).category, "Electrical");
    });

    test("typed text stays text, and unknown pages say so", async () => {
        const id = await create({ title: "<img src=x onerror=alert(1)>", location: '"><script>alert(2)</script>' });
        for (const url of ["", "/records", `/${id}`, `/${id}/edit`]) {
            const html = await page(`/admin/maintenance${url}`);
            assert.ok(!html.includes("<img src=x") && !html.includes("<script>alert(2)"), url || "overview");
        }
        for (const url of ["/999", "/abc", "/999/edit", "/files/999"]) {
            assert.strictEqual((await get(`/admin/maintenance${url}`)).status, 404, url);
        }
    });
});
