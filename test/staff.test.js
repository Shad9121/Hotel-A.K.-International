// Staff login and staff management, tested through the running app
const { startApp, browser } = require("./helpers/admin");

const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("child_process");
const path = require("path");

const OWNER = { email: "asha@example.com", password: "owner-password-1" };
let app;
let owner;
// Ids filled in as the tests add people
const ids = {};
const passwords = {};

const visit = () => browser(app.base);
const sql = async (text, values) => (await app.pool.query(text, values)).rows;
const one = async (text, values) => (await sql(text, values))[0];
const roleId = async (code) => Number((await one("SELECT id FROM roles WHERE code = $1", [code])).id);
const idOf = async (email) => Number((await one("SELECT id FROM staff_users WHERE email = $1", [email])).id);
const temporaryPassword = (html) => html.match(/id="temporary-password" value="([^"]+)"/)?.[1];

// Adds a staff member as the Super Admin and returns their temporary password
async function addStaff(name, email, roleCode, extra = {}) {
    await owner.get("/admin/staff/new");
    const res = await owner.post("/admin/staff", { fullName: name, email, roleIds: [await roleId(roleCode)], ...extra });
    assert.equal(res.status, 200, res.text);
    return temporaryPassword(res.text);
}

// A signed-in person who has already replaced the temporary password
async function signedIn(email, password) {
    const user = visit();
    const res = await user.login(email, password);
    assert.equal(res.status, 303, `login failed for ${email}`);
    return user;
}

async function firstLogin(email, temporary, chosen) {
    const user = await signedIn(email, temporary);
    const res = await user.post("/admin/password", { currentPassword: temporary, newPassword: chosen, confirmPassword: chosen });
    assert.equal(res.status, 303, res.text);
    await user.get("/admin");
    return user;
}

test.before(async () => {
    app = await startApp();
    const { createSuperAdmin } = require("../src/modules/auth/bootstrap");
    const { id } = await createSuperAdmin(app.db, { fullName: "Asha Admin", ...OWNER });
    ids.owner = id;
    owner = await signedIn(OWNER.email, OWNER.password);
});

test.after(() => app.stop());

test("public pages work as before and set no cookie", async () => {
    const visitor = visit();
    for (const url of ["/", "/facilities", "/gallery", "/contact", "/health"]) {
        const res = await visitor.request("GET", url);
        assert.equal(res.status, 200, url);
        assert.equal(res.cookies.length, 0, `${url} set a cookie`);
    }
    assert.equal((await visitor.request("GET", "/no-such-page")).status, 404);
    // Only /api/v1/auth and /api/v1/admin belong to the staff side
    const other = await visitor.request("GET", "/api/v1/rooms");
    assert.equal(other.status, 404);
    assert.equal(other.cookies.length, 0);
});

test("the public footer links to the staff login once the admin panel is set up", async () => {
    assert.match((await visit().get("/")).text, /href="\/admin\/login"/);
});

test("admin pages and the staff API need a login", async () => {
    const visitor = visit();
    for (const url of ["/admin", "/admin/staff", "/admin/staff/1", "/admin/roles", "/admin/activity", "/admin/password"]) {
        const res = await visitor.request("GET", url);
        assert.equal(res.status, 303, url);
        assert.equal(res.location, "/admin/login", url);
    }
    for (const url of ["/api/v1/admin/staff", "/api/v1/admin/audit-logs", "/api/v1/auth/me"]) {
        const res = await visitor.request("GET", url);
        assert.equal(res.status, 401, url);
        assert.equal(res.json().error.code, "UNAUTHENTICATED");
    }
});

test("forms without the CSRF token are refused", async () => {
    const visitor = visit();
    await visitor.get("/admin/login");
    const res = await visitor.request("POST", "/admin/login", { form: OWNER });
    assert.equal(res.status, 403);
    assert.match(res.text, /out of date/);
    const api = await visitor.request("POST", "/api/v1/auth/login", { json: OWNER });
    assert.equal(api.status, 403);
    assert.equal(api.json().error.code, "CSRF");
    // A signed-in person is protected the same way
    assert.equal((await owner.request("POST", "/admin/logout", { form: {} })).status, 403);
    assert.equal((await owner.request("GET", "/admin")).status, 200);
});

