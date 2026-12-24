// Starts the server. Hosting companies load this file with their own program,
// so listen() must run every time, not only for `node index.js`
const { app } = require("./app");
const { pool, logError } = require("./db/pool");

const port = process.env.PORT || 1000;

async function checkDatabase() {
    if (!pool) {
        console.warn("DATABASE_URL is missing: running without a database.");
        return;
    }
    try {
        await pool.query("SELECT 1");
        console.log("database connected");
    } catch (err) {
        logError("Could not connect to the database:", err);
    }
}

app.listen(port, (err) => {
    if (err) {
        logError("Could not start the server:", err);
        process.exit(1);
    }
    console.log(`server has started on ${port}`);
    checkDatabase();
});
