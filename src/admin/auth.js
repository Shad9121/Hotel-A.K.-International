// Passwords, login sessions and the checks that protect the admin pages
const crypto = require("node:crypto");
const { promisify } = require("node:util");

const scrypt = promisify(crypto.scrypt);
const COOKIE = "ak_admin";
const SESSION_HOURS = 12;

const sha256 = (value) => crypto.createHash("sha256").update(value).digest("hex");

async function hashPassword(password) {
    const salt = crypto.randomBytes(16);
    const key = await scrypt(password, salt, 64);
    return `scrypt:${salt.toString("hex")}:${key.toString("hex")}`;
}

async function verifyPassword(password, stored) {
    const [, salt, key] = stored.split(":");
    const expected = Buffer.from(key, "hex");
    const actual = await scrypt(password, Buffer.from(salt, "hex"), expected.length);
    return crypto.timingSafeEqual(actual, expected);
}

const cookieOptions = () => ({
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    path: "/admin",
});

function readToken(req) {
    const match = (req.headers.cookie || "").match(new RegExp(`(?:^|;\\s*)${COOKIE}=([a-f0-9]{64})`));
    return match ? match[1] : null;
}

// Only a hash of the token is stored, so a copy of the database cannot be used to log in
async function startSession(db, res, adminId) {
    const token = crypto.randomBytes(32).toString("hex");
    await db.query("DELETE FROM admin_sessions WHERE expires_at < now()");
    await db.query(
        "INSERT INTO admin_sessions (token_hash, admin_id, expires_at) VALUES ($1, $2, now() + make_interval(hours => $3))",
        [sha256(token), adminId, SESSION_HOURS]);
    res.cookie(COOKIE, token, { ...cookieOptions(), maxAge: SESSION_HOURS * 60 * 60 * 1000 });
}

async function endSession(db, req, res) {
    const token = readToken(req);
    if (token) {
        await db.query("DELETE FROM admin_sessions WHERE token_hash = $1", [sha256(token)]);
    }
    res.clearCookie(COOKIE, cookieOptions());
}

const requireAdmin = (db) => async (req, res, next) => {
    const token = readToken(req);
    const found = token && (await db.query(
        "SELECT a.id, a.username FROM admin_sessions s JOIN admins a ON a.id = s.admin_id WHERE s.token_hash = $1 AND s.expires_at > now()",
        [sha256(token)])).rows[0];
    if (!found) {
        return res.redirect(303, "/admin/login");
    }
    res.locals.admin = found;
    next();
};

// False when the browser says the form came from another website
function isSameOrigin(req) {
    const site = req.get("sec-fetch-site");
    const origin = req.get("origin");
    let allowed = !site || site === "same-origin";
    if (allowed && origin) {
        allowed = URL.canParse(origin) && new URL(origin).host === req.get("host");
    }
    return allowed;
}

// Refuses forms that another website sends using the owner's login
function sameOrigin(req, res, next) {
    if (req.method === "POST" && !isSameOrigin(req)) {
        return res.status(403).send("This request was refused.");
    }
    next();
}

// After 5 wrong passwords from one address, wait 15 minutes
const failures = new Map();
const WINDOW = 15 * 60 * 1000;
const loginLimit = {
    blocked(ip) {
        const entry = failures.get(ip);
        if (entry && entry.until < Date.now()) {
            failures.delete(ip);
            return false;
        }
        return Boolean(entry) && entry.count >= 5;
    },
    failed(ip) {
        const entry = failures.get(ip) || { count: 0, until: Date.now() + WINDOW };
        entry.count += 1;
        failures.set(ip, entry);
    },
    passed: (ip) => failures.delete(ip),
};

module.exports = { hashPassword, verifyPassword, startSession, endSession, requireAdmin, sameOrigin, isSameOrigin, loginLimit };
