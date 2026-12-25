// The admin panel: login, dashboard, rooms and bookings
const express = require("express");
const hotel = require("../../data/hotel");
const { pool, transaction, logError } = require("../../db/pool");
const auth = require("./auth");
const { whatsappNumber } = require("./enquiries");
const search = require("./search");
const galleryAdmin = require("./gallery");
const attendanceAdmin = require("./attendance");
const offersAdmin = require("./offers");
const enquiriesAdmin = require("./enquiries");
const editBooking = require("./edit-booking");
const restaurantAdmin = require("./restaurant");
const foodAdmin = require("./food-orders");
const pins = require("../restaurant/pins");
const maintenanceAdmin = require("./maintenance");
const { afterGuestLeaves } = require("./maintenance-data");
const { idTypes } = require("../booking/service");
const { MAX_PRICE, readPrices } = require("../prices");

const router = express.Router();
const roomTypes = Object.fromEntries(hotel.rooms.options.map((room) => [room.id, room.name]));
const conditions = { ready: "Ready", cleaning: "Cleaning", closed: "Closed" };
const statuses = { booked: "Booked", checked_in: "Checked in", checked_out: "Checked out", cancelled: "Cancelled" };

// Today's date at the hotel, whatever time zone the server is in
const TODAY = "(now() AT TIME ZONE 'Asia/Kolkata')::date";

// Messages are picked by code, so nothing from the address bar is ever shown on the page
const messages = {
    roomAdded: "Room added.",
    roomSaved: "Room saved.",
    roomDeleted: "Room deleted.",
    roomExists: "A room with this number already exists.",
    roomInvalid: "Enter a room number (letters, digits or -, up to 10) and choose a type.",
    roomUsed: "This room has bookings or maintenance records, so it cannot be deleted. Set it to Closed instead.",
    booked: "Booking saved.",
    checkedIn: "Guest checked in.",
    pinMade: "Food PIN made.",
    pinOff: "Food ordering is off on this server, so no PIN could be made.",
    dishSaved: "Dish saved. The website shows it now.",
    dishDeleted: "Dish deleted.",
    dishGone: "This dish was already deleted.",
    categoryAdded: "Category added.",
    categorySaved: "Category renamed.",
    categoryDeleted: "Category deleted.",
    categoryExists: "A category with this name already exists.",
    categoryInvalid: "Enter a category name, up to 30 letters.",
    categoryUsed: "This category has dishes. Move them to another category first.",
    orderChanged: "This order was already changed. Check it again.",
    checkedOut: "Guest checked out. The room is now marked Cleaning.",
    checkedOutClosed: "Guest checked out. The room stays Closed for maintenance.",
    mCreated: "Maintenance query created.",
    mSaved: "Changes saved.",
    mStatus: "Status updated.",
    mSame: "That is already the status.",
    mFileRemoved: "File removed.",
    mCatAdded: "Category added.",
    mCatExists: "This category already exists.",
    mCatInvalid: "Enter a category name of up to 40 letters.",
    cancelled: "Booking cancelled.",
    edited: "Booking updated.",
    moved: "Booking updated. The old room is now marked Cleaning.",
    early: "This booking has not started yet, so the guest cannot be checked in.",
    expired: "The dates of this booking are over. Cancel it and make a new one.",
    notReady: "This room is not Ready. Change it on the Rooms page first.",
    occupied: "Another guest is still checked in to this room.",
    changed: "This booking was already changed. Check the list again.",
    offerSaved: "Offer saved. It shows on the booking page during its dates.",
    offerOn: "The offer is on again.",
    offerOff: "The offer is off. The website shows the usual prices.",
    offerClash: "Another offer is already on for some of these dates. Turn it off first.",
    pricesSaved: "Room prices saved. The website shows them now.",
    priceInvalid: `Nothing was saved. A price must be a whole number from 1 to ${MAX_PRICE}, or empty.`,
    photoAdded: "Photo added to the gallery.",
    photoRemoved: "Photo removed from the gallery.",
    attendanceInvalid: "That attendance could not be saved. Please check the date and try again.",
    staffAdded: "Staff member added.",
    staffLeft: "Marked as left. Their old attendance is kept.",
    staffBack: "Marked as working again.",
    staffExists: "This person is already on the staff list.",
};