test("login gives a new session id in a protected cookie", async () => {
    const visitor = visit();
    await visitor.get("/admin/login");
    const before = visitor.session();
    const res = await visitor.post("/admin/login", OWNER);
    assert.equal(res.status, 303);
    assert.equal(res.location, "/admin");
    assert.notEqual(visitor.session(), before);
    assert.match(res.cookies[0], /HttpOnly/);
    assert.match(res.cookies[0], /SameSite=Lax/);
    const home = await visitor.get("/admin");
    assert.match(home.text, /Welcome, Asha Admin/);
    assert.equal(home.headers.get("cache-control"), "no-store");
    assert.match(home.headers.get("content-security-policy"), /default-src 'self'/);
    assert.match(home.headers.get("content-security-policy"), /frame-ancestors 'none'/);
    // The old cookie, from before login, is not signed in
    const stale = await fetch(`${app.base}/admin`, { headers: { cookie: `ak.sid=${before}` }, redirect: "manual" });
    assert.equal(stale.status, 303);
});

test("adding staff gives a temporary password that must be changed", async () => {
    const temporary = await addStaff("Ravi Kumar", "Ravi@Example.com", "receptionist", { jobTitle: "Front desk", employeeCode: "AK-01" });
    assert.ok(temporary && temporary.length >= 10);
    ids.ravi = await idOf("ravi@example.com");
    const stored = await one("SELECT password_hash, must_change_password FROM staff_users WHERE id = $1", [ids.ravi]);
    assert.match(stored.password_hash, /^\$argon2id\$/);
    assert.equal(stored.must_change_password, true);
    // The temporary password is not shown again
    assert.doesNotMatch((await owner.get(`/admin/staff/${ids.ravi}`)).text, new RegExp(temporary));

    const ravi = await signedIn("ravi@example.com", temporary);
    for (const url of ["/admin", "/admin/staff"]) {
        const res = await ravi.request("GET", url);
        assert.equal(res.location, "/admin/password", url);
    }
    const api = await ravi.request("GET", "/api/v1/admin/departments");
    assert.equal(api.json().error.code, "PASSWORD_CHANGE_REQUIRED");

    await ravi.get("/admin/password");
    const short = await ravi.post("/admin/password", { currentPassword: temporary, newPassword: "short", confirmPassword: "short" });
    assert.equal(short.status, 422);
    assert.match(short.text, /at least 10 characters/);
    const mismatch = await ravi.post("/admin/password", { currentPassword: temporary, newPassword: "long-enough-1", confirmPassword: "long-enough-2" });
    assert.match(mismatch.text, /do not match/);
    const wrong = await ravi.post("/admin/password", { currentPassword: "not-the-password", newPassword: "long-enough-1", confirmPassword: "long-enough-1" });
    assert.match(wrong.text, /current password is not correct/);
    const same = await ravi.post("/admin/password", { currentPassword: temporary, newPassword: temporary, confirmPassword: temporary });
    assert.match(same.text, /different from the current one/);

    passwords.ravi = "ravi-own-password";
    const done = await ravi.post("/admin/password", { currentPassword: temporary, newPassword: passwords.ravi, confirmPassword: passwords.ravi });
    assert.equal(done.status, 303);
    assert.match((await ravi.get(done.location)).text, /Your new password is saved/);
});

