// Too many wrong logins from one address are stopped, whichever account they try
process.env.LOGIN_RATE_LIMIT = "3";
const { startApp, browser } = require("./helpers/admin");

const test = require("node:test");
const assert = require("node:assert/strict");

let app;
test.before(async () => {
    app = await startApp();
    const { createSuperAdmin } = require("../src/modules/auth/bootstrap");
    await createSuperAdmin(app.db, { fullName: "Asha Admin", email: "asha@example.com", password: "owner-password-1" });
});
test.after(() => app.stop());

test("the fourth wrong login in a row is blocked for that address", async () => {
    const visitor = browser(app.base);
    // Successful logins are not counted
    for (let i = 0; i < 5; i += 1) {
        assert.equal((await browser(app.base).login("asha@example.com", "owner-password-1")).status, 303);
    }
    for (let i = 0; i < 3; i += 1) {
        assert.equal((await visitor.login(`guess${i}@example.com`, "wrong-password-1")).status, 401);
    }
    const blocked = await visitor.login("asha@example.com", "owner-password-1");
    assert.equal(blocked.status, 429);
    assert.match(blocked.text, /Too many wrong attempts from this computer/);
    const api = await visitor.api("POST", "/api/v1/auth/login", { email: "asha@example.com", password: "wrong-password-1" });
    assert.equal(api.status, 429, "the API shares the same counter");
});
