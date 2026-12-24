// The numbers behind the dashboard graphs. Mounted behind the admin login
const express = require("express");
const { pool } = require("../../db/pool");

const router = express.Router();

// One row for every day from $1 to $2, with zeros where nothing happened
const DAILY = `
    WITH days AS (SELECT g::date AS day FROM generate_series($1::date, $2::date, interval '1 day') g),
    nights AS (
        SELECT d.day, count(DISTINCT b.room_id)::int AS rooms FROM days d
        JOIN bookings b ON b.status <> 'cancelled' AND b.check_in <= d.day AND b.check_out > d.day
        GROUP BY d.day),
    made AS (
        SELECT (created_at AT TIME ZONE 'Asia/Kolkata')::date AS day, sum(price_per_night * (check_out - check_in))::float8 AS money
        FROM bookings WHERE status <> 'cancelled' AND price_per_night IS NOT NULL AND created_at >= $1::date - 1
        GROUP BY 1),
    marked AS (
        SELECT day, count(*) FILTER (WHERE status = 'present')::int AS present, count(*) FILTER (WHERE status = 'half_day')::int AS half,
               count(*) FILTER (WHERE status = 'leave')::int AS leave, count(*) FILTER (WHERE status = 'absent')::int AS absent
        FROM attendance WHERE day BETWEEN $1::date AND $2::date GROUP BY day)
    SELECT to_char(d.day, 'YYYY-MM-DD') AS date, coalesce(n.rooms, 0) AS rooms, coalesce(m.money, 0) AS money,
           coalesce(a.present, 0) AS present, coalesce(a.half, 0) AS half, coalesce(a.leave, 0) AS leave, coalesce(a.absent, 0) AS absent
    FROM days d LEFT JOIN nights n USING (day) LEFT JOIN made m USING (day) LEFT JOIN marked a USING (day)
    ORDER BY d.day`;

const COUNTED = ["rooms", "money", "present", "half", "leave", "absent"];

router.get("/charts.json", async (req, res) => {
    // Today at the hotel, and the first day of the month eleven months ago
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    const [year, month] = today.split("-").map(Number);
    const first = new Date(Date.UTC(year, month - 12, 1)).toISOString().slice(0, 10);

    const totalRooms = (await pool.query("SELECT count(*)::int AS n FROM rooms")).rows[0].n;
    // Days before the first booking on record are not empty days, so they stay out of the average
    const since = (await pool.query("SELECT to_char(min(check_in), 'YYYY-MM-DD') AS day FROM bookings WHERE status <> 'cancelled'")).rows[0].day;
    const days = (await pool.query(DAILY, [first, today])).rows.map((row) => ({ ...row, nights: since && row.date >= since ? 1 : 0 }));

    const months = new Map();
    for (const day of days) {
        const key = `${day.date.slice(0, 7)}-01`;
        const sum = months.get(key) || { date: key, nights: 0, ...Object.fromEntries(COUNTED.map((name) => [name, 0])) };
        ["nights", ...COUNTED].forEach((name) => (sum[name] += day[name]));
        months.set(key, sum);
    }

    res.json({ totalRooms, days: days.slice(-30), months: [...months.values()] });
});

module.exports = router;