test("the form explains what is wrong and keeps what was typed", async () => {
    await owner.get("/admin/staff/new");
    const receptionist = await roleId("receptionist");
    const bad = await owner.post("/admin/staff", { fullName: " ", email: "not-an-email", phone: "abc", roleIds: [receptionist] });
    assert.equal(bad.status, 422);
    assert.match(bad.text, /Enter the full name/);
    assert.match(bad.text, /valid email address/);
    assert.match(bad.text, /Use digits only/);
    assert.match(bad.text, /value="not-an-email"/);
    const noRole = await owner.post("/admin/staff", { fullName: "No Role", email: "norole@example.com" });
    assert.match(noRole.text, /Choose at least one role/);
    const sameEmail = await owner.post("/admin/staff", { fullName: "Copy", email: "RAVI@example.com", roleIds: [receptionist] });
    assert.equal(sameEmail.status, 409);
    assert.match(sameEmail.text, /already uses this email/);
    const sameCode = await owner.post("/admin/staff", { fullName: "Copy", email: "copy@example.com", employeeCode: "ak-01", roleIds: [receptionist] });
    assert.equal(sameCode.status, 409);
    assert.match(sameCode.text, /employee code is already used/);
    const noDepartment = await owner.post("/admin/staff", { fullName: "Copy", email: "copy@example.com", departmentId: "999", roleIds: [receptionist] });
    assert.match(noDepartment.text, /department from the list/);
    assert.equal((await sql("SELECT 1 FROM staff_users WHERE email IN ('copy@example.com', 'norole@example.com')")).length, 0);
});

test("editing saves profile details and roles", async () => {
    await owner.get(`/admin/staff/${ids.ravi}/edit`);
    const frontOffice = Number((await one("SELECT id FROM departments WHERE name = 'Front Office'")).id);
    const res = await owner.post(`/admin/staff/${ids.ravi}`, {
        fullName: "Ravi Kumar", email: "ravi@example.com", phone: "+91 98765 43210", employeeCode: "AK-01",
        jobTitle: "Senior front desk", departmentId: String(frontOffice), joinedOn: "2026-12-01",
        roleIds: [await roleId("receptionist")],
    });
    assert.equal(res.status, 303, res.text);
    const page = (await owner.get(res.location)).text;
    assert.match(page, /Changes saved/);
    assert.match(page, /Front Office/);
    assert.match(page, /Senior front desk/);
    assert.match(page, /1 Dec 2026/);
    const entry = await one("SELECT changes FROM audit_logs WHERE action = 'staff.updated' ORDER BY id DESC LIMIT 1");
    assert.deepEqual(entry.changes.fields.sort(), ["departmentId", "jobTitle", "joinedOn", "phone"]);
    // Saving the same values again writes nothing
    const count = async () => Number((await one("SELECT count(*) FROM audit_logs")).count);
    const before = await count();
    await owner.get(`/admin/staff/${ids.ravi}/edit`);
    await owner.post(`/admin/staff/${ids.ravi}`, {
        fullName: "Ravi Kumar", email: "ravi@example.com", phone: "+91 98765 43210", employeeCode: "AK-01",
        jobTitle: "Senior front desk", departmentId: String(frontOffice), joinedOn: "2026-12-01",
        roleIds: [await roleId("receptionist")],
    });
    assert.equal(await count(), before);
});

test("the server refuses what a role does not allow", async () => {
    const ravi = await signedIn("ravi@example.com", passwords.ravi);
    const home = (await ravi.get("/admin")).text;
    assert.doesNotMatch(home, /href="\/admin\/staff"/);
    assert.doesNotMatch(home, /Recent activity/);
    for (const url of ["/admin/staff", "/admin/staff/new", `/admin/staff/${ids.owner}`, "/admin/roles", "/admin/departments", "/admin/activity"]) {
        assert.equal((await ravi.request("GET", url)).status, 403, url);
    }
    const posts = [
        ["/admin/staff", { fullName: "Sneaky", email: "sneaky@example.com", roleIds: [await roleId("super_admin")] }],
        [`/admin/staff/${ids.owner}/reset-password`, {}],
        [`/admin/staff/${ids.owner}/deactivate`, {}],
        [`/admin/roles/${await roleId("receptionist")}`, { permissions: ["staff.manage"] }],
        ["/admin/departments", { name: "Sneaky" }],
    ];
    for (const [url, form] of posts) {
        assert.equal((await ravi.post(url, form)).status, 403, url);
    }
    for (const [method, url, body] of [["GET", "/api/v1/admin/staff"], ["POST", "/api/v1/admin/staff", {}], ["GET", "/api/v1/admin/audit-logs"]]) {
        const res = await ravi.api(method, url, body);
        assert.equal(res.status, 403, url);
        assert.equal(res.json().error.code, "FORBIDDEN");
    }
    assert.equal((await sql("SELECT 1 FROM staff_users WHERE email = 'sneaky@example.com'")).length, 0);
});

