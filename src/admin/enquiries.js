// Enquiries in the admin panel: new ones on the Dashboard, all of them on their own page. Mounted behind the login
const express = require("express");
const hotel = require("../../data/hotel");
const { pool } = require("../../db/pool");

const router = express.Router();

const enquiryTypes = { room: "Room stay", party: "Wedding or party", meeting: "Meeting or conference", other: "Something else" };
const enquiryStatuses = { new: "New", contacted: "Contacted", booked: "Booked", closed: "Closed" };
const shows = {
    waiting: { label: "Waiting", statuses: ["new", "contacted"] },
    new: { label: "New", statuses: ["new"] },
    contacted: { label: "Contacted", statuses: ["contacted"] },
    booked: { label: "Booked", statuses: ["booked"] },
    closed: { label: "Closed", statuses: ["closed"] },
    all: { label: "All", statuses: Object.keys(enquiryStatuses) },
};
const pickShow = (value) => (typeof value === "string" && Object.hasOwn(shows, value) ? value : "waiting");

const LOCAL = "(created_at AT TIME ZONE 'Asia/Kolkata')";
const TODAY = "(now() AT TIME ZONE 'Asia/Kolkata')::date";
const DATE_QUESTIONS = ["Check-in", "Check-out", "Date"];

// Indian mobile numbers are often typed without the country code, which WhatsApp needs
function whatsappNumber(phone) {
    let digits = phone.replace(/\D/g, "");
    if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
    return digits.length === 10 ? `91${digits}` : digits;
}
function whatsappLink(phone, name) {
    return `https://wa.me/${whatsappNumber(phone)}?text=${encodeURIComponent(`Namaste ${name}, this is ${hotel.name} about your enquiry.`)}`;
}

async function enquiryList(statuses, limit = 200) {
    const { rows } = await pool.query(
        `SELECT id, type, name, phone, email, details, message, status,
                CASE ${LOCAL}::date WHEN ${TODAY} THEN 'Today' WHEN ${TODAY} - 1 THEN 'Yesterday' ELSE to_char(${LOCAL}, 'DD-MM-YYYY') END
                    || to_char(${LOCAL}, ' HH24:MI') AS received
         FROM enquiries WHERE status = ANY($1) ORDER BY id DESC LIMIT $2`, [statuses, limit]);
    return rows.map((row) => ({
        ...row,
        wanted: row.details.filter(([question]) => DATE_QUESTIONS.includes(question)).map(([, value]) => value).join(" to "),
        summary: row.details.filter(([question]) => !DATE_QUESTIONS.includes(question)).map((pair) => pair.join(": ")).join(" · "),
        whatsapp: whatsappLink(row.phone, row.name),
        tel: row.phone.replace(/[^\d+]/g, ""),
    }));
}

// { new: 3, contacted: 2, ... }
async function enquiryCounts() {
    const { rows } = await pool.query("SELECT status, count(*)::int AS n FROM enquiries GROUP BY status");
    return Object.fromEntries(rows.map((row) => [row.status, row.n]));
}

// The newest one and those after the one an open panel already knows
const latestEnquiryId = async () => (await pool.query("SELECT coalesce(max(id), 0)::int AS id FROM enquiries")).rows[0].id;
async function enquiriesAfter(id) {
    const { rows } = await pool.query("SELECT id, name, type FROM enquiries WHERE id > $1 ORDER BY id LIMIT 20", [id]);
    return {
        latestEnquiry: rows.length ? rows[rows.length - 1].id : id,
        enquiries: rows.map(({ name, type }) => ({ name, type: enquiryTypes[type] })),
    };
}

// The number in the menu, on every admin page
router.use(async (req, res, next) => {
    Object.assign(res.locals, { enquiryTypes, enquiryStatuses });
    if (req.method === "GET") res.locals.newEnquiries = (await enquiryCounts()).new || 0;
    next();
});

router.get("/enquiries", async (req, res) => {
    const show = pickShow(req.query.show);
    const counts = await enquiryCounts();
    res.render("admin/enquiries", {
        page: "enquiries",
        show,
        tabs: Object.entries(shows).map(([id, { label, statuses }]) => ({ id, label, n: statuses.reduce((sum, status) => sum + (counts[status] || 0), 0) })),
        list: await enquiryList(shows[show].statuses),
    });
});

router.post("/enquiries/:id/status", async (req, res) => {
    const status = req.body?.status;
    if (/^\d{1,9}$/.test(req.params.id) && Object.hasOwn(enquiryStatuses, status)) {
        await pool.query("UPDATE enquiries SET status = $1 WHERE id = $2", [status, req.params.id]);
    }
    res.redirect(303, req.body?.back === "dashboard" ? "/admin" : `/admin/enquiries?show=${pickShow(req.body?.back)}`);
});

module.exports = { router, whatsappNumber, enquiryList, enquiryCounts, latestEnquiryId, enquiriesAfter };
