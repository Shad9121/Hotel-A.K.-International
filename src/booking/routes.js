// The booking pages on the website: dates, room, details, review, confirmation
const crypto = require("node:crypto");
const express = require("express");
const hotel = require("../../data/hotel");
const { pool, logError } = require("../../db/pool");
const { sameOrigin } = require("../admin/auth");
const booking = require("./service");
const { publicPrices, priceText } = require("../prices");
const { publicOffer, offerPrice, offerCut, longDate, priceHtml } = require("../offers");

const router = express.Router();
const findRoom = (id) => hotel.rooms.options.find((room) => room.id === id);
const showDate = (value) => value.split("-").reverse().join("-");
const stayFields = ({ arrive, leave, adults, children, rooms }) => ({ arrive, leave, adults, children, rooms });
const stayQuery = (stay) => new URLSearchParams(stayFields(stay)).toString();

// New bookings per visitor address: 5 an hour. Bookings are not paid for yet, so this limits fake ones
const recent = new Map();
const HOUR = 60 * 60 * 1000;
const bookedRecently = (ip) => (recent.get(ip) || []).filter((time) => time > Date.now() - HOUR);

const show = (res, view, locals, status = 200) => res.status(status).render(`book/${view}`, {
    title: "Book your stay", page: "book", error: "", stay: null, room: null, showDate, stayQuery, offerCut, longDate, priceHtml, ...locals,
});

router.use((req, res, next) => {
    if (pool) return next();
    // No database on this server: fall back to the enquiry form, keeping the chosen dates
    const kept = Object.fromEntries(["arrive", "leave", "guests"]
        .filter((name) => typeof req.query[name] === "string").map((name) => [name, req.query[name]]));
    res.redirect(303, `/contact?${new URLSearchParams(kept)}`);
});
router.use(express.urlencoded({ extended: false, limit: "10kb" }));
router.use(sameOrigin);
// "usual" is the price set for the room, "prices" is what a guest pays today.
// The offer is only announced when it really lowers at least one price
async function loadPrices(res) {
    const usual = await publicPrices();
    const offer = await publicOffer();
    const prices = Object.fromEntries(Object.entries(usual).map(([type, price]) => [type, offerPrice(price, type, offer)]));
    const lowers = Object.keys(usual).some((type) => prices[type] < usual[type]);
    Object.assign(res.locals, { usual, prices, offer: lowers ? offer : null });
}
router.use(async (req, res, next) => {
    await loadPrices(res);
    next();
});

const datesPage = (res, stay, error, status) => show(res, "dates", { step: 1, values: stay, error, limits: booking.LIMITS }, status);

async function roomsPage(res, stay, error = "", status = 200) {
    show(res, "rooms", { step: 2, stay, error, free: await booking.freeRooms(stay) }, status);
}

const detailsPage = (res, stay, room, guest, error = "", status = 200) =>
    show(res, "details", { step: 3, stay, room, values: guest, error, hidden: { ...stayFields(stay), type: room.id }, idTypes: booking.idTypes }, status);

router.get("/", (req, res) => {
    // Dates from the booking bar go straight to the rooms
    const { stay, error } = booking.readStay(req.query);
    if (!error) return res.redirect(303, `/book/rooms?${stayQuery(stay)}`);
    datesPage(res, stay, req.query.arrive || req.query.leave ? error : "", 200);
});

router.get("/rooms", async (req, res) => {
    const { stay, error } = booking.readStay(req.query);
    if (error) return datesPage(res, stay, error, 400);
    await roomsPage(res, stay);
});

router.get("/details", (req, res) => {
    const { stay, error } = booking.readStay(req.query);
    const room = findRoom(req.query.type);
    if (error || !room) return datesPage(res, stay, error || "Choose your room again.", 400);
    detailsPage(res, stay, room, {});
});

