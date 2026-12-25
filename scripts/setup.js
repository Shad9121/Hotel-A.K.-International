// One-time setup of the database on this computer. Run with: npm run setup
// It creates what is missing and never deletes anything, so it is safe to run again.
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const dotenv = require("dotenv");
const { Client } = require("pg");
const { migrate } = require("../db/migrate");
const { ask, setOwner } = require("./owner");

const envFile = path.join(__dirname, "..", ".env");
const host = process.env.PGHOST || "localhost";
const port = process.env.PGPORT || "5432";
const ROLE = "ak_app";
const DATABASES = { DATABASE_URL: "ak_hotel", TEST_DATABASE_URL: "ak_hotel_test" };

async function main() {
    const text = fs.existsSync(envFile) ? fs.readFileSync(envFile, "utf8") : "";
    const current = dotenv.parse(text);
    let password;
    if (current.DATABASE_URL) {
        const url = new URL(current.DATABASE_URL);
        if (url.username !== ROLE || !["localhost", "127.0.0.1"].includes(url.hostname)) {
            throw new Error(".env already has a different DATABASE_URL. It was left unchanged.");
        }
        password = decodeURIComponent(url.password);
    }
    password ||= crypto.randomBytes(24).toString("hex");

    console.log(`Setting up the database on ${host}:${port}.`);
    const admin = new Client({
        host,
        port: Number(port),
        user: process.env.PGUSER || "postgres",
        password: process.env.PGPASSWORD || (await ask("Password of the PostgreSQL user \"postgres\": ", true)),
        database: "postgres",
        connectionTimeoutMillis: 10000,
    });
    await admin.connect();
    try {
        const exists = async (sql, value) => (await admin.query(sql, [value])).rowCount > 0;
        const verb = (await exists("SELECT 1 FROM pg_roles WHERE rolname = $1", ROLE)) ? "ALTER" : "CREATE";
        // The app's own user: it can use its two databases and nothing else
        await admin.query(`${verb} ROLE ${ROLE} LOGIN PASSWORD ${admin.escapeLiteral(password)}`);
        for (const database of Object.values(DATABASES)) {
            if (!(await exists("SELECT 1 FROM pg_database WHERE datname = $1", database))) {
                await admin.query(`CREATE DATABASE ${database} OWNER ${ROLE}`);
                console.log(`Created database ${database}.`);
            }
            await admin.query(`REVOKE ALL ON DATABASE ${database} FROM PUBLIC`);
        }
    } finally {
        await admin.end();
    }

    const urls = Object.fromEntries(Object.entries(DATABASES).map(([name, database]) =>
        [name, `postgresql://${ROLE}:${encodeURIComponent(password)}@${host}:${port}/${database}`]));
    const kept = text.split(/\r?\n/).filter((line) => line && !Object.keys(urls).some((name) => line.startsWith(`${name}=`)));
    // The secret that locks the food-order PINs. Made once, then kept
    const secret = current.PIN_SECRET ? [] : [`PIN_SECRET=${crypto.randomBytes(32).toString("hex")}`];
    fs.writeFileSync(envFile, [...kept, ...Object.entries(urls).map(([name, url]) => `${name}=${url}`), ...secret, ""].join("\n"));
    console.log("Saved the connection settings in .env (never put this file on GitHub).");

    await migrate(urls.DATABASE_URL);
    console.log("Tables are ready.");
    await setOwner(urls.DATABASE_URL, { onlyIfMissing: true });
    console.log("\nDone. Start the site with: npm start\nThen open http://localhost:1000/admin");
}

main().catch((err) => {
    console.error("Setup failed:", err.code === "28P01" ? "wrong PostgreSQL password." : err.message);
    process.exit(1);
});
