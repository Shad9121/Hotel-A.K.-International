// The staff side of the site: admin pages under /admin and the staff API under /api/v1.
// The public pages are not touched by anything in here
const express = require("express");
const config = require("./config");
const db = require("./db/client");
const { pool } = require("../db/pool");
const security = require("./middleware/security");
const { loadStaff, signedIn, passwordReady } = require("./middleware/auth");
const { pageErrors, apiErrors } = require("./middleware/errors");
const { notFound, AppError } = require("./shared/errors");
const format = require("./shared/format");
const auth = require("./modules/auth/routes");
const dashboard = require("./modules/dashboard/routes");
const staff = require("./modules/staff/routes");
const roles = require("./modules/roles/routes");
const departments = require("./modules/departments/routes");
const audit = require("./modules/audit/routes");

const notices = {
    saved: "Changes saved.",
    password: "Your new password is saved.",
    activated: "The account is turned on.",
    deactivated: "The account is turned off, and the person is signed out.",
    unlocked: "The account is unlocked.",
    department: "Departments saved.",
    role: "Permissions saved.",
};

// Why the admin panel cannot run, or "" when it can
function missingSetup() {
    if (!pool) {
        return "DATABASE_URL is missing";
    }
    return config.sessionSecret ? "" : "SESSION_SECRET is missing (run: npm run create-admin)";
}

function adminRouter() {
    const router = express.Router();
    const missing = missingSetup();

    if (missing) {
        console.warn(`Admin panel is off: ${missing}.`);
        router.use(["/admin", "/api/v1/auth", "/api/v1/admin"], (req, res) => res.status(503).type("text").send("The admin panel is not set up yet."));
        return { router, ready: false, close: () => {} };
    }

    const { middleware: session, store } = security.sessions(pool);
    const common = [security.requestId, security.headers(), security.noStore];

    const pages = express.Router();
    pages.use(...common, express.urlencoded({ extended: false, limit: "20kb" }), session);
    pages.use((req, res, next) => {
        req.staff = null;
        // Values every admin screen uses
        Object.assign(res.locals, {
            format,
            staff: null,
            notice: "",
            csrf: () => req.csrfToken?.() ?? "",
            path: req.path,
        });
        next();
    });
    pages.use(loadStaff(db), security.csrf.csrfSynchronisedProtection, (req, res, next) => {
        res.locals.staff = req.staff;
        res.locals.notice = Object.hasOwn(notices, req.query.done ?? "") ? notices[req.query.done] : "";
        next();
    });
    pages.use(auth.pages(db));
    // Everything below needs a finished login
    pages.use(signedIn({ api: false }), passwordReady({ api: false }));
    pages.use("/", dashboard.pages(db));
    pages.use("/staff", staff.pages(db));
    pages.use("/roles", roles.pages(db));
    pages.use("/departments", departments.pages(db));
    pages.use("/activity", audit.pages(db));
    pages.use(() => {
        throw notFound("This admin page does not exist.");
    });
    pages.use(pageErrors);

    const api = express.Router();
    api.use(...common, express.json({ limit: "20kb" }), session, loadStaff(db), security.csrf.csrfSynchronisedProtection);
    api.use("/auth", auth.api(db));
    const admin = express.Router();
    admin.use(signedIn({ api: true }), passwordReady({ api: true }));
    admin.use("/staff", staff.api(db));
    admin.use("/roles", roles.api(db));
    admin.use("/departments", departments.api(db));
    admin.use("/audit-logs", audit.api(db));
    api.use("/admin", admin);
    api.use(() => {
        throw new AppError(404, "NOT_FOUND", "This address does not exist.");
    });
    api.use(apiErrors);

    router.use("/admin", pages);
    // Only these two parts of /api/v1: public APIs added later must not get staff sessions
    router.use("/api/v1", (req, res, next) => (/^\/(auth|admin)(\/|$)/.test(req.path) ? api(req, res, next) : next()));

    return { router, ready: true, close: () => store.close() };
}

module.exports = { adminRouter };