// "Change details" on the review page
router.post("/details", (req, res) => {
    const { stay, error } = booking.readStay(req.body);
    const room = findRoom(req.body?.type);
    if (error || !room) return datesPage(res, stay, error || "Choose your room again.", 400);
    detailsPage(res, stay, room, booking.readGuest(req.body).guest);
});

// The price goes along with the form, so a guest never confirms a price they did not see
function reviewPage(res, stay, room, guest, error = "", status = 200) {
    res.set("Cache-Control", "no-store");
    const hidden = { ...stayFields(stay), type: room.id, price: String(res.locals.prices[room.id] || ""), ...guest };
    show(res, "review", {
        step: 4, stay, room, guest, idTypes: booking.idTypes, error,
        hidden, requestKey: crypto.randomBytes(16).toString("hex"),
    }, status);
}

router.post("/review", async (req, res) => {
    const { stay, error } = booking.readStay(req.body);
    const room = findRoom(req.body?.type);
    if (error || !room) return datesPage(res, stay, error || "Choose your room again.", 400);
    const checked = booking.readGuest(req.body);
    if (checked.error) return detailsPage(res, stay, room, checked.guest, checked.error, 400);
    if (((await booking.freeRooms(stay))[room.id] || 0) < stay.rooms) {
        return roomsPage(res, stay, `The ${room.name} is no longer free for these dates. Please choose again.`, 409);
    }
    reviewPage(res, stay, room, checked.guest);
});

router.post("/confirm", async (req, res) => {
    // Everything is checked again: hidden fields can be changed by anyone
    const { stay, error } = booking.readStay(req.body);
    const room = findRoom(req.body?.type);
    const checked = booking.readGuest(req.body);
    const requestKey = req.body?.requestKey;
    if (error || !room) return datesPage(res, stay, error || "Choose your room again.", 400);
    if (checked.error || !/^[a-f0-9]{32}$/.test(requestKey)) {
        return detailsPage(res, stay, room, checked.guest, checked.error || "Please check your details again.", 400);
    }
    if (bookedRecently(req.ip).length >= 5) {
        return roomsPage(res, stay, `Too many bookings from here in the last hour. Please call the hotel on ${hotel.phone}.`, 429);
    }
    const seenPrice = typeof req.body.price === "string" ? req.body.price : "";
    const made = await booking.createBooking(stay, room.id, checked.guest, requestKey, seenPrice);
    if (made?.priceChanged) {
        await loadPrices(res);
        return reviewPage(res, stay, room, checked.guest, "The price of this room has just changed. Please check it and confirm again.", 409);
    }
    if (!made) return roomsPage(res, stay, `The ${room.name} is no longer free for these dates. Please choose again.`, 409);
    if (made.isNew) recent.set(req.ip, [...bookedRecently(req.ip), Date.now()]);
    res.redirect(303, `/book/confirmed/${made.reference}`);
});

router.get("/confirmed/:reference", async (req, res, next) => {
    const found = /^AKI-[A-Z2-9]{8}$/.test(req.params.reference) && await booking.findBooking(req.params.reference);
    if (!found) return next();
    res.set({ "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" });
    const room = findRoom(found.type);
    const roomName = room ? room.name : found.type;
    const message = [`*Booking ${found.reference} – ${hotel.name}*`, `Name: ${found.name}`, `Room: ${roomName} x ${found.rooms}`,
        `Arrive: ${found.arrive}`, `Leave: ${found.leave}`, ...(found.offer ? [`Offer: ${found.offer}`] : []), ...(found.amount ? [`Amount: ${priceText(found.amount)}`] : [])].join("\n");
    show(res, "confirmed", {
        step: 5, found, roomName,
        whatsapp: `https://wa.me/${hotel.phone.replace(/\D/g, "")}?text=${encodeURIComponent(message)}`,
    });
});

router.use((err, req, res, next) => {
    logError("Booking page error:", err);
    if (res.headersSent) return next(err);
    res.status(500).render("book/error", { title: "Booking", page: "book" });
});

module.exports = router;
