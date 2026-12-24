// Load .env before requiring this file
const { Pool } = require("pg");

// One shared pool of database connections for the whole app.
// The public pages do not need the database yet, so the site can run without it.
const pool = process.env.DATABASE_URL
    ? new Pool({
        connectionString: process.env.DATABASE_URL,
        connectionTimeoutMillis: 10000,
    })
    : null;

// Log only the code and message: the full error object can contain the connection link
function logError(label, err) {
    console.error(label, err.code || "", err.message || "");
}

// Without this handler, a dropped idle connection would crash the app
if (pool) {
    pool.on("error", (err) => logError("Idle database connection error:", err));
}

module.exports = { pool, logError };
