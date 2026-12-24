// Creates the owner's login, or gives it a new password. Run with: npm run admin-password
const readline = require("node:readline");
const { Client } = require("pg");
const { hashPassword } = require("../src/admin/auth");

// With hidden = true, what is typed does not appear on the screen
function ask(question, hidden = false) {
    const reader = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    return new Promise((resolve) => {
        reader.question(question, (answer) => {
            reader.close();
            if (hidden) process.stdout.write("\n");
            resolve(answer);
        });
        if (hidden) reader._writeToOutput = () => {};
    });
}

async function setOwner(connectionString, { onlyIfMissing = false } = {}) {
    const client = new Client({ connectionString, connectionTimeoutMillis: 10000 });
    await client.connect();
    try {
        const existing = (await client.query("SELECT username FROM admins ORDER BY id LIMIT 1")).rows[0];
        if (existing && onlyIfMissing) {
            console.log(`Owner login already exists (username: ${existing.username}).`);
            return;
        }
        console.log("\nNow choose the login for your admin panel.");
        const username = (process.env.ADMIN_USER || (await ask(`Admin username [${existing?.username || "owner"}]: `))).trim()
            || existing?.username || "owner";
        let password = process.env.ADMIN_PASSWORD;
        while (!password) {
            const first = await ask("New admin password (at least 10 characters): ", true);
            if (first.length < 10) console.log("Too short.");
            else if (first !== (await ask("Type it again: ", true))) console.log("The two did not match.");
            else password = first;
        }
        const saved = await client.query(
            `INSERT INTO admins (username, password_hash) VALUES ($1, $2)
             ON CONFLICT (username) DO UPDATE SET password_hash = excluded.password_hash RETURNING id`,
            [username, await hashPassword(password)]);
        // A new password logs out every open session
        await client.query("DELETE FROM admin_sessions WHERE admin_id = $1", [saved.rows[0].id]);
        console.log(`Owner login saved (username: ${username}).`);
    } finally {
        await client.end();
    }
}

module.exports = { ask, setOwner };

if (require.main === module) {
    require("dotenv").config({ quiet: true });
    if (!process.env.DATABASE_URL) {
        console.error("DATABASE_URL is missing. Run: npm run setup");
        process.exit(1);
    }
    setOwner(process.env.DATABASE_URL).catch((err) => {
        console.error("Could not save the login:", err.code || "", err.message);
        process.exit(1);
    });
}
