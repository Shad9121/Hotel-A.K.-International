// Applies the SQL files in db/migrations that have not run yet:  npm run migrate
const fs = require("fs");
const path = require("path");

// Any fixed number works, as long as every run uses the same one
const LOCK_KEY = 7401;

// Returns the names of the files applied by this run
async function migrate(pool, folder) {
    const client = await pool.connect();
    try {
        // Only one run at a time: a second one waits here until the first has finished
        await client.query("SELECT pg_advisory_lock($1)", [LOCK_KEY]);
        await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
            name text PRIMARY KEY,
            applied_at timestamptz NOT NULL DEFAULT now()
        )`);
        const { rows } = await client.query("SELECT name FROM schema_migrations");
        const done = new Set(rows.map((row) => row.name));
        const pending = fs.readdirSync(folder).filter((name) => name.endsWith(".sql") && !done.has(name)).sort();

        for (const name of pending) {
            // Some Windows editors add an invisible mark at the start, which PostgreSQL rejects
            const sql = fs.readFileSync(path.join(folder, name), "utf8").replace(/^\uFEFF/, "");
            // Each file succeeds completely or leaves no trace
            try {
                await client.query("BEGIN");
                await client.query(sql);
                await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [name]);
                await client.query("COMMIT");
            } catch (err) {
                await client.query("ROLLBACK");
                err.migration = name;
                throw err;
            }
        }
        return pending;
    } finally {
        // Closing this connection also releases the lock
        client.release(true);
    }
}

async function main() {
    require("dotenv").config({ quiet: true });
    const { pool, logError } = require("./pool");
    if (!pool) {
        console.error("DATABASE_URL is missing. Add it to .env first.");
        process.exitCode = 1;
        return;
    }
    try {
        const applied = await migrate(pool, path.join(__dirname, "migrations"));
        console.log(applied.length ? `Applied: ${applied.join(", ")}` : "Database is up to date, nothing to apply.");
    } catch (err) {
        logError(`Migration failed${err.migration ? ` in ${err.migration}` : ""}:`, err);
        process.exitCode = 1;
    } finally {
        await pool.end();
    }
}

if (require.main === module) {
    main();
}

module.exports = { migrate };