test("a manager can look at staff but not change them", async () => {
    const temporary = await addStaff("Meena Manager", "meena@example.com", "manager");
    passwords.meena = "meena-own-password";
    const meena = await firstLogin("meena@example.com", temporary, passwords.meena);
    ids.meena = await idOf("meena@example.com");
    const list = await meena.get("/admin/staff");
    assert.equal(list.status, 200);
    assert.match(list.text, /Ravi Kumar/);
    assert.doesNotMatch(list.text, /Add staff member/);
    assert.equal((await meena.request("GET", "/admin/staff/new")).status, 403);
    assert.equal((await meena.post(`/admin/staff/${ids.ravi}/deactivate`)).status, 403);
    assert.equal((await meena.get("/admin/activity")).status, 200);
    assert.equal((await meena.request("GET", `/admin/roles/${await roleId("manager")}`)).status, 200);
});

test("nobody can give or manage more access than their own", async () => {
    const managerRole = await roleId("manager");
    await owner.get(`/admin/roles/${managerRole}`);
    const current = await sql(
        "SELECT p.code FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = $1", [managerRole]);
    const saved = await owner.post(`/admin/roles/${managerRole}`, { permissions: [...current.map((row) => row.code), "staff.manage"] });
    assert.equal(saved.status, 303, saved.text);

    // The new permission works at once, without logging in again
    const meena = await signedIn("meena@example.com", passwords.meena);
    const form = await meena.get("/admin/staff/new");
    assert.equal(form.status, 200);
    assert.match(form.text, /you cannot give this role/);
    const helper = await meena.post("/admin/staff", { fullName: "New Helper", email: "helper@example.com", roleIds: [await roleId("receptionist")] });
    assert.equal(helper.status, 200);
    ids.helper = await idOf("helper@example.com");

    const superAdmin = await roleId("super_admin");
    const escalate = await meena.post("/admin/staff", { fullName: "Friend", email: "friend@example.com", roleIds: [superAdmin] });
    assert.equal(escalate.status, 403);
    assert.equal((await meena.post(`/admin/staff/${ids.helper}`, { fullName: "New Helper", email: "helper@example.com", roleIds: [superAdmin] })).status, 403);
    for (const action of ["reset-password", "deactivate", "unlock"]) {
        assert.equal((await meena.post(`/admin/staff/${ids.owner}/${action}`)).status, 403, action);
    }
    assert.equal((await meena.request("GET", `/admin/staff/${ids.owner}/edit`)).status, 403);
    const hijack = await meena.api("PATCH", `/api/v1/admin/staff/${ids.owner}`, { email: "meena2@example.com" });
    assert.equal(hijack.status, 403);
    // Nor raise their own access
    const own = await meena.api("PATCH", `/api/v1/admin/staff/${ids.meena}`, { roleIds: [managerRole, await roleId("receptionist")] });
    assert.equal(own.status, 403);
    assert.match(own.json().error.message, /your own roles/);
    assert.equal((await sql("SELECT 1 FROM staff_users WHERE email = 'friend@example.com'")).length, 0);
    assert.equal(await idOf(OWNER.email), ids.owner);
});

