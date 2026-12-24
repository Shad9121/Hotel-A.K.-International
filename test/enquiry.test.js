// Enquiry tests. They need TEST_DATABASE_URL and they empty that database's enquiries.
const { test, describe, before, after } = require("node:test");
const assert = require("node:assert");
const { Client } = require("pg");
const { startServer, testDatabaseUrl } = require("./helpers");
const { migrate } = require("../db/migrate");
const { hashPassword } = require("../src/admin/auth");

describe("enquiries", { skip: !testDatabaseUrl() && "set TEST_DATABASE_URL to run" }, () => {
    let server, db, cookie;
    const page = async (url, headers = { cookie }) => (await fetch(server.base + url, { headers })).text();
    const post = (url, data, headers = {}) => fetch(server.base + url, { method: "POST", redirect: "manual", body: new URLSearchParams(data), headers });
    const room = { type: "room", name: "Rahul Test", phone: "90000 22222", checkIn: "2027-01-10", checkOut: "2027-01-12", adults: "2", rooms: "1", roomType: "Deluxe Room", message: "We will reach late." };
    const send = (changes = {}, headers) => post("/contact", { ...room, ...changes }, headers);
    const all = async () => (await db.query("SELECT type, name, status, to_char(wanted_on, 'YYYY-MM-DD') AS wanted, message FROM enquiries ORDER BY id")).rows;
    const empty = () => db.query("TRUNCATE enquiries, admin_sessions, admins RESTART IDENTITY CASCADE");

    before(async () => {
        await migrate(testDatabaseUrl());
        db = new Client({ connectionString: testDatabaseUrl() });
        await db.connect();
        await empty();
        await db.query("INSERT INTO admins (username, password_hash) VALUES ('owner', $1)", [await hashPassword("a-test-password")]);
        server = await startServer({ DATABASE_URL: testDatabaseUrl() });
        cookie = (await post("/admin/login", { username: "owner", password: "a-test-password" })).headers.get("set-cookie").split(";")[0];
    });
    after(async () => {
        server.stop();
        await empty();
        await db.end();
    });

    test("an enquiry is kept and the guest still goes to WhatsApp", async () => {
        const res = await send();
        assert.strictEqual(res.status, 303);
        assert.match(res.headers.get("location"), /^https:\/\/wa\.me\/\d+\?text=/);
        assert.deepStrictEqual(await all(), [{ type: "room", name: "Rahul Test", status: "new", wanted: "2027-01-10", message: "We will reach late." }]);
        assert.match(await page("/contact", {}), /keeps a copy of your enquiry/);
    });

    test("forms without a name or phone, or sent from another website, are not kept", async () => {
        for (const [changes, headers] of [[{ name: "" }], [{ phone: "123" }], [{}, { origin: "https://example.com" }]]) {
            assert.strictEqual((await send(changes, headers)).status, 303);
        }
        assert.strictEqual((await all()).length, 1);
    });

    test("the dashboard shows new enquiries with reply buttons", async () => {
        const html = await page("/admin");
        assert.match(html, /<b>1<\/b><span>New enquiries/);
        assert.match(html, /data-live="badge">1</);
        assert.match(html, /Rahul Test[\s\S]*Room stay, 10-01-2027 to 12-01-2027[\s\S]*Adults: 2 · Rooms: 1 · Room type: Deluxe Room/);
        assert.match(html, /href="https:\/\/wa\.me\/919000022222\?text=/);
        assert.match(html, /href="tel:9000022222"/);
    });

    test("only the logged-in owner can see or change enquiries", async () => {
        assert.strictEqual((await fetch(`${server.base}/admin/enquiries`, { redirect: "manual" })).status, 303);
        assert.strictEqual((await post("/admin/enquiries/1/status", { status: "closed" })).status, 303);
        assert.strictEqual((await post("/admin/enquiries/1/status", { status: "closed" }, { cookie, origin: "https://example.com" })).status, 403);
        await post("/admin/enquiries/1/status", { status: "deleted" }, { cookie });
        assert.strictEqual((await all())[0].status, "new");
    });

    test("a contacted enquiry leaves the dashboard but stays on the Enquiries page", async () => {
        const res = await post("/admin/enquiries/1/status", { status: "contacted", back: "dashboard" }, { cookie });
        assert.strictEqual(res.headers.get("location"), "/admin");
        const dashboard = await page("/admin");
        assert.doesNotMatch(dashboard, /Rahul Test/);
        assert.match(dashboard, /data-live="badge" hidden>0</);
        assert.match(await page("/admin/enquiries"), /Rahul Test[\s\S]*We will reach late\.[\s\S]*Mark booked/);
        assert.doesNotMatch(await page("/admin/enquiries?show=new"), /Rahul Test/);
    });

    test("an open panel is told about an enquiry that just came in, and typed text is shown safely", async () => {
        const before = await (await fetch(`${server.base}/admin/latest`, { headers: { cookie } })).json();
        await send({ type: "other", name: "<script>x</script>", message: "Is parking available?" });
        const ask = async (after) => (await fetch(`${server.base}/admin/latest?enquiry=${after}`, { headers: { cookie } })).json();
        const fresh = await ask(before.latestEnquiry);
        assert.deepStrictEqual(fresh.enquiries, [{ name: "<script>x</script>", type: "Something else" }]);
        assert.deepStrictEqual((await ask(fresh.latestEnquiry)).enquiries, []);
        const html = await page("/admin");
        assert.match(html, /&lt;script&gt;x&lt;\/script&gt;/);
        assert.doesNotMatch(html, /<script>x/);
    });

    test("one address cannot fill the list: after 10 an hour nothing more is kept", async () => {
        for (let n = 0; n < 12; n++) {
            assert.strictEqual((await send()).status, 303);
        }
        assert.strictEqual((await all()).length, 10);
    });
});
