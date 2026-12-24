// Runs the real app for a test file, on its own temporary schema, so real staff data is never touched
require("dotenv").config({ quiet: true });

const assert = require("node:assert/strict");
const { once } = require("events");
const path = require("path");
const { Pool } = require("pg");
const { migrate } = require("../../db/migrate");

const realUrl = process.env.DATABASE_URL;
assert.ok(realUrl, "Set DATABASE_URL in .env before running the tests");

const schema = `test_admin_${process.pid}_${Math.random().toString(36).slice(2, 8)}`;
const testUrl = new URL(realUrl);
testUrl.searchParams.set("options", `-c search_path=${schema}`);

// Set before the app is loaded: it reads these once
process.env.DATABASE_URL = testUrl.toString();
process.env.SESSION_SECRET = "only-for-the-automated-tests";
process.env.LOGIN_RATE_LIMIT ??= "1000";

async function startApp() {
    const owner = new Pool({ connectionString: realUrl });
    await owner.query(`CREATE SCHEMA ${schema}`);
    const setup = new Pool({ connectionString: process.env.DATABASE_URL });
    await migrate(setup, path.join(__dirname, "..", "..", "db", "migrations"));
    await setup.end();

    // A second, separate connection for tests that need to hold a lock while requests arrive
    const other = new Pool({ connectionString: process.env.DATABASE_URL, max: 3 });

    const { app, admin } = require("../../index");
    const { pool } = require("../../db/pool");
    const server = app.listen(0);
    await once(server, "listening");

    return {
        base: `http://127.0.0.1:${server.address().port}`,
        pool,
        db: require("../../src/db/client"),
        // Holds the locks taken by `lockSql`, starts the requests, and lets go only once they are all
        // waiting. This makes them collide every time, instead of only now and then
        async collide(lockSql, values, expectedWaiting, start) {
            const holder = await other.connect();
            try {
                await holder.query("BEGIN");
                await holder.query(lockSql, values);
                const requests = start();
                for (let tries = 0; ; tries += 1) {
                    const { rows } = await other.query("SELECT count(*)::int AS waiting FROM pg_locks WHERE NOT granted");
                    if (rows[0].waiting >= expectedWaiting) {
                        break;
                    }
                    assert.ok(tries < 200, "the requests never reached the lock");
                    await new Promise((resolve) => setTimeout(resolve, 25));
                }
                await holder.query("COMMIT");
                return await requests;
            } finally {
                await holder.query("ROLLBACK");
                holder.release();
            }
        },
        async stop() {
            server.closeAllConnections();
            server.close();
            await admin.close();
            await pool.end();
            await other.end();
            await owner.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
            await owner.end();
        },
    };
}

// Keeps cookies and the form token, the way a browser does
function browser(base) {
    const jar = new Map();
    let token = "";

    async function request(method, url, { form, json, headers = {} } = {}) {
        const init = { method, redirect: "manual", headers: { ...headers } };
        if (jar.size) {
            init.headers.cookie = [...jar].map(([name, value]) => `${name}=${value}`).join("; ");
        }
        if (form) {
            // A list value is sent once per item, like a group of checkboxes
            init.body = new URLSearchParams(Object.entries(form).flatMap(([name, value]) => [value].flat().map((item) => [name, item])));
        }
        if (json !== undefined) {
            init.body = JSON.stringify(json);
            init.headers["content-type"] = "application/json";
        }
        const res = await fetch(base + url, init);
        const cookies = res.headers.getSetCookie();
        for (const cookie of cookies) {
            const [pair] = cookie.split(";");
            const name = pair.slice(0, pair.indexOf("="));
            const value = pair.slice(pair.indexOf("=") + 1);
            if (value) {
                jar.set(name, value);
            } else {
                jar.delete(name);
            }
        }
        const text = await res.text();
        return {
            status: res.status,
            location: res.headers.get("location"),
            headers: res.headers,
            cookies,
            text,
            json: () => JSON.parse(text),
        };
    }

    const self = {
        request,
        session: () => jar.get("ak.sid"),
        async get(url) {
            const res = await request("GET", url);
            token = res.text.match(/name="_csrf" value="([^"]+)"/)?.[1] ?? token;
            return res;
        },
        post: (url, form = {}) => request("POST", url, { form: { _csrf: token, ...form } }),
        async login(email, password) {
            await self.get("/admin/login");
            const res = await self.post("/admin/login", { email, password });
            if (res.status === 303) {
                await self.get("/admin/password");
            }
            return res;
        },
        // The same steps through the JSON API
        async api(method, url, json) {
            const { data } = (await request("GET", "/api/v1/auth/csrf-token")).json();
            return request(method, url, { json, headers: { "x-csrf-token": data.csrfToken } });
        },
    };
    return self;
}

module.exports = { startApp, browser };
