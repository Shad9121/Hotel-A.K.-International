// Protection shared by the admin pages and the staff API
const { randomUUID } = require("crypto");
const session = require("express-session");
const PgStore = require("connect-pg-simple")(session);
const helmet = require("helmet");
const { rateLimit } = require("express-rate-limit");
const { csrfSync } = require("csrf-sync");
const config = require("../config");
const { logError } = require("../../db/pool");
const { AppError } = require("../shared/errors");

// Every request gets an id, which also goes into the activity diary and error logs
function requestId(req, res, next) {
    req.id = randomUUID();
    res.set("X-Request-Id", req.id);
    next();
}

const headers = () => helmet({
    contentSecurityPolicy: {
        directives: {
            styleSrc: ["'self'", "https://fonts.googleapis.com"],
            fontSrc: ["'self'", "https://fonts.gstatic.com"],
            frameAncestors: ["'none'"],
            // Only the live HTTPS site should force HTTPS: it would break http://localhost
            upgradeInsecureRequests: config.isProduction ? [] : null,
        },
    },
    strictTransportSecurity: config.isProduction,
});

// Admin pages hold private data, so browsers must not keep copies
function noStore(req, res, next) {
    res.set("Cache-Control", "no-store");
    next();
}

// The browser holds only a random id. Everything else stays in the web_sessions table
function sessions(pool) {
    const store = new PgStore({
        pool,
        tableName: "web_sessions",
        // Expired sessions are cleared once an hour
        pruneSessionInterval: 60 * 60,
        errorLog: (...args) => logError("Session store:", args.find((arg) => arg instanceof Error) || { message: String(args[0]) }),
    });
    const middleware = session({
        name: "ak.sid",
        secret: config.sessionSecret,
        store,
        resave: false,
        saveUninitialized: false,
        // Ends after 8 hours without activity
        rolling: true,
        cookie: { httpOnly: true, sameSite: "lax", secure: config.isProduction, maxAge: 8 * 60 * 60 * 1000 },
    });
    return { middleware, store };
}

// Stops another website from submitting forms with a staff member's cookie
const csrf = csrfSync({
    getTokenFromRequest: (req) => req.body?._csrf ?? req.get("x-csrf-token"),
    size: 32,
});

const TOO_MANY = "Too many wrong attempts from this computer. Please try again after 15 minutes.";

// Slows down password guessing from one address. One counter for every way of trying a password:
// login and password change, pages and API. Successful attempts are not counted
const passwordLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: config.loginLimit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    handler: (req, res, next) => next(new AppError(429, "RATE_LIMITED", TOO_MANY)),
});

module.exports = { requestId, headers, noStore, sessions, csrf, passwordLimiter };