test("you can only change permissions that you have", async () => {
    const managerRole = await roleId("manager");
    const receptionistRole = await roleId("receptionist");
    await owner.get(`/admin/roles/${managerRole}`);
    const codes = async (role) => (await sql(
        "SELECT p.code FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = $1 ORDER BY 1", [role])).map((row) => row.code);
    await owner.post(`/admin/roles/${managerRole}`, { permissions: [...await codes(managerRole), "roles.manage"] });

    const meena = await signedIn("meena@example.com", passwords.meena);
    const before = await codes(receptionistRole);
    const res = await meena.api("PUT", `/api/v1/admin/roles/${receptionistRole}/permissions`, { permissions: [...before, "settings.manage"] });
    assert.equal(res.status, 403);
    assert.deepEqual(await codes(receptionistRole), before);
    const ok = await meena.api("PUT", `/api/v1/admin/roles/${receptionistRole}/permissions`, { permissions: [...before, "reports.view"] });
    assert.equal(ok.status, 200, ok.text);
    assert.ok((await codes(receptionistRole)).includes("reports.view"));
    const unknown = await meena.api("PUT", `/api/v1/admin/roles/${receptionistRole}/permissions`, { permissions: ["made.up"] });
    assert.equal(unknown.status, 422);
    assert.equal((await meena.api("PUT", `/api/v1/admin/roles/${await roleId("super_admin")}/permissions`, { permissions: [] })).status, 403);
    // Put the manager role back
    await owner.get(`/admin/roles/${managerRole}`);
    await owner.post(`/admin/roles/${managerRole}`, {
        permissions: (await codes(managerRole)).filter((code) => !["roles.manage", "staff.manage"].includes(code)),
    });
    assert.ok(!(await codes(managerRole)).includes("staff.manage"));
});

test("your own account cannot be turned off, and one administrator always remains", async () => {
    await owner.get("/admin");
    assert.equal((await owner.post(`/admin/staff/${ids.owner}/deactivate`)).status, 403);
    assert.equal((await owner.post(`/admin/staff/${ids.owner}/reset-password`)).status, 403);

    const temporary = await addStaff("Second Admin", "second@example.com", "super_admin");
    const second = await firstLogin("second@example.com", temporary, "second-own-password");
    ids.second = await idOf("second@example.com");
    const first = await signedIn(OWNER.email, OWNER.password);
    await first.get("/admin");

    // Both try to turn each other off at the same moment
    const results = await app.collide("SELECT 1 FROM staff_users WHERE id IN ($1, $2) FOR UPDATE", [ids.owner, ids.second], 2, () => Promise.all([
        first.post(`/admin/staff/${ids.second}/deactivate`),
        second.post(`/admin/staff/${ids.owner}/deactivate`),
    ]));
    // One succeeds and the other is told why, instead of the database having to break a deadlock
    assert.deepEqual(results.map((res) => res.status).sort(), [303, 409]);
    assert.match(results.find((res) => res.status === 409).text, /At least one active person/);
    const admins = await sql("SELECT id, is_active FROM staff_users WHERE id IN ($1, $2)", [ids.owner, ids.second]);
    assert.equal(admins.filter((row) => row.is_active).length, 1, "exactly one administrator must remain");

    // Put things back for the tests that follow
    await sql("UPDATE staff_users SET is_active = true WHERE id = $1", [ids.owner]);
    owner = await signedIn(OWNER.email, OWNER.password);
    await owner.get("/admin");
    await owner.post(`/admin/staff/${ids.second}/deactivate`);
    assert.equal((await one("SELECT is_active FROM staff_users WHERE id = $1", [ids.second])).is_active, false);
});

