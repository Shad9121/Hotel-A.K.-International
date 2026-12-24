// Shared by the tests: starts the real server (node index.js) the way Hostinger does
const { spawn } = require("node:child_process");
const net = require("node:net");
const path = require("node:path");

const root = path.join(__dirname, "..");
require("dotenv").config({ path: path.join(root, ".env"), quiet: true });

// Tests empty the tables, so they only ever run on a local database whose name ends in _test
function testDatabaseUrl() {
    const value = process.env.TEST_DATABASE_URL;
    if (!value) return "";
    const url = new URL(value);
    if (!["localhost", "127.0.0.1"].includes(url.hostname) || !url.pathname.endsWith("_test")) {
        throw new Error("TEST_DATABASE_URL must be a local database whose name ends in _test");
    }
    return value;
}
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const freePort = () => new Promise((resolve) => {
    const probe = net.createServer().listen(0, () => {
        const { port } = probe.address();
        probe.close(() => resolve(port));
    });
});

// An empty DATABASE_URL stops .env from supplying one behind the test's back
async function startServer(env = {}) {
    const port = await freePort();
    const child = spawn(process.execPath, ["index.js"], {
        cwd: root,
        env: { ...process.env, DATABASE_URL: "", ...env, PORT: String(port) },
    });
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));

    async function waitFor(text) {
        for (let tries = 0; tries < 200; tries++) {
            if (output.includes(text)) {
                return;
            }
            await pause(50);
        }
        throw new Error(`The server never wrote "${text}". It wrote:\n${output}`);
    }

    await waitFor("server has started");
    return {
        base: `http://127.0.0.1:${port}`,
        output: () => output,
        waitFor,
        stop: () => child.kill(),
    };
}

module.exports = { startServer, testDatabaseUrl };