router.use((req, res, next) => {
    res.set({
        "Cache-Control": "no-store",
        "X-Frame-Options": "DENY",
        "X-Robots-Tag": "noindex, nofollow",
        "Referrer-Policy": "same-origin",
    });
    Object.assign(res.locals, { roomTypes, conditions, statuses, idTypes, orderingOn: pins.enabled(), admin: null, page: "", notice: messages[req.query.msg] || "" });
    if (!pool) {
        return res.status(503).render("admin/message", { heading: "Admin panel unavailable", text: "The database is not set up on this server." });
    }
    next();
});
router.use(express.urlencoded({ extended: false, limit: "10kb" }));
router.use(auth.sameOrigin);

const field = (req, name, limit = 100) => {
    const value = req.body && req.body[name];
    return typeof value === "string" ? value.trim().slice(0, limit) : "";
};
const isId = (value) => /^\d{1,9}$/.test(value);
const isDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value)
    && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().startsWith(value);

router.get("/login", (req, res) => res.render("admin/login", { error: "" }));

router.post("/login", async (req, res) => {
    const fail = (status, error) => res.status(status).render("admin/login", { error });
    if (auth.loginLimit.blocked(req.ip)) {
        return fail(429, "Too many wrong tries. Please wait 15 minutes.");
    }
    const username = field(req, "username", 50);
    const password = typeof req.body?.password === "string" ? req.body.password.slice(0, 200) : "";
    const admin = (await pool.query("SELECT id, password_hash FROM admins WHERE username = $1", [username])).rows[0];
    // A wrong username takes as long as a wrong password, so usernames cannot be guessed
    const matches = await auth.verifyPassword(password, admin ? admin.password_hash : `scrypt:00:${"00".repeat(64)}`);
    if (!admin || !matches) {
        auth.loginLimit.failed(req.ip);
        return fail(401, "Wrong username or password.");
    }
    auth.loginLimit.passed(req.ip);
    await auth.startSession(pool, res, admin.id);
    res.redirect(303, "/admin");
});

router.use(auth.requireAdmin(pool));

// The open panel asks this for website bookings made after the last one it knows
const latestId = async () => (await pool.query("SELECT coalesce(max(id), 0)::int AS id FROM online_bookings")).rows[0].id;

router.use(async (req, res, next) => {
    // Read before the lists, so a booking arriving in between is announced rather than missed
    if (req.method === "GET") {
        res.locals.latest = await latestId();
        res.locals.latestEnquiry = await enquiriesAdmin.latestEnquiryId();
        res.locals.latestOrder = await foodAdmin.latestOrderId();
    }
    next();
});

router.get("/latest", async (req, res) => {
    const after = isId(String(req.query.after)) ? Number(req.query.after) : res.locals.latest;
    const { rows } = await pool.query(
        `SELECT o.id, min(b.guest_name) AS name, min(r.type) AS type, to_char(min(b.check_in), 'DD-MM-YYYY') AS arrive
         FROM online_bookings o JOIN bookings b ON b.online_booking_id = o.id JOIN rooms r ON r.id = b.room_id
         WHERE o.id > $1 GROUP BY o.id ORDER BY o.id LIMIT 20`, [after]);
    res.json({
        latest: rows.length ? rows[rows.length - 1].id : after,
        bookings: rows.map(({ name, type, arrive }) => ({ name, room: roomTypes[type] || type, arrive })),
        ...await enquiriesAdmin.enquiriesAfter(isId(String(req.query.enquiry)) ? Number(req.query.enquiry) : res.locals.latestEnquiry),
        ...await foodAdmin.ordersAfter(isId(String(req.query.order)) ? Number(req.query.order) : res.locals.latestOrder),
    });
});

router.post("/logout", async (req, res) => {
    await auth.endSession(pool, req, res);
    res.redirect(303, "/admin/login");
});

// Before the other pages: it puts the new enquiry count into their menu
router.use(enquiriesAdmin.router);
router.use(foodAdmin.router);
router.use(restaurantAdmin);
router.use(galleryAdmin);
router.use(attendanceAdmin);
router.use(offersAdmin);
router.use(editBooking);
router.use(maintenanceAdmin);
router.use(require("./charts"));

// The food PIN is readable only here, behind the login, and only while the guest is staying
function withPin({ pin_sealed: sealed, ...booking }) {
    const pin = booking.status === "checked_in" ? pins.open(sealed) : "";
    const message = `Namaste ${booking.guest_name}, your room ${booking.room} food order PIN at ${hotel.name} is ${pin}. Please do not share it.`;
    return { ...booking, pin, pinWhatsapp: pin && `https://wa.me/${whatsappNumber(booking.phone)}?text=${encodeURIComponent(message)}` };
}

