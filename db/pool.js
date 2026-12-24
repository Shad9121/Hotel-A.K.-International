// One shared pool of database connections for the whole app.
// The public pages do not need the database, so the site can run without it.
const { Pool } = require("pg");

const pool = process.env.DATABASE_URL
    ? new Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 10000 })
    : null;

// Log only the code and message: the full error object can contain the connection link
function logError(label, err) {
    console.error(label, err.code || "", err.message || "");
}

// Without this handler, a dropped idle connection would crash the app
if (pool) {
    pool.on("error", (err) => logError("Idle database connection error:", err));
}

// Runs several statements as one: either all of them are saved, or none
async function transaction(work) {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        const result = await work(client);
        await client.query("COMMIT");
        return result;
    } catch (err) {
        await client.query("ROLLBACK");
        throw err;
    } finally {
        client.release();
    }
}

module.exports = { pool, transaction, logError };
