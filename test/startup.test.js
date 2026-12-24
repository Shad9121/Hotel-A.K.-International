// Hosting companies do not run `node index.js`: their own loader require()s it. The server must still start
const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const net = require("node:net");
const path = require("node:path");

const freePort = () =>
    new Promise((resolve) => {
        const probe = net.createServer().listen(0, () => {
            const { port } = probe.address();
            probe.close(() => resolve(port));
        });
    });

test("the server starts when index.js is loaded by another program", async (t) => {
    const port = await freePort();
    const child = spawn(process.execPath, ["-e", "require('./index.js')"], {
        cwd: path.join(__dirname, ".."),
        // No database: the public pages must work without one. .env does not override these
        env: { ...process.env, PORT: String(port), DATABASE_URL: "" },
        stdio: "ignore",
    });
    t.after(() => child.kill());

    let status;
    for (let tries = 0; tries < 100 && !status; tries += 1) {
        await new Promise((resolve) => setTimeout(resolve, 100));
        status = await fetch(`http://127.0.0.1:${port}/`).then((res) => res.status, () => undefined);
    }
    assert.equal(status, 200, "nothing is listening");

    // Visitors must not be sent to a login that cannot work
    const home = await (await fetch(`http://127.0.0.1:${port}/`)).text();
    assert.ok(!home.includes('href="/admin/login"'), "Staff Login link is shown without an admin panel");
});
