// Gallery tests. They need TEST_DATABASE_URL and they empty that database's gallery and logins.
const { test, describe, before, after } = require("node:test");
const assert = require("node:assert");
const { Client } = require("pg");
const { startServer, testDatabaseUrl } = require("./helpers");
const { migrate } = require("../db/migrate");
const { hashPassword } = require("../src/admin/auth");

// Only the first bytes are checked, so this stands in for a real photo
const jpeg = Buffer.from("ffd8ffe000104a464946000101", "hex");

describe("gallery management", { skip: !testDatabaseUrl() && "set TEST_DATABASE_URL to run" }, () => {
    let server, db, cookie;
    const page = async (url, headers = {}) => (await fetch(server.base + url, { headers })).text();
    const upload = (query, body = jpeg, headers = { cookie }) => fetch(`${server.base}/admin/gallery?${new URLSearchParams(query)}`, {
        method: "POST", redirect: "manual", body, headers: { "content-type": "image/jpeg", ...headers },
    });
    const count = async () => (await db.query("SELECT count(*)::int AS n FROM gallery_photos")).rows[0].n;
    const good = { caption: "New lobby", category: "Lobby" };

    before(async () => {
        await migrate(testDatabaseUrl());
        db = new Client({ connectionString: testDatabaseUrl() });
        await db.connect();
        await db.query("TRUNCATE gallery_photos, admin_sessions, admins RESTART IDENTITY CASCADE");
        await db.query("INSERT INTO gallery_photos (file_name, caption, category, sort_order) VALUES ('reception', 'Reception', 'Hotel', 1)");
        await db.query("INSERT INTO admins (username, password_hash) VALUES ('owner', $1)", [await hashPassword("a-test-password")]);
        server = await startServer({ DATABASE_URL: testDatabaseUrl() });
        const login = await fetch(`${server.base}/admin/login`, {
            method: "POST", redirect: "manual", body: new URLSearchParams({ username: "owner", password: "a-test-password" }),
        });
        cookie = login.headers.get("set-cookie").split(";")[0];
    });
    after(async () => {
        server.stop();
        await db.end();
    });

    test("only the logged-in owner can add a photo", async () => {
        assert.strictEqual((await upload(good, jpeg, {})).status, 303);
        assert.strictEqual((await upload(good, jpeg, { cookie, origin: "https://example.com" })).status, 403);
        assert.strictEqual(await count(), 1);
    });

    test("wrong files and missing words are refused", async () => {
        assert.strictEqual((await upload(good, Buffer.from("<svg onload=alert(1)>"))).status, 400);
        assert.strictEqual((await upload({ caption: "", category: "Hotel" })).status, 400);
        assert.strictEqual((await upload({ caption: "x", category: "" })).status, 400);
        assert.strictEqual((await upload(good, Buffer.concat([jpeg, Buffer.alloc(3 * 1024 * 1024)]))).status, 413);
        assert.strictEqual(await count(), 1);
    });

    test("an added photo appears on the website, first", async () => {
        assert.strictEqual((await upload(good)).status, 200);
        const html = await page("/gallery");
        assert.ok(html.indexOf("New lobby") < html.indexOf("Reception"));
        assert.match(html, /data-filter="Lobby"/);
        const url = html.match(/\/gallery\/photo\/\d+/)[0];
        const photo = await fetch(server.base + url);
        assert.strictEqual(photo.headers.get("content-type"), "image/jpeg");
        assert.deepStrictEqual(Buffer.from(await photo.arrayBuffer()), jpeg);
        assert.match(await page("/admin/gallery", { cookie }), /New lobby/);
    });

    test("captions are shown as text, not run as code", async () => {
        await upload({ caption: "<script>alert(1)</script>", category: "Hotel" });
        for (const html of [await page("/gallery"), await page("/admin/gallery", { cookie })]) {
            assert.ok(!html.includes("<script>alert(1)"));
        }
    });

    test("a removed photo leaves the website", async () => {
        const { id } = (await db.query("SELECT id FROM gallery_photos WHERE file_name = 'reception'")).rows[0];
        const res = await fetch(`${server.base}/admin/gallery/${id}/delete`, { method: "POST", redirect: "manual", headers: { cookie } });
        assert.strictEqual(res.status, 303);
        assert.ok(!(await page("/gallery")).includes("Reception"));
        assert.strictEqual((await fetch(`${server.base}/gallery/photo/${id}`)).status, 404);
    });
});
