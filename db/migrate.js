// Applies the .sql files in db/migrations that have not run yet, in name order.
// Run with: npm run migrate
const fs = require("node:fs");
const path = require("node:path");
const { Client } = require("pg");

const folder = path.join(__dirname, "migrations");

async function migrate(connectionString) {
    const client = new Client({ connectionString, connectionTimeoutMillis: 10000 });
    await client.connect();
    try {
        // Stops two migration runs from working at the same time
        await client.query("SELECT pg_advisory_lock(7351)");
        await client.query("CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())");
        const done = new Set((await client.query("SELECT name FROM schema_migrations")).rows.map((row) => row.name));
        const applied = [];
        for (const name of fs.readdirSync(folder).filter((file) => file.endsWith(".sql")).sort()) {
            if (done.has(name)) {
                continue;
            }
            await client.query("BEGIN");
            try {
                await client.query(fs.readFileSync(path.join(folder, name), "utf8"));
                await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [name]);
                await client.query("COMMIT");
            } catch (err) {
                await client.query("ROLLBACK");
                throw err;
            }
            applied.push(name);
        }
        return applied;
    } finally {
        await client.end();
    }
}

module.exports = { migrate };

if (require.main === module) {
    require("dotenv").config({ quiet: true });
    if (!process.env.DATABASE_URL) {
        console.error("DATABASE_URL is missing. Run: npm run setup");
        process.exit(1);
    }
    migrate(process.env.DATABASE_URL)
        .then((applied) => console.log(applied.length ? `Applied: ${applied.join(", ")}` : "Database is already up to date."))
        .catch((err) => {
            console.error("Migration failed:", err.code || "", err.message);
            process.exit(1);
        });
}