test("five wrong passwords lock the account without saying so", async () => {
    const visitor = visit();
    const attempt = async (email, password) => {
        const res = await visitor.login(email, password);
        return { status: res.status, message: res.text.match(/class="message" role="alert">([^<]+)</)?.[1] };
    };
    const unknown = await attempt("nobody@example.com", "whatever-password");
    for (let i = 0; i < 5; i += 1) {
        assert.deepEqual(await attempt("ravi@example.com", `wrong-password-${i}`), unknown);
    }
    const stored = await one("SELECT failed_login_count, locked_until FROM staff_users WHERE id = $1", [ids.ravi]);
    assert.equal(stored.failed_login_count, 5);
    assert.ok(stored.locked_until > new Date());
    // Even the right password is refused while locked, with the same words
    assert.deepEqual(await attempt("ravi@example.com", passwords.ravi), unknown);

    await owner.get(`/admin/staff/${ids.ravi}`);
    assert.match((await owner.get("/admin/staff?status=locked")).text, /Ravi Kumar/);
    assert.equal((await owner.post(`/admin/staff/${ids.ravi}/unlock`)).status, 303);
    await signedIn("ravi@example.com", passwords.ravi);

    // A lock that has run out starts a new count
    await sql("UPDATE staff_users SET failed_login_count = 5, locked_until = now() - interval '1 minute' WHERE id = $1", [ids.ravi]);
    await attempt("ravi@example.com", "wrong-again-password");
    assert.equal((await one("SELECT failed_login_count FROM staff_users WHERE id = $1", [ids.ravi])).failed_login_count, 1);
    await signedIn("ravi@example.com", passwords.ravi);
});

test("guesses sent all at once are still counted one by one", async () => {
    await sql("UPDATE staff_users SET failed_login_count = 0, locked_until = NULL WHERE id = $1", [ids.ravi]);
    const visitors = Array.from({ length: 7 }, () => visit());
    await Promise.all(visitors.map((visitor) => visitor.get("/admin/login")));
    await app.collide("SELECT 1 FROM staff_users WHERE id = $1 FOR UPDATE", [ids.ravi], 7, () => Promise.all(
        visitors.map((visitor, i) => visitor.post("/admin/login", { email: "ravi@example.com", password: `parallel-guess-${i}` })),
    ));
    const stored = await one("SELECT failed_login_count, locked_until FROM staff_users WHERE id = $1", [ids.ravi]);
    assert.equal(stored.failed_login_count, 5);
    assert.ok(stored.locked_until > new Date());
    await sql("UPDATE staff_users SET failed_login_count = 0, locked_until = NULL WHERE id = $1", [ids.ravi]);
});

test("turning an account off signs the person out", async () => {
    const ravi = await signedIn("ravi@example.com", passwords.ravi);
    await owner.get(`/admin/staff/${ids.ravi}`);
    assert.equal((await owner.post(`/admin/staff/${ids.ravi}/deactivate`)).status, 303);
    assert.equal((await ravi.request("GET", "/admin")).location, "/admin/login");
    assert.equal((await visit().login("ravi@example.com", passwords.ravi)).status, 401);
    assert.equal((await owner.post(`/admin/staff/${ids.ravi}/activate`)).status, 303);
    await signedIn("ravi@example.com", passwords.ravi);
});

test("a password reset ends the old sessions and the old password", async () => {
    const ravi = await signedIn("ravi@example.com", passwords.ravi);
    await owner.get(`/admin/staff/${ids.ravi}`);
    const res = await owner.post(`/admin/staff/${ids.ravi}/reset-password`);
    const temporary = temporaryPassword(res.text);
    assert.ok(temporary);
    assert.equal((await ravi.request("GET", "/admin")).location, "/admin/login");
    assert.equal((await visit().login("ravi@example.com", passwords.ravi)).status, 401);
    passwords.ravi = "ravi-second-password";
    await firstLogin("ravi@example.com", temporary, passwords.ravi);
});

test("changing your password signs out your other devices only", async () => {
    const phone = await signedIn("ravi@example.com", passwords.ravi);
    const desk = await signedIn("ravi@example.com", passwords.ravi);
    await desk.get("/admin/password");
    const chosen = "ravi-third-password";
    const res = await desk.post("/admin/password", { currentPassword: passwords.ravi, newPassword: chosen, confirmPassword: chosen });
    assert.equal(res.status, 303);
    passwords.ravi = chosen;
    assert.equal((await desk.request("GET", "/admin")).status, 200);
    assert.equal((await phone.request("GET", "/admin")).location, "/admin/login");
});

