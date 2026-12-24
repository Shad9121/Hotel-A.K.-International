// Run with: npm test
const { test, describe, before, after } = require("node:test");
const assert = require("node:assert");
const { startServer, testDatabaseUrl } = require("./helpers");

const PAGES = ["/", "/facilities", "/gallery", "/contact"];

describe("without a database", () => {
    let server;
    before(async () => (server = await startServer()));
    after(() => server.stop());

    test("the public pages open", async () => {
        for (const page of PAGES) {
            assert.strictEqual((await fetch(server.base + page)).status, 200, page);
        }
    });

    test("the gallery shows its built-in photos", async () => {
        assert.match(await (await fetch(`${server.base}/gallery`)).text(), /alt="Reception"/);
    });

    test("/health says the database is unavailable", async () => {
        assert.strictEqual((await fetch(`${server.base}/health`)).status, 503);
    });

    test("the admin panel says it is unavailable", async () => {
        assert.strictEqual((await fetch(`${server.base}/admin`)).status, 503);
    });

    test("/book falls back to the enquiry form, keeping the dates", async () => {
        const res = await fetch(`${server.base}/book?arrive=2027-01-10&leave=2027-01-12&guests=2`, { redirect: "manual" });
        assert.strictEqual(res.headers.get("location"), "/contact?arrive=2027-01-10&leave=2027-01-12&guests=2");
    });

    test("the contact form sends the guest to WhatsApp with their details", async () => {
        const res = await fetch(`${server.base}/contact`, {
            method: "POST",
            redirect: "manual",
            body: new URLSearchParams({ type: "room", name: "Test Guest", phone: "90000 00000", checkIn: "2027-01-10" }),
        });
        assert.strictEqual(res.status, 303);
        const link = new URL(res.headers.get("location"));
        assert.strictEqual(link.origin + link.pathname, "https://wa.me/917209957457");
        assert.match(link.searchParams.get("text"), /\*Full name:\* Test Guest/);
        assert.match(link.searchParams.get("text"), /\*Check-in:\* 10-01-2027/);
    });
});

describe("with a database that does not answer", () => {
    let server;
    // Nothing listens on port 1
    before(async () => (server = await startServer({ DATABASE_URL: "postgresql://nobody@127.0.0.1:1/none" })));
    after(() => server.stop());

    test("the site still works and the reason is written in the log", async () => {
        await server.waitFor("Could not connect to the database:");
        assert.match(server.output(), /ECONNREFUSED/);
        assert.strictEqual((await fetch(`${server.base}/`)).status, 200);
        assert.strictEqual((await fetch(`${server.base}/health`)).status, 503);
    });
});

describe("with a working database", { skip: !testDatabaseUrl() && "set TEST_DATABASE_URL to run" }, () => {
    let server;
    before(async () => (server = await startServer({ DATABASE_URL: testDatabaseUrl() })));
    after(() => server.stop());

    test("/health says ok", async () => {
        await server.waitFor("database connected");
        const res = await fetch(`${server.base}/health`);
        assert.strictEqual(res.status, 200);
        assert.deepStrictEqual(await res.json(), { status: "ok" });
    });
});
