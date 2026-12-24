const { loadAccess } = require("../modules/auth/service");
const { AppError, forbidden } = require("../shared/errors");

// A login never lasts longer than this, however busy the person is
const MAX_SESSION_MS = 24 * 60 * 60 * 1000;

const regenerate = (req) => new Promise((resolve, reject) => req.session.regenerate((err) => (err ? reject(err) : resolve())));
const save = (req) => new Promise((resolve, reject) => req.session.save((err) => (err ? reject(err) : resolve())));
const destroy = (req) => new Promise((resolve, reject) => req.session.destroy((err) => (err ? reject(err) : resolve())));

// A new session id at login, so an id planted in the browser before login is worthless
async function startSession(req, staffId) {
    await regenerate(req);
    req.session.staffId = staffId;
    req.session.loginAt = Date.now();
    await save(req);
}

// Reads who is signed in, with their permissions, fresh from the database on every request
const loadStaff = (db) => async (req, res, next) => {
    req.staff = null;
    const { staffId, loginAt } = req.session;
    if (staffId) {
        const staff = Date.now() - loginAt < MAX_SESSION_MS ? await loadAccess(db, staffId) : null;
        if (staff && staff.isActive) {
            req.staff = staff;
        } else {
            await regenerate(req);
        }
    }
    next();
};

// Who did it, for the activity diary
const auditContext = (req) => ({
    actorId: req.staff?.id ?? null,
    ip: req.ip,
    userAgent: (req.get("user-agent") || "").slice(0, 300),
    requestId: req.id,
});

// The API answers with JSON errors, the pages send the person to the right screen
const signedIn = ({ api }) => (req, res, next) => {
    if (req.staff) {
        return next();
    }
    if (api) {
        throw new AppError(401, "UNAUTHENTICATED", "Please log in.");
    }
    res.redirect(303, "/admin/login");
};

// A temporary password must be replaced before anything else can be done
const passwordReady = ({ api }) => (req, res, next) => {
    if (!req.staff.mustChangePassword) {
        return next();
    }
    if (api) {
        throw new AppError(403, "PASSWORD_CHANGE_REQUIRED", "Change your temporary password first.");
    }
    res.redirect(303, "/admin/password");
};

// The real check is here on the server. Hiding a button in the page is not protection
const requirePermission = (...codes) => (req, res, next) => {
    if (codes.some((code) => req.staff.permissions.has(code))) {
        return next();
    }
    throw forbidden();
};

module.exports = { startSession, destroy, loadStaff, auditContext, signedIn, passwordReady, requirePermission };