const bookingList = async (where, order = "b.check_in, b.id", params = [], limit = 200) => (await pool.query(
    `SELECT b.id, b.guest_name, b.phone, b.adults, b.children, b.note, b.status, r.number AS room, r.type,
            b.price_per_night, b.price_per_night * (b.check_out - b.check_in) AS amount, b.offer_name,
            b.check_out - b.check_in AS nights,
            to_char(b.check_in, 'DD-MM-YYYY') AS check_in, to_char(b.check_out, 'DD-MM-YYYY') AS check_out,
            b.check_in <= ${TODAY} AND b.check_out > ${TODAY} AS can_check_in,
            o.reference, o.email, o.city, o.address, o.arrival_time, o.id_type,
            (SELECT p.pin_sealed FROM guest_pins p WHERE p.booking_id = b.id AND p.revoked_at IS NULL) AS pin_sealed,
            (SELECT coalesce(sum(f.total), 0)::int FROM food_orders f
             WHERE f.booking_id = b.id AND f.status NOT IN ('rejected', 'cancelled')) AS food,
            (SELECT count(*)::int FROM food_orders f
             WHERE f.booking_id = b.id AND f.status NOT IN ('delivered', 'rejected', 'cancelled')) AS food_open
     FROM bookings b JOIN rooms r ON r.id = b.room_id
     LEFT JOIN online_bookings o ON o.id = b.online_booking_id
     WHERE ${where} ORDER BY ${order} LIMIT ${limit}`, params)).rows.map(withPin);

const roomList = async () => (await pool.query(
    `SELECT r.id, r.number, r.type, r.condition,
            EXISTS (SELECT 1 FROM bookings b WHERE b.room_id = r.id AND b.status = 'checked_in') AS occupied
     FROM rooms r ORDER BY length(r.number), r.number`)).rows;

router.get("/", async (req, res) => {
    const counts = (await pool.query(
        `SELECT
           (SELECT count(*) FROM bookings WHERE status = 'booked' AND check_in <= ${TODAY} AND check_out > ${TODAY})::int AS arrivals,
           (SELECT count(*) FROM bookings WHERE status = 'checked_in')::int AS staying,
           (SELECT count(*) FROM bookings WHERE status = 'checked_in' AND check_out <= ${TODAY})::int AS departures,
           (SELECT count(*) FROM rooms r WHERE r.condition = 'ready' AND NOT EXISTS (
               SELECT 1 FROM bookings b WHERE b.room_id = r.id
               AND (b.status = 'checked_in' OR (b.status = 'booked' AND b.check_in <= ${TODAY} AND b.check_out > ${TODAY}))))::int AS free`)).rows[0];
    const enquiryCounts = await enquiriesAdmin.enquiryCounts();
    res.render("admin/dashboard", {
        page: "dashboard",
        counts,
        enquiries: await enquiriesAdmin.enquiryList(["new"], 20),
        enquiryTotal: Object.values(enquiryCounts).reduce((sum, n) => sum + n, 0),
        website: await bookingList("b.status = 'booked' AND o.id IS NOT NULL", "b.created_at DESC, b.id DESC"),
        arrivals: await bookingList(`b.status = 'booked' AND b.check_in <= ${TODAY} AND b.check_out > ${TODAY}`),
        departures: await bookingList(`b.status = 'checked_in' AND b.check_out <= ${TODAY}`, "b.check_out, b.id"),
    });
});

router.get("/rooms", async (req, res) => res.render("admin/rooms", { page: "rooms", rooms: await roomList(), prices: await readPrices() }));

// Before "/rooms/:id", which would otherwise take "prices" for a room
router.post("/rooms/prices", async (req, res) => {
    const entered = Object.keys(roomTypes)
        .filter((type) => Object.hasOwn(req.body || {}, `price_${type}`))
        .map((type) => [type, field(req, `price_${type}`, 8)]);
    const wrong = ([, price]) => price && !(/^\d{1,6}$/.test(price) && Number(price) >= 1 && Number(price) <= MAX_PRICE);
    if (entered.some(wrong)) return res.redirect(303, "/admin/rooms?msg=priceInvalid");
    await transaction(async (db) => {
        for (const [type, price] of entered) {
            if (price) {
                await db.query(
                    `INSERT INTO room_prices (type, price) VALUES ($1, $2)
                     ON CONFLICT (type) DO UPDATE SET price = EXCLUDED.price, updated_at = now()`, [type, price]);
            } else {
                await db.query("DELETE FROM room_prices WHERE type = $1", [type]);
            }
        }
    });
    res.redirect(303, "/admin/rooms?msg=pricesSaved");
});

