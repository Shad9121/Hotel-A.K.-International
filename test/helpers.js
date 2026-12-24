// Shared by the tests: starts the real server (node index.js) the way Hostinger does
const { spawn } = require("node:child_process");
const net = require("node:net");
const path = require("node:path");

const root = path.join(__dirname, "..");
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const freePort = () => new Promise((resolve) => {
    const probe = net.createServer().listen(0, () => {
        const { port } = probe.address();
        probe.close(() => resolve(port));
    });
});

async function startServer() {
    const port = await freePort();
    const child = spawn(process.execPath, ["index.js"], {
        cwd: root,
        env: { ...process.env, PORT: String(port) },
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
