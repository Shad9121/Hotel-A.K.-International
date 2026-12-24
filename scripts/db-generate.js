// Writes a new SQL file from the schema:   npm run db:generate -- --name add_something
// For hand-written SQL (triggers, data):   npm run db:generate -- --custom --name add_something
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const folder = path.join(root, "db", "migrations");

execFileSync(process.execPath, [path.join(root, "node_modules", "drizzle-kit", "bin.cjs"), "generate", ...process.argv.slice(2)], {
    cwd: root,
    stdio: "inherit",
});

// drizzle-kit writes "public". in front of referenced tables. Without it the tables are found through
// search_path, so the tests can build everything in their own temporary schema
for (const name of fs.readdirSync(folder).filter((file) => file.endsWith(".sql"))) {
    const file = path.join(folder, name);
    const before = fs.readFileSync(file, "utf8");
    const after = before.replaceAll('"public".', "");
    if (after !== before) {
        fs.writeFileSync(file, after);
    }
}
