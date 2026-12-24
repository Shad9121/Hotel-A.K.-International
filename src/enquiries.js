// Keeps a copy of Contact page enquiries for the admin panel
const { pool, logError } = require("../db/pool");
const { isSameOrigin } = require("./admin/auth");
const { isDate } = require("./admin/search");

// Copies kept per visitor address: 10 an hour, so one person cannot fill the list
const recent = new Map();
const HOUR = 60 * 60 * 1000;

async function store(type, answer, details) {
    const wanted = [answer("checkIn"), answer("functionDate"), answer("meetingDate")].find(isDate) || null;
    await pool.query(
        "INSERT INTO enquiries (type, name, phone, email, wanted_on, details, message) VALUES ($1, $2, $3, $4, $5, $6, $7)",
        [type, answer("name", 100), answer("phone", 30), answer("email", 100), wanted, JSON.stringify(details), answer("message", 1000)]);
}

// Never stops the guest from reaching WhatsApp: a failure is only logged, and a slow database is not waited for
async function saveEnquiry(req, type, answer, details) {
    if (!pool || !isSameOrigin(req) || !answer("name", 100) || answer("phone", 30).replace(/\D/g, "").length < 6) return;
    const times = (recent.get(req.ip) || []).filter((time) => time > Date.now() - HOUR);
    if (times.length >= 10) return;
    recent.set(req.ip, [...times, Date.now()]);
    const saving = store(type, answer, details).catch((err) => logError("Could not keep the enquiry:", err));
    await Promise.race([saving, new Promise((done) => setTimeout(done, 3000).unref())]);
}

module.exports = { saveEnquiry };