test("logging out ends the session", async () => {
    const ravi = await signedIn("ravi@example.com", passwords.ravi);
    await ravi.get("/admin");
    const cookie = ravi.session();
    const res = await ravi.post("/admin/logout");
    assert.equal(res.location, "/admin/login");
    const replay = await fetch(`${app.base}/admin`, { headers: { cookie: `ak.sid=${cookie}` }, redirect: "manual" });
    assert.equal(replay.status, 303);
});

test("departments can be added, renamed and turned off", async () => {
    await owner.get("/admin/departments");
    assert.equal((await owner.post("/admin/departments", { name: "Laundry" })).status, 303);
    const laundry = Number((await one("SELECT id FROM departments WHERE name = 'Laundry'")).id);
    const again = await owner.post("/admin/departments", { name: "laundry" });
    assert.equal(again.status, 409);
    assert.match(again.text, /already exists/);
    assert.equal((await owner.post("/admin/departments", { name: "  " })).status, 422);
    assert.equal((await owner.post(`/admin/departments/${laundry}`, { name: "Linen" })).status, 303);
    assert.match((await owner.get("/admin/staff/new")).text, /Linen/);
    await owner.get("/admin/departments");
    assert.equal((await owner.post(`/admin/departments/${laundry}`, { isActive: "false" })).status, 303);
    assert.doesNotMatch((await owner.get("/admin/staff/new")).text, /Linen/);
});

test("the diary records actions, holds no secrets and cannot be changed", async () => {
    const actions = (await sql("SELECT DISTINCT action FROM audit_logs")).map((row) => row.action);
    for (const action of [
        "auth.login", "auth.logout", "auth.login_failed", "auth.locked", "auth.password_changed", "staff.bootstrap",
        "staff.created", "staff.updated", "staff.deactivated", "staff.activated", "staff.password_reset",
        "staff.unlocked", "role.permissions_changed", "department.created", "department.updated",
    ]) {
        assert.ok(actions.includes(action), `${action} is missing`);
    }
    const everything = JSON.stringify(await sql("SELECT * FROM audit_logs"));
    assert.doesNotMatch(everything, /argon2|own-password|owner-password|second-password|third-password|@example\.com/);
    await assert.rejects(sql("UPDATE audit_logs SET action = 'x'"), { code: "AK002" });
    await assert.rejects(sql("DELETE FROM audit_logs"), { code: "AK002" });
    await assert.rejects(sql("TRUNCATE audit_logs"), { code: "AK002" });

    const page = await owner.get("/admin/activity?action=auth.locked");
    assert.match(page.text, /Account locked after wrong passwords/);
    assert.match(page.text, /Not signed in/);
    const api = (await owner.request("GET", `/api/v1/admin/audit-logs?staffId=${ids.ravi}&limit=999`)).json();
    assert.ok(api.meta.total > 0);
    assert.ok(api.data.every((entry) => entry.entityId === ids.ravi || entry.actorName === "Ravi Kumar"));
});

test("names are shown as text, never run as HTML", async () => {
    await addStaff("<script>alert(1)</script>", "script@example.com", "housekeeping", { jobTitle: "\"><img src=x onerror=alert(1)>" });
    for (const url of ["/admin/staff", `/admin/staff/${await idOf("script@example.com")}`, "/admin/activity"]) {
        const page = (await owner.get(url)).text;
        assert.doesNotMatch(page, /<script>alert|<img src=x/, url);
        assert.match(page, /&lt;script&gt;alert/, url);
    }
});