router.post("/rooms", async (req, res) => {
    const number = field(req, "number", 11);
    const type = field(req, "type", 30);
    if (!/^[A-Za-z0-9-]{1,10}$/.test(number) || !Object.hasOwn(roomTypes, type)) {
        return res.redirect(303, "/admin/rooms?msg=roomInvalid");
    }
    const added = await pool.query("INSERT INTO rooms (number, type) VALUES ($1, $2) ON CONFLICT (number) DO NOTHING", [number, type]);
    res.redirect(303, `/admin/rooms?msg=${added.rowCount ? "roomAdded" : "roomExists"}`);
});

router.post("/rooms/:id", async (req, res) => {
    const type = field(req, "type", 30);
    const condition = field(req, "condition", 10);
    if (!isId(req.params.id) || !Object.hasOwn(roomTypes, type) || !Object.hasOwn(conditions, condition)) {
        return res.redirect(303, "/admin/rooms?msg=roomInvalid");
    }
    await pool.query("UPDATE rooms SET type = $1, condition = $2 WHERE id = $3", [type, condition, req.params.id]);
    res.redirect(303, "/admin/rooms?msg=roomSaved");
});

router.post("/rooms/:id/delete", async (req, res) => {
    if (!isId(req.params.id)) {
        return res.redirect(303, "/admin/rooms");
    }
    try {
        await pool.query("DELETE FROM rooms WHERE id = $1", [req.params.id]);
    } catch (err) {
        // 23001 and 23503: bookings still point to this room
        if (err.code === "23001" || err.code === "23503") {
            return res.redirect(303, "/admin/rooms?msg=roomUsed");
        }
        throw err;
    }
    res.redirect(303, "/admin/rooms?msg=roomDeleted");
});

const newestFirst = (show) => (show === "current" ? "b.check_in, b.id" : "b.check_in DESC, b.id DESC");

// Right after check-in the PIN is shown at the top, ready to be told to the guest
async function checkedInGuest(id) {
    if (typeof id !== "string" || !isId(id)) return null;
    const [found] = await bookingList("b.id = $1 AND b.status = 'checked_in'", "b.id", [id]);
    return found?.pin ? found : null;
}

async function bookingsPage(req, res, { values = {}, error = "", status = 200 } = {}) {
    const filters = search.readFilters(req.query);
    const { where, params } = search.bookingWhere(filters);
    res.status(status).render("admin/bookings", {
        page: "bookings",
        filters,
        showOptions: search.showOptions,
        query: new URLSearchParams(filters).toString(),
        values,
        error,
        newGuest: await checkedInGuest(req.query.guest),
        today: (await pool.query(`SELECT to_char(${TODAY}, 'YYYY-MM-DD') AS today`)).rows[0].today,
        rooms: (await roomList()).filter((room) => room.condition !== "closed"),
        bookings: await bookingList(where, newestFirst(filters.show), params),
    });
}

router.get("/bookings", (req, res) => bookingsPage(req, res));

// The same search as on screen, as a file
router.get("/bookings.csv", async (req, res) => {
    const filters = search.readFilters(req.query);
    const { where, params } = search.bookingWhere(filters);
    const bookings = await bookingList(where, newestFirst(filters.show), params, 10000);
    const day = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    res.attachment(`bookings-${day}.csv`).type("text/csv; charset=utf-8")
        .send(search.toCsv(bookings, { roomTypes, statuses, idTypes }));
});

router.post("/bookings", async (req, res) => {
    const values = {
        guest_name: field(req, "guest_name"),
        phone: field(req, "phone", 20),
        room_id: field(req, "room_id", 10),
        check_in: field(req, "check_in", 10),
        check_out: field(req, "check_out", 10),
        adults: field(req, "adults", 3),
        children: field(req, "children", 3) || "0",
        note: field(req, "note", 500),
    };
    const reject = (error, status = 400) => bookingsPage(req, res, { values, error, status });
    const within = (value, min, max) => /^\d{1,2}$/.test(value) && Number(value) >= min && Number(value) <= max;

    if (!values.guest_name) return reject("Enter the guest's name.");
    if (!/^\+?[\d ()-]{6,20}$/.test(values.phone)) return reject("Enter a phone number using digits.");
    if (!isId(values.room_id)) return reject("Choose a room.");
    if (!isDate(values.check_in) || !isDate(values.check_out)) return reject("Choose both dates.");
    if (values.check_out <= values.check_in) return reject("Check-out must be after check-in.");
    if (!within(values.adults, 1, 20) || !within(values.children, 0, 20)) return reject("Check the number of adults and children.");

    const checked = (await pool.query(
        `SELECT condition, $2::date >= ${TODAY} AS not_past FROM rooms WHERE id = $1`, [values.room_id, values.check_in])).rows[0];
    if (!checked || checked.condition === "closed") return reject("Choose a room that is open.");
    if (!checked.not_past) return reject("Check-in cannot be before today.");

    try {
        await pool.query(
            `INSERT INTO bookings (room_id, guest_name, phone, check_in, check_out, adults, children, note, price_per_night)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8,
                     (SELECT p.price FROM rooms r JOIN room_prices p ON p.type = r.type WHERE r.id = $1))`,
            [values.room_id, values.guest_name, values.phone, values.check_in, values.check_out, values.adults, values.children, values.note]);
    } catch (err) {
        // 23P01: the database found another booking on one of these nights
        if (err.code === "23P01") return reject("This room is already booked for some of these dates.", 409);
        throw err;
    }
    res.redirect(303, "/admin/bookings?msg=booked");
});

