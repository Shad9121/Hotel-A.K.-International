// Offers page of the admin panel. Mounted behind the login
const express = require("express");
const hotel = require("../../data/hotel");
const { pool } = require("../../db/pool");
const { readPrices } = require("../prices");
const { TODAY, COLUMNS, offerCut } = require("../offers");
const { isDate } = require("./search");

const router = express.Router();
const roomIds = hotel.rooms.options.map((room) => room.id);

const text = (body, name, limit) => (typeof body?.[name] === "string" ? body[name].trim().slice(0, limit) : "");
const today = async () => (await pool.query(`SELECT to_char(${TODAY}, 'YYYY-MM-DD') AS today`)).rows[0].today;

async function offersPage(res, { values, error = "", status = 200 } = {}) {
    const day = await today();
    const offers = (await pool.query(`SELECT ${COLUMNS} FROM offers ORDER BY start_date DESC, id DESC LIMIT 100`)).rows;
    res.status(status).render("admin/offers", {
        page: "offers",
        today: day,
        prices: await readPrices(),
        values: values || { name: "", kind: "percent", amount: "", start: day, end: "", line: "", rooms: roomIds },
        error,
        offerCut,
        offers,
    });
}

// Says which offer is in the way
async function clashMessage(start, end) {
    const other = (await pool.query(
        "SELECT name FROM offers WHERE active AND daterange(start_date, end_date, '[]') && daterange($1::date, $2::date, '[]') LIMIT 1",
        [start, end])).rows[0];
    return `"${other ? other.name : "Another offer"}" already runs on these dates. Turn it off first, or choose other dates.`;
}

async function problem(offer) {
    if (!offer.name) return "Enter a name for the offer.";
    if (!["percent", "rupees"].includes(offer.kind)) return "Choose percent or rupees.";
    if (!/^\d{1,6}$/.test(offer.amount) || Number(offer.amount) < 1) return "Enter the discount as a whole number.";
    if (!isDate(offer.start) || !isDate(offer.end)) return "Choose both booking days.";
    if (offer.end < offer.start) return "The last booking day is before the first one. Check the dates.";
    if (offer.end < await today()) return "The last booking day is already over.";
    if (!offer.rooms.length || !offer.rooms.every((id) => roomIds.includes(id))) return "Tick at least one room.";
    const prices = await readPrices();
    const priced = offer.rooms.filter((id) => prices[id]).map((id) => prices[id]);
    if (!priced.length) return "Set a price for these rooms on the Rooms page first.";
    if (offer.kind === "percent") return Number(offer.amount) > 90 ? "A percent discount can be at most 90." : "";
    const cheapest = Math.min(...priced);
    return Number(offer.amount) >= cheapest
        ? `The rupee discount must be less than the cheapest ticked room, so at most ₹${(cheapest - 1).toLocaleString("en-IN")}.` : "";
}

router.get("/offers", (req, res) => offersPage(res));

router.post("/offers", async (req, res) => {
    const values = {
        name: text(req.body, "name", 40),
        kind: text(req.body, "kind", 10),
        amount: text(req.body, "amount", 8),
        start: text(req.body, "start", 10),
        end: text(req.body, "end", 10),
        line: text(req.body, "line", 90),
        // One ticked box arrives as text, several as a list
        rooms: [...new Set([].concat(req.body?.rooms || []))],
    };
    const error = await problem(values);
    if (error) return offersPage(res, { values, error, status: 400 });
    try {
        await pool.query(
            "INSERT INTO offers (name, kind, amount, start_date, end_date, line, rooms) VALUES ($1, $2, $3, $4, $5, $6, $7)",
            [values.name, values.kind, values.amount, values.start, values.end, values.line, values.rooms]);
    } catch (err) {
        // 23P01: another offer is on for some of these days
        if (err.code !== "23P01") throw err;
        return offersPage(res, { values, error: await clashMessage(values.start, values.end), status: 409 });
    }
    res.redirect(303, "/admin/offers?msg=offerSaved");
});

router.post("/offers/:id/:way", async (req, res, next) => {
    const { id, way } = req.params;
    if (!/^\d{1,9}$/.test(id) || !["on", "off"].includes(way)) return next();
    try {
        await pool.query("UPDATE offers SET active = $1 WHERE id = $2", [way === "on", id]);
    } catch (err) {
        if (err.code !== "23P01") throw err;
        return res.redirect(303, "/admin/offers?msg=offerClash");
    }
    res.redirect(303, `/admin/offers?msg=${way === "on" ? "offerOn" : "offerOff"}`);
});

module.exports = router;