test("search and filters accept any text", async () => {
    for (const q of ["%", "_", "\\", "'; DROP TABLE staff_users; --", "ravi"]) {
        const res = await owner.request("GET", `/admin/staff?q=${encodeURIComponent(q)}&status=nonsense&roleId=abc&page=-5`);
        assert.equal(res.status, 200, q);
        assert.equal(res.text.includes("ravi@example.com"), q === "ravi", q);
    }
    assert.match((await owner.get("/admin/staff?page=99")).text, /No staff member matches/);
    assert.equal((await owner.request("GET", "/admin/staff/abc")).status, 404);
    assert.equal((await owner.request("GET", "/admin/staff/999999")).status, 404);
    assert.equal((await owner.request("GET", "/admin/nothing")).status, 404);
});

test("the JSON API follows the same rules", async () => {
    const client = visit();
    const login = await client.api("POST", "/api/v1/auth/login", OWNER);
    assert.equal(login.status, 200, login.text);
    const me = (await client.request("GET", "/api/v1/auth/me")).json().data;
    assert.equal(me.email, OWNER.email);
    assert.equal(me.permissions.length, 32);

    const failed = await visit().api("POST", "/api/v1/auth/login", { email: OWNER.email, password: "wrong-password-x" });
    assert.equal(failed.status, 401);
    assert.equal(failed.json().error.code, "LOGIN_FAILED");

    const created = await client.api("POST", "/api/v1/admin/staff", { fullName: "Api Person", email: "api@example.com", roleIds: [await roleId("restaurant")] });
    assert.equal(created.status, 201, created.text);
    const { id, temporaryPassword: temporary } = created.json().data;
    assert.ok(temporary);

    const changed = await client.api("PATCH", `/api/v1/admin/staff/${id}`, { jobTitle: "Waiter", isActive: false });
    assert.equal(changed.status, 200, changed.text);
    assert.equal(changed.json().data.jobTitle, "Waiter");
    assert.equal(changed.json().data.isActive, false);
    // Values that were not sent stay as they were
    assert.equal(changed.json().data.fullName, "Api Person");

    const invalid = await client.api("POST", "/api/v1/admin/staff", { email: "x" });
    assert.equal(invalid.status, 422);
    assert.ok(invalid.json().error.details.some((detail) => detail.field === "fullName"));

    const list = (await client.request("GET", "/api/v1/admin/staff?q=api")).json();
    assert.equal(list.meta.total, 1);
    assert.doesNotMatch(JSON.stringify([list, changed.json()]), /password_hash|passwordHash|argon2/);

    const broken = await client.request("POST", "/api/v1/auth/logout", { headers: { "content-type": "application/json" } });
    assert.equal(broken.status, 403);
    assert.equal((await client.api("POST", "/api/v1/auth/logout")).status, 204);
    assert.equal((await client.request("GET", "/api/v1/auth/me")).status, 401);
});

test("the create-admin command makes a login and can reset it", async () => {
    const run = (answers) => new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [path.join(__dirname, "..", "scripts", "create-super-admin.js")]);
        let output = "";
        child.stdout.on("data", (chunk) => { output += chunk; });
        child.stderr.on("data", (chunk) => { output += chunk; });
        child.on("close", (code) => (code === 0 ? resolve(output) : reject(new Error(output))));
        child.stdin.end(`${answers.join("\n")}\n`);
    });
    const made = await run(["Terminal.Owner@Example.com", "Terminal Owner", "from-terminal-1", "from-terminal-1"]);
    assert.match(made, /Super Admin login is ready/);
    assert.doesNotMatch(made, /from-terminal-1/);
    await signedIn("terminal.owner@example.com", "from-terminal-1");

    assert.match(await run(["terminal.owner@example.com", "no"]), /Nothing was changed/);
    await run(["terminal.owner@example.com", "yes", "from-terminal-2", "from-terminal-2"]);
    await signedIn("terminal.owner@example.com", "from-terminal-2");
    assert.equal((await visit().login("terminal.owner@example.com", "from-terminal-1")).status, 401);
});