router.post("/bookings/:id/check-in", async (req, res) => {
    if (!isId(req.params.id)) return res.redirect(303, "/admin/bookings?msg=changed");
    let message;
    try {
        message = await transaction(async (db) => {
            const booking = (await db.query(
                `SELECT b.status, r.condition, b.check_in <= ${TODAY} AS started, b.check_out > ${TODAY} AS running
                 FROM bookings b JOIN rooms r ON r.id = b.room_id WHERE b.id = $1 FOR UPDATE`, [req.params.id])).rows[0];
            if (!booking || booking.status !== "booked") return "changed";
            if (!booking.started) return "early";
            if (!booking.running) return "expired";
            if (booking.condition !== "ready") return "notReady";
            await db.query("UPDATE bookings SET status = 'checked_in', checked_in_at = now() WHERE id = $1", [req.params.id]);
            if (pins.enabled()) await pins.issuePin(db, req.params.id);
            return "checkedIn";
        });
    } catch (err) {
        if (err.code !== "23505") throw err;
        message = "occupied";
    }
    res.redirect(303, `/admin/bookings?msg=${message}${message === "checkedIn" ? `&guest=${req.params.id}` : ""}`);
});

// For a guest who has no PIN yet, for example one who checked in before food ordering was set up
router.post("/bookings/:id/pin", async (req, res) => {
    if (!isId(req.params.id)) return res.redirect(303, "/admin/bookings?msg=changed");
    if (!pins.enabled()) return res.redirect(303, "/admin/bookings?msg=pinOff");
    const made = await transaction(async (db) => {
        const staying = await db.query("SELECT 1 FROM bookings WHERE id = $1 AND status = 'checked_in' FOR UPDATE", [req.params.id]);
        if (staying.rowCount) await pins.issuePin(db, req.params.id);
        return staying.rowCount > 0;
    });
    res.redirect(303, `/admin/bookings?msg=${made ? `pinMade&guest=${req.params.id}` : "changed"}`);
});

router.post("/bookings/:id/check-out", async (req, res) => {
    if (!isId(req.params.id)) return res.redirect(303, "/admin/bookings?msg=changed");
    const message = await transaction(async (db) => {
        const left = await db.query(
            "UPDATE bookings SET status = 'checked_out', checked_out_at = now() WHERE id = $1 AND status = 'checked_in' RETURNING room_id",
            [req.params.id]);
        if (!left.rowCount) return "changed";
        const now = await afterGuestLeaves(db, left.rows[0].room_id);
        await pins.revokePins(db, req.params.id);
        return now === "closed" ? "checkedOutClosed" : "checkedOut";
    });
    res.redirect(303, `/admin/bookings?msg=${message}`);
});

router.post("/bookings/:id/cancel", async (req, res) => {
    const done = isId(req.params.id) && (await pool.query(
        "UPDATE bookings SET status = 'cancelled' WHERE id = $1 AND status = 'booked'", [req.params.id])).rowCount;
    res.redirect(303, `/admin/bookings?msg=${done ? "cancelled" : "changed"}`);
});

router.use((req, res) => res.status(404).render("admin/message", { heading: "Page not found", text: "This admin page does not exist." }));

router.use((err, req, res, next) => {
    logError("Admin page error:", err);
    if (res.headersSent) return next(err);
    if (err.type === "entity.too.large") return res.status(413).json({ error: "This photo is too large." });
    res.status(500).render("admin/message", { heading: "Something went wrong", text: "Nothing was changed. Please try again." });
});

module.exports = router;
