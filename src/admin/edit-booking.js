// Changing a booking that is booked or checked in: dates, room and guest details. Mounted behind the login
const express = require("express");
const hotel = require("../../data/hotel");
const { pool, transaction } = require("../../db/pool");
const { readPrices } = require("../prices");
const { TODAY } = require("../offers");
const { isDate } = require("./search");
const { afterGuestLeaves } = require("./maintenance-data");

const router = express.Router();
const roomIds = hotel.rooms.options.map((room) => room.id);
const ACTIVE = ["booked", "checked_in"];

const text = (body, name, limit) => (typeof body?.[name] === "string" ? body[name].trim().slice(0, limit) : "");
const isId = (value) => /^\d{1,9}$/.test(value);
const within = (value, min, max) => /^\d{1,2}$/.test(value) && Number(value) >= min && Number(value) <= max;
const gone = (res) => res.redirect(303, "/admin/bookings?msg=changed");

const readBooking = async (db, id, lock = "") => (await db.query(
    `SELECT b.id, b.room_id, b.guest_name, b.phone, b.adults, b.children, b.note, b.status, b.price_per_night, b.offer_name,
            r.type, r.number AS room, to_char(b.check_in, 'YYYY-MM-DD') AS check_in, to_char(b.check_out, 'YYYY-MM-DD') AS check_out,
            to_char(${TODAY}, 'YYYY-MM-DD') AS today
     FROM bookings b JOIN rooms r ON r.id = b.room_id WHERE b.id = $1 ${lock}`, [id])).rows[0];

async function editPage(res, booking, { values = booking, error = "", status = 200 } = {}) {
    const rooms = (await pool.query(
        `SELECT r.id, r.number, r.type, r.condition,
                EXISTS (SELECT 1 FROM bookings b WHERE b.room_id = r.id AND b.status = 'checked_in' AND b.id <> $1) AS occupied
         FROM rooms r ORDER BY length(r.number), r.number`, [booking.id])).rows;
    // The nights other bookings hold, so the page can mark those rooms while the dates are changed
    const others = (await pool.query(
        `SELECT room_id AS room, to_char(check_in, 'YYYY-MM-DD') AS "from", to_char(check_out, 'YYYY-MM-DD') AS "to"
         FROM bookings WHERE status IN ('booked', 'checked_in') AND id <> $1 AND check_out > least($2::date, ${TODAY})`,
        [booking.id, booking.check_in])).rows;
    res.status(status).render("admin/booking-edit", {
        page: "bookings",
        booking,
        values,
        error,
        rooms,
        others,
        prices: await readPrices(),
        // Room types in the website's order, then any type a room has that the website no longer lists
        types: [...new Set([...roomIds, ...rooms.map((room) => room.type)])],
    });
}

router.get("/bookings/:id/edit", async (req, res) => {
    const booking = isId(req.params.id) && await readBooking(pool, req.params.id);
    if (!booking || !ACTIVE.includes(booking.status)) return gone(res);
    await editPage(res, booking);
});

// Returns why the change cannot be saved, or "" when it can. "now" is the booking as stored
function problem(now, next, room) {
    if (!next.guest_name) return "Enter the guest's name.";
    if (!/^\+?[\d ()-]{6,20}$/.test(next.phone)) return "Enter a phone number using digits.";
    if (!isDate(next.check_in) || !isDate(next.check_out)) return "Choose both dates.";
    if (next.check_out <= next.check_in) return "Check-out must be after check-in.";
    // Dates already in the past may stay as they are, but cannot be moved there
    if (next.check_in !== now.check_in && next.check_in < now.today) return "Check-in cannot be before today.";
    if (next.check_out !== now.check_out && next.check_out < now.today) return "Check-out cannot be before today.";
    if (!within(next.adults, 1, 20) || !within(next.children, 0, 20)) return "Check the number of adults and children.";
    if (!room) return "Choose a room.";
    if (room.id !== now.room_id) {
        if (room.condition === "closed") return "Choose a room that is open.";
        if (now.status === "checked_in" && room.condition !== "ready") return "This room is not Ready. Change it on the Rooms page first.";
    }
    return "";
}

router.post("/bookings/:id/edit", async (req, res) => {
    if (!isId(req.params.id)) return gone(res);
    const sent = {
        guest_name: text(req.body, "guest_name", 100),
        phone: text(req.body, "phone", 20),
        room_id: text(req.body, "room_id", 10),
        check_in: text(req.body, "check_in", 10),
        check_out: text(req.body, "check_out", 10),
        adults: text(req.body, "adults", 3),
        children: text(req.body, "children", 3) || "0",
        note: text(req.body, "note", 500),
    };
    let result;
    try {
        result = await transaction(async (db) => {
            // Locked, so a check-in or check-out cannot happen halfway through the change
            const now = await readBooking(db, req.params.id, "FOR UPDATE OF b");
            if (!now || !ACTIVE.includes(now.status)) return { gone: true };
            const staying = now.status === "checked_in";
            // A staying guest's arrival is a fact. A form made before they checked in may still try to change it
            if (staying && sent.check_in && sent.check_in !== now.check_in) return { gone: true };
            const next = { ...sent, check_in: staying ? now.check_in : sent.check_in };

            const room = isId(next.room_id)
                ? (await db.query("SELECT id, type, condition FROM rooms WHERE id = $1 FOR UPDATE", [next.room_id])).rows[0] : null;
            const error = problem(now, next, room);
            if (error) return { error, now, next, status: 400 };

            // The same type of room keeps the agreed rate and offer. Another type is sold at its own usual price
            const sameType = room.type === now.type;
            const price = sameType ? now.price_per_night
                : (await db.query("SELECT price FROM room_prices WHERE type = $1", [room.type])).rows[0]?.price ?? null;
            await db.query(
                `UPDATE bookings SET room_id = $2, guest_name = $3, phone = $4, check_in = $5, check_out = $6,
                        adults = $7, children = $8, note = $9, price_per_night = $10, offer_name = $11
                 WHERE id = $1`,
                [now.id, room.id, next.guest_name, next.phone, next.check_in, next.check_out, next.adults, next.children, next.note,
                    price, sameType ? now.offer_name : null]);

            const moved = staying && room.id !== now.room_id;
            const left = moved ? await afterGuestLeaves(db, now.room_id) : "";
            return { message: moved && left !== "closed" ? "moved" : "edited" };
        });
    } catch (err) {
        // 23P01: another booking holds one of these nights. 23505: another guest is still checked in to the room
        if (err.code !== "23P01" && err.code !== "23505") throw err;
        const booking = await readBooking(pool, req.params.id);
        if (!booking) return gone(res);
        const error = err.code === "23P01" ? "This room is already booked for some of these dates."
            : "Another guest is still checked in to this room.";
        return editPage(res, booking, { values: { ...booking, ...sent }, error, status: 409 });
    }
    if (result.gone) return gone(res);
    if (result.error) {
        return editPage(res, result.now, { values: { ...result.now, ...result.next }, error: result.error, status: result.status });
    }
    res.redirect(303, `/admin/bookings?msg=${result.message}`);
});

module.exports = router;
