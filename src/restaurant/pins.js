// Room PINs for food ordering, and the pass a guest's browser gets after typing one
const crypto = require("node:crypto");

const COOKIE = "ak_guest";
const SESSION_HOURS = 24;
// Today's date at the hotel, whatever time zone the server is in
const TODAY = "(now() AT TIME ZONE 'Asia/Kolkata')::date";
// Who may order: checked in, and the check-out day has not passed
const STAYING = `b.status = 'checked_in' AND b.check_out >= ${TODAY}`;

const secret = () => (process.env.PIN_SECRET?.length >= 32 ? process.env.PIN_SECRET : "");
// Without PIN_SECRET the hotel works as before, only food ordering is off
const enabled = () => Boolean(secret());
const sha256 = (value) => crypto.createHash("sha256").update(value).digest("hex");
const key = (purpose) => crypto.createHmac("sha256", secret()).update(purpose).digest();
const hashPin = (pin) => crypto.createHmac("sha256", key("pin-lookup")).update(pin).digest("hex");

function seal(pin) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", key("pin-seal"), iv);
    const data = Buffer.concat([cipher.update(pin, "utf8"), cipher.final()]);
    return [iv, cipher.getAuthTag(), data].map((part) => part.toString("hex")).join(".");
}

// Returns "" when the PIN cannot be read, for example after PIN_SECRET was changed
function open(sealed) {
    if (!sealed || !enabled()) return "";
    try {
        const [iv, tag, data] = sealed.split(".").map((part) => Buffer.from(part, "hex"));
        const decipher = crypto.createDecipheriv("aes-256-gcm", key("pin-seal"), iv);
        decipher.setAuthTag(tag);
        return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
    } catch {
        return "";
    }
}

async function revokePins(db, bookingId) {
    await db.query("DELETE FROM guest_sessions WHERE pin_id IN (SELECT id FROM guest_pins WHERE booking_id = $1)", [bookingId]);
    await db.query("UPDATE guest_pins SET revoked_at = now() WHERE booking_id = $1 AND revoked_at IS NULL", [bookingId]);
}

// Call inside a transaction. A new random PIN replaces any earlier one of this booking
async function issuePin(db, bookingId) {
    await revokePins(db, bookingId);
    for (let tries = 0; tries < 20; tries++) {
        const pin = String(crypto.randomInt(1000000)).padStart(6, "0");
        // Nothing is added when another guest has this number right now: then another is drawn
        const added = await db.query(
            "INSERT INTO guest_pins (booking_id, pin_hash, pin_sealed) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
            [bookingId, hashPin(pin), seal(pin)]);
        if (added.rowCount) return pin;
    }
    throw new Error("No free PIN was found");
}

// Counts tries per key for 15 minutes. A try is counted before the database is asked,
// so many requests sent at once cannot slip past the limit
function limiter(max) {
    const WINDOW = 15 * 60 * 1000;
    const tries = new Map();
    return {
        take(name) {
            const now = Date.now();
            if (tries.size > 10000) {
                for (const [other, entry] of tries) if (entry.until < now) tries.delete(other);
            }
            let entry = tries.get(name);
            if (!entry || entry.until < now) tries.set(name, (entry = { count: 0, until: now + WINDOW }));
            if (entry.count >= max) return false;
            entry.count += 1;
            return true;
        },
        giveBack(name) {
            const entry = tries.get(name);
            if (entry?.count) entry.count -= 1;
        },
    };
}
const perVisitor = limiter(5);
const everyone = limiter(100);

const cookieOptions = () => ({
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    path: "/restaurant",
});

function readToken(req) {
    const match = (req.headers.cookie || "").match(new RegExp(`(?:^|;\\s*)${COOKIE}=([a-f0-9]{64})`));
    return match ? match[1] : null;
}

// Returns { blocked }, { wrong } or { token, guest }
async function signIn(db, ip, pin) {
    if (!perVisitor.take(ip)) return { blocked: true };
    if (!everyone.take("all")) {
        perVisitor.giveBack(ip);
        return { blocked: true };
    }
    const found = /^\d{6}$/.test(pin) && (await db.query(
        `SELECT p.id, b.id AS booking_id, b.guest_name, r.number AS room
         FROM guest_pins p JOIN bookings b ON b.id = p.booking_id JOIN rooms r ON r.id = b.room_id
         WHERE p.pin_hash = $1 AND p.revoked_at IS NULL AND ${STAYING}`, [hashPin(pin)])).rows[0];
    if (!found) return { wrong: true };
    // A right PIN does not count against the limit
    perVisitor.giveBack(ip);
    everyone.giveBack("all");
    const token = crypto.randomBytes(32).toString("hex");
    await db.query("DELETE FROM guest_sessions WHERE expires_at < now()");
    await db.query(
        "INSERT INTO guest_sessions (token_hash, pin_id, expires_at) VALUES ($1, $2, now() + make_interval(hours => $3))",
        [sha256(token), found.id, SESSION_HOURS]);
    const { id, ...guest } = found;
    return { token, guest };
}

// The booking behind a browser's pass, or undefined. Checked again on every request.
// "lock" holds the booking row, so a check-out cannot happen while an order is being saved
async function guestOf(db, req, lock = "") {
    const token = readToken(req);
    if (!token) return undefined;
    return (await db.query(
        `SELECT b.id AS booking_id, b.guest_name, r.number AS room
         FROM guest_sessions s
         JOIN guest_pins p ON p.id = s.pin_id AND p.revoked_at IS NULL
         JOIN bookings b ON b.id = p.booking_id AND ${STAYING}
         JOIN rooms r ON r.id = b.room_id
         WHERE s.token_hash = $1 AND s.expires_at > now() ${lock}`, [sha256(token)])).rows[0];
}

const setCookie = (res, token) => res.cookie(COOKIE, token, { ...cookieOptions(), maxAge: SESSION_HOURS * 60 * 60 * 1000 });

async function signOut(db, req, res) {
    const token = readToken(req);
    if (token) await db.query("DELETE FROM guest_sessions WHERE token_hash = $1", [sha256(token)]);
    res.clearCookie(COOKIE, cookieOptions());
}

module.exports = { enabled, open, issuePin, revokePins, signIn, setCookie, signOut, guestOf };
