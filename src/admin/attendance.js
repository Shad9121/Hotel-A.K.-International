// Staff list, daily attendance and the monthly report. Mounted behind the admin login
const express = require("express");
const { pool } = require("../../db/pool");
const { isDate, cell } = require("./search");

const router = express.Router();
const marks = { present: "Present", half_day: "Half day", leave: "Leave", absent: "Absent" };
const jobs = ["Reception", "Housekeeping", "Kitchen", "Restaurant", "Security", "Maintenance", "Manager", "Other"];

// Today's date at the hotel, whatever time zone the server is in
const hotelToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const isId = (value) => /^\d{1,9}$/.test(value);
const text = (value, limit = 100) => (typeof value === "string" ? value.trim().slice(0, limit) : "");
// A day that can be marked: a real date, not in the future
const pastDay = (value) => isDate(value) && value >= "2000-01-01" && value <= hotelToday();

// The people who work (or worked) here on the date given as $1
const WORKING = "s.joined_on <= $1::date AND (s.left_on IS NULL OR s.left_on >= $1::date)";

router.use("/attendance", (req, res, next) => {
    Object.assign(res.locals, { page: "attendance", marks });
    next();
});

router.get("/attendance", async (req, res) => {
    const today = hotelToday();
    const asked = text(req.query.date, 10);
    const date = pastDay(asked) ? asked : today;
    const { rows } = await pool.query(
        `SELECT s.id, s.name, s.job, a.status
         FROM staff s LEFT JOIN attendance a ON a.staff_id = s.id AND a.day = $1::date
         WHERE ${WORKING} ORDER BY lower(s.name), s.id`, [date]);
    res.render("admin/attendance", { tab: "day", date, today, people: rows });
});

const backToDay = (res, date, message) => res.redirect(303, `/admin/attendance?date=${date}${message ? `&msg=${message}` : ""}`);

router.post("/attendance/mark", async (req, res) => {
    const date = text(req.body?.date, 10);
    const id = text(req.body?.staff_id, 10);
    const status = text(req.body?.status, 10);
    if (!pastDay(date) || !isId(id) || (status && !Object.hasOwn(marks, status))) {
        return backToDay(res, hotelToday(), "attendanceInvalid");
    }
    // Pressing the chosen button again sends an empty status, which removes the mark
    if (!status) {
        await pool.query("DELETE FROM attendance WHERE staff_id = $1 AND day = $2", [id, date]);
        return backToDay(res, date);
    }
    const saved = await pool.query(
        `INSERT INTO attendance (staff_id, day, status)
         SELECT s.id, $1::date, $3::text FROM staff s WHERE s.id = $2 AND ${WORKING}
         ON CONFLICT (staff_id, day) DO UPDATE SET status = EXCLUDED.status, marked_at = now()`, [date, id, status]);
    backToDay(res, date, saved.rowCount ? "" : "attendanceInvalid");
});

router.post("/attendance/rest", async (req, res) => {
    const date = text(req.body?.date, 10);
    if (!pastDay(date)) return backToDay(res, hotelToday(), "attendanceInvalid");
    await pool.query(
        `INSERT INTO attendance (staff_id, day, status)
         SELECT s.id, $1::date, 'present' FROM staff s WHERE ${WORKING}
         ON CONFLICT (staff_id, day) DO NOTHING`, [date]);
    backToDay(res, date);
});

// One row per person who worked here during the month, with the marks by day number
async function monthReport(asked) {
    const thisMonth = hotelToday().slice(0, 7);
    const month = /^20\d\d-(0[1-9]|1[0-2])$/.test(asked) && asked <= thisMonth ? asked : thisMonth;
    const { rows } = await pool.query(
        `SELECT s.name, s.phone, s.job,
                coalesce(jsonb_object_agg(extract(day FROM a.day)::int, a.status) FILTER (WHERE a.day IS NOT NULL), '{}') AS days
         FROM staff s
         LEFT JOIN attendance a ON a.staff_id = s.id AND a.day >= $1::date AND a.day < $1::date + interval '1 month'
         WHERE s.joined_on < $1::date + interval '1 month' AND (s.left_on IS NULL OR s.left_on >= $1::date)
         GROUP BY s.id ORDER BY lower(s.name), s.id`, [`${month}-01`]);
    const [year, number] = month.split("-").map(Number);
    const days = Array.from({ length: new Date(Date.UTC(year, number, 0)).getUTCDate() }, (_, index) => index + 1);
    const people = rows.map((person) => ({
        ...person,
        totals: Object.keys(marks).map((key) => Object.values(person.days).filter((status) => status === key).length),
    }));
    return { month, thisMonth, days, people };
}

