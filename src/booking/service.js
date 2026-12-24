// Rules and database work for bookings made on the website
const crypto = require("node:crypto");
const { pool, transaction } = require("../../db/pool");
const { runningOffer, offerPrice } = require("../offers");

const LIMITS = { nights: 30, daysAhead: 365, rooms: 5, adults: 10, children: 10 };
const idTypes = { aadhaar: "Aadhaar card", passport: "Passport", driving_licence: "Driving licence", voter_id: "Voter ID" };
const DAY = 86400000;

// Today's date at the hotel, whatever time zone the server is in
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

const text = (source, name, limit) =>
    typeof source?.[name] === "string" ? source[name].trim().slice(0, limit) : "";
const isDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value)
    && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().startsWith(value);

// Dates and numbers, from the address bar or a form. "guests" is what the home page booking bar sends
function readStay(source) {
    const number = (value, fallback) => (value === "" ? fallback : /^\d{1,2}$/.test(value) ? Number(value) : NaN);
    const stay = {
        arrive: text(source, "arrive", 10),
        leave: text(source, "leave", 10),
        adults: number(text(source, "adults", 3) || text(source, "guests", 3), 2),
        children: number(text(source, "children", 3), 0),
        rooms: number(text(source, "rooms", 3), 1),
    };
    const fail = (error) => ({ stay, error });
    if (!isDate(stay.arrive) || !isDate(stay.leave)) return fail("Choose both dates.");
    if (stay.arrive < today()) return fail("Arrival cannot be before today.");
    if (stay.leave <= stay.arrive) return fail("Leave must be after arrive.");
    stay.nights = (Date.parse(stay.leave) - Date.parse(stay.arrive)) / DAY;
    if (stay.nights > LIMITS.nights) return fail(`For more than ${LIMITS.nights} nights, please contact the hotel.`);
    if ((Date.parse(stay.arrive) - Date.parse(today())) / DAY > LIMITS.daysAhead) return fail("Online booking opens one year ahead.");
    if (!(stay.adults >= 1 && stay.adults <= LIMITS.adults)) return fail(`Adults must be from 1 to ${LIMITS.adults}.`);
    if (!(stay.children >= 0 && stay.children <= LIMITS.children)) return fail(`Children must be from 0 to ${LIMITS.children}.`);
    if (!(stay.rooms >= 1 && stay.rooms <= LIMITS.rooms)) return fail(`You can book from 1 to ${LIMITS.rooms} rooms.`);
    if (stay.adults < stay.rooms) return fail("Each room needs at least one adult.");
    return { stay, error: "" };
}

function readGuest(source) {
    const guest = {
        name: text(source, "name", 100),
        phone: text(source, "phone", 20),
        email: text(source, "email", 100),
        city: text(source, "city", 80),
        address: text(source, "address", 200),
        arrivalTime: text(source, "arrivalTime", 5),
        idType: text(source, "idType", 20),
        note: text(source, "note", 500),
    };
    const fail = (error) => ({ guest, error });
    const digits = guest.phone.replace(/\D/g, "").length;
    if (!guest.name) return fail("Enter your name.");
    if (!/^\+?[\d ()-]+$/.test(guest.phone) || digits < 10 || digits > 15) return fail("Enter your mobile number with at least 10 digits.");
    if (guest.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(guest.email)) return fail("Check your email address, or leave it empty.");
    if (!guest.city) return fail("Enter the city you are coming from.");
    if (!Object.hasOwn(idTypes, guest.idType)) return fail("Choose the ID you will show at check-in.");
    if (guest.arrivalTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(guest.arrivalTime)) return fail("Check the arrival time, or leave it empty.");
    return { guest, error: "" };
}

