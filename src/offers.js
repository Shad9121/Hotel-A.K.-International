// Offers set in the admin panel. A running offer lowers the price of bookings made on the website
const { pool, logError } = require("../db/pool");
const { fill } = require("../data/viewHelpers");
const { priceText } = require("./prices");

// Today's date at the hotel, whatever time zone the server is in
const TODAY = "(now() AT TIME ZONE 'Asia/Kolkata')::date";
const COLUMNS = `id, name, kind, amount, line, rooms, active,
    to_char(start_date, 'YYYY-MM-DD') AS start, to_char(end_date, 'YYYY-MM-DD') AS "end"`;

async function runningOffer(db = pool) {
    const { rows } = await db.query(`SELECT ${COLUMNS} FROM offers WHERE active AND ${TODAY} BETWEEN start_date AND end_date`);
    return rows[0] || null;
}

// For the public pages: if offers cannot be read, the pages still open with the usual prices
async function publicOffer() {
    if (!pool) return null;
    try {
        return await runningOffer();
    } catch (err) {
        logError("Could not read offers:", err);
        return null;
    }
}

// The price of one night after the offer. A discount that would leave nothing to pay is left out
function offerPrice(price, type, offer) {
    if (!price || !offer || !offer.rooms.includes(type)) return price;
    const lower = offer.kind === "percent" ? Math.round(price * (100 - offer.amount) / 100) : price - offer.amount;
    return lower >= 1 ? lower : price;
}

const offerCut = ({ kind, amount }) => (kind === "percent" ? `${amount}% off` : `₹${amount.toLocaleString("en-IN")} off`);

// "31 December 2026"
const longDate = (date) => new Date(`${date}T00:00:00Z`)
    .toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

// An amount as HTML, with the usual amount struck through when the offer made it lower
function priceHtml(now, usual) {
    if (!now) return fill("", "To be confirmed");
    if (!(now < usual)) return priceText(now);
    return `<span class="visually-hidden">Usual price </span><s class="old">₹${usual.toLocaleString("en-IN")}</s> <span class="visually-hidden">Offer price </span>${priceText(now)}`;
}

module.exports = { TODAY, COLUMNS, runningOffer, publicOffer, offerPrice, offerCut, longDate, priceHtml };