router.get("/attendance/report", async (req, res) => {
    res.render("admin/attendance-report", { tab: "report", ...(await monthReport(text(req.query.month, 7))) });
});

router.get("/attendance.csv", async (req, res) => {
    const { month, days, people } = await monthReport(text(req.query.month, 7));
    const head = ["Name", "Phone", "Work", ...Object.values(marks), ...days].map((name) => cell(name));
    const rows = people.map((person) => [
        cell(person.name), cell(person.phone, true), cell(person.job), ...person.totals.map((total) => cell(total)),
        ...days.map((day) => cell(marks[person.days[day]]?.[0])),
    ]);
    res.attachment(`attendance-${month}.csv`).type("text/csv; charset=utf-8")
        .send(`\uFEFF${[head, ...rows].map((row) => row.join(",")).join("\r\n")}`);
});

async function staffPage(res, { values = {}, error = "", status = 200 } = {}) {
    const { rows } = await pool.query(
        `SELECT id, name, phone, job, to_char(joined_on, 'DD-MM-YYYY') AS joined, to_char(left_on, 'DD-MM-YYYY') AS left_date
         FROM staff ORDER BY left_on IS NOT NULL, lower(name), id`);
    res.status(status).render("admin/attendance-staff", { tab: "staff", staff: rows, jobs, values, error, today: hotelToday() });
}

router.get("/attendance/staff", (req, res) => staffPage(res));

router.post("/attendance/staff", async (req, res) => {
    const values = {
        name: text(req.body?.name),
        phone: text(req.body?.phone, 21),
        job: text(req.body?.job, 30),
        joined_on: text(req.body?.joined_on, 10),
    };
    const reject = (error, status = 400) => staffPage(res, { values, error, status });
    if (!values.name) return reject("Enter the staff member's name.");
    if (!/^\+?[\d ()-]{6,20}$/.test(values.phone)) return reject("Enter a phone number using digits.");
    if (!jobs.includes(values.job)) return reject("Choose the work.");
    if (!isDate(values.joined_on) || values.joined_on < "1950-01-01" || values.joined_on > hotelToday()) {
        return reject("Choose a joining date that is today or earlier.");
    }
    try {
        await pool.query("INSERT INTO staff (name, phone, job, joined_on) VALUES ($1, $2, $3, $4)",
            [values.name, values.phone, values.job, values.joined_on]);
    } catch (err) {
        // 23505: a working person with this name and phone is already there
        if (err.code === "23505") return reject("This person is already on the staff list.", 409);
        throw err;
    }
    res.redirect(303, "/admin/attendance/staff?msg=staffAdded");
});

router.post("/attendance/staff/:id/left", async (req, res) => {
    const done = isId(req.params.id) && (await pool.query(
        "UPDATE staff SET left_on = $1 WHERE id = $2 AND left_on IS NULL", [hotelToday(), req.params.id])).rowCount;
    res.redirect(303, `/admin/attendance/staff${done ? "?msg=staffLeft" : ""}`);
});

router.post("/attendance/staff/:id/back", async (req, res) => {
    let done = false;
    try {
        done = isId(req.params.id)
            && (await pool.query("UPDATE staff SET left_on = NULL WHERE id = $1", [req.params.id])).rowCount;
    } catch (err) {
        if (err.code !== "23505") throw err;
        return res.redirect(303, "/admin/attendance/staff?msg=staffExists");
    }
    res.redirect(303, `/admin/attendance/staff${done ? "?msg=staffBack" : ""}`);
});

module.exports = router;
