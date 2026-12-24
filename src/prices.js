// Room prices, set in the admin panel and shown on the website
const { pool, logError } = require("../db/pool");

const MAX_PRICE = 100000;

// { room type: price per night }
async function readPrices() {
    const { rows } = await pool.query("SELECT type, price FROM room_prices");
    return Object.fromEntries(rows.map((row) => [row.type, row.price]));
}

// For the public pages: without a working database they still open, and say "To be confirmed"
async function publicPrices() {
    if (!pool) return {};
    try {
        return await readPrices();
    } catch (err) {
        logError("Could not read room prices:", err);
        return {};
    }
}

// How an amount is written everywhere. Empty when there is no price
const priceText = (amount) => (amount ? `₹${amount.toLocaleString("en-IN")} + taxes` : "");

module.exports = { MAX_PRICE, readPrices, publicPrices, priceText };
