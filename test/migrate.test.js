require("dotenv").config({ quiet: true });

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { Pool } = require("pg");
const { migrate } = require("../db/migrate");

// Each test works in its own temporary schema, so real tables are never touched
async function withSandbox(files, run) {
    assert.ok(process.env.DATABASE_URL, "Set DATABASE_URL in .env before running the tests");
    const schema = `test_${process.pid}_${Math.random().toString(36).slice(2, 8)}`;
    const admin = new Pool({ connectionString: process.env.DATABASE_URL });
    const pool = new Pool({ connectionString: process.env.DATABASE_URL, options: `-c search_path=${schema}` });
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "migrations-"));
    try {
        await admin.query(`CREATE SCHEMA ${schema}`);
        for (const [name, sql] of Object.entries(files)) {
            fs.writeFileSync(path.join(folder, name), sql);
        }
        await run({ pool, folder });
    } finally {
        await pool.end();
        await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
        await admin.end();
        fs.rmSync(folder, { recursive: true, force: true });
    }
}

const names = async (pool) =>
    (await pool.query("SELECT name FROM schema_migrations ORDER BY name")).rows.map((row) => row.name);

const tableExists = async (pool, table) =>
    (await pool.query("SELECT to_regclass($1) IS NOT NULL AS found", [table])).rows[0].found;

test("applies .sql files in name order and ignores other files", async () => {
    await withSandbox({
        "002_fill.sql": "INSERT INTO items VALUES (1);",
        // Saved with the invisible mark that some Windows editors add at the start
        "001_create.sql": "\uFEFFCREATE TABLE items (n integer);",
        "README.md": "not sql",
    }, async ({ pool, folder }) => {
        assert.deepEqual(await migrate(pool, folder), ["001_create.sql", "002_fill.sql"]);
        assert.deepEqual(await names(pool), ["001_create.sql", "002_fill.sql"]);
    });
});

test("a second run changes nothing, and only new files run later", async () => {
    await withSandbox({
        "001_create.sql": "CREATE TABLE items (n integer); INSERT INTO items VALUES (1);",
    }, async ({ pool, folder }) => {
        await migrate(pool, folder);
        assert.deepEqual(await migrate(pool, folder), []);
        fs.writeFileSync(path.join(folder, "002_more.sql"), "INSERT INTO items VALUES (2);");
        assert.deepEqual(await migrate(pool, folder), ["002_more.sql"]);
        assert.equal((await pool.query("SELECT count(*)::int AS total FROM items")).rows[0].total, 2);
    });
});

test("a broken file is rolled back completely and stops the run", async () => {
    await withSandbox({
        "001_ok.sql": "CREATE TABLE kept (n integer);",
        "002_broken.sql": "CREATE TABLE half_done (n integer); SELECT * FROM no_such_table;",
        "003_later.sql": "CREATE TABLE never (n integer);",
    }, async ({ pool, folder }) => {
        await assert.rejects(migrate(pool, folder), (err) => err.migration === "002_broken.sql");
        assert.deepEqual(await names(pool), ["001_ok.sql"]);
        assert.equal(await tableExists(pool, "kept"), true);
        assert.equal(await tableExists(pool, "half_done"), false);
        assert.equal(await tableExists(pool, "never"), false);
        // The lock was released, so the fixed file can run straight away
        fs.writeFileSync(path.join(folder, "002_broken.sql"), "CREATE TABLE half_done (n integer);");
        assert.deepEqual(await migrate(pool, folder), ["002_broken.sql", "003_later.sql"]);
    });
});

test("two runs at the same moment apply each file only once", async () => {
    await withSandbox({
        "001_slow.sql": "SELECT pg_sleep(0.5); CREATE TABLE once_only (n integer);",
    }, async ({ pool, folder }) => {
        const results = await Promise.all([migrate(pool, folder), migrate(pool, folder)]);
        assert.deepEqual(results.flat(), ["001_slow.sql"]);
    });
});