// A room can be sold if it is open, has no booking on these nights,
// and is not still occupied by a guest who should already have left.  $1 arrive, $2 leave, $3 today
const FREE = `r.condition <> 'closed'
    AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.room_id = r.id AND b.status IN ('booked', 'checked_in')
                    AND daterange(b.check_in, b.check_out) && daterange($1::date, $2::date))
    AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.room_id = r.id AND b.status = 'checked_in'
                    AND b.check_out < $3::date AND $1::date <= $3::date)`;

async function freeRooms(stay) {
    const { rows } = await pool.query(
        `SELECT r.type, count(*)::int AS free FROM rooms r WHERE ${FREE} GROUP BY r.type`, [stay.arrive, stay.leave, today()]);
    return Object.fromEntries(rows.map((row) => [row.type, row.free]));
}

const share = (total, parts, index) => Math.floor(total / parts) + (index < total % parts ? 1 : 0);
const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const newReference = () => `AKI-${Array.from({ length: 8 }, () => LETTERS[crypto.randomInt(LETTERS.length)]).join("")}`;

// Returns { reference, isNew }, { priceChanged } or null when there are no longer enough rooms
async function createBooking(stay, type, guest, requestKey, seenPrice) {
    try {
        return await transaction(async (db) => {
            // One website booking at a time, so two guests cannot both get the last room
            await db.query("SELECT pg_advisory_xact_lock(7352)");
            const same = (await db.query("SELECT reference FROM online_bookings WHERE request_key = $1", [requestKey])).rows[0];
            if (same) return { reference: same.reference, isNew: false };

            const rooms = (await db.query(
                `SELECT r.id FROM rooms r WHERE r.type = $4 AND ${FREE} ORDER BY length(r.number), r.number LIMIT $5 FOR UPDATE`,
                [stay.arrive, stay.leave, today(), type, stay.rooms])).rows;
            if (rooms.length < stay.rooms) return null;

            const usual = (await db.query("SELECT price FROM room_prices WHERE type = $1", [type])).rows[0]?.price ?? null;
            const offer = await runningOffer(db);
            const price = offerPrice(usual, type, offer);
            if (String(price ?? "") !== seenPrice) return { priceChanged: true };

            const reference = newReference();
            const online = (await db.query(
                `INSERT INTO online_bookings (reference, request_key, email, city, address, arrival_time, id_type)
                 VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
                [reference, requestKey, guest.email, guest.city, guest.address, guest.arrivalTime, guest.idType])).rows[0];
            for (const [index, room] of rooms.entries()) {
                await db.query(
                    `INSERT INTO bookings (room_id, guest_name, phone, check_in, check_out, adults, children, note, online_booking_id, price_per_night, offer_name)
                     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
                    [room.id, guest.name, guest.phone, stay.arrive, stay.leave,
                        share(stay.adults, stay.rooms, index), share(stay.children, stay.rooms, index), guest.note, online.id, price, price < usual ? offer.name : null]);
            }
            return { reference, isNew: true };
        });
    } catch (err) {
        // 23P01: the front desk booked one of these rooms at the same moment
        if (err.code === "23P01") return null;
        throw err;
    }
}

async function findBooking(reference) {
    return (await pool.query(
        `SELECT o.reference, min(b.guest_name) AS name, min(r.type) AS type, count(*)::int AS rooms,
                sum(b.adults)::int AS adults, sum(b.children)::int AS children, min(b.offer_name) AS offer,
                to_char(min(b.check_in), 'DD-MM-YYYY') AS arrive, to_char(max(b.check_out), 'DD-MM-YYYY') AS leave,
                bool_and(b.status = 'cancelled') AS cancelled,
                CASE WHEN count(b.price_per_night) = count(*) THEN sum(b.price_per_night * (b.check_out - b.check_in))::int END AS amount
         FROM online_bookings o JOIN bookings b ON b.online_booking_id = o.id JOIN rooms r ON r.id = b.room_id
         WHERE o.reference = $1 GROUP BY o.reference`, [reference])).rows[0];
}

module.exports = { LIMITS, idTypes, today, readStay, readGuest, freeRooms, createBooking, findBooking };
