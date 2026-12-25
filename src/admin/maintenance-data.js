// Database work and rules for Maintenance
const { pool } = require("../../db/pool");
const { TODAY } = require("../offers");

const STATUSES = { pending: "Pending", in_progress: "In Progress", completed: "Completed" };
const PRIORITIES = { low: "Low", medium: "Medium", high: "High", urgent: "Urgent" };
const code = (id) => `MNT-${String(id).padStart(4, "0")}`;

// Timestamps are shown in the hotel's own time
const LOCAL = (column) => `(${column} AT TIME ZONE 'Asia/Kolkata')`;
const DONE_AT = LOCAL("m.completed_at");

// ---- Rooms under repair ----

const HELD = "EXISTS (SELECT 1 FROM maintenance WHERE room_id = $1 AND close_room AND status <> 'completed')";

// Closes the room while any open work asks for it. "wasHeld" says this work was keeping it closed until now
async function syncRoom(db, roomId, wasHeld) {
    if (!roomId) return;
    // Locked first, so two pieces of work finishing together cannot each think the other is still open
    await db.query("SELECT 1 FROM rooms WHERE id = $1 FOR UPDATE", [roomId]);
    if ((await db.query(`SELECT ${HELD} AS held`, [roomId])).rows[0].held) {
        await db.query("UPDATE rooms SET condition = 'closed' WHERE id = $1", [roomId]);
    } else if (wasHeld) {
        await db.query("UPDATE rooms SET condition = 'cleaning' WHERE id = $1 AND condition = 'closed'", [roomId]);
    }
}

// A room a guest has left needs cleaning, unless it is closed for repair. Returns the new condition
const afterGuestLeaves = async (db, roomId) => (await db.query(
    `UPDATE rooms SET condition = CASE WHEN ${HELD} THEN 'closed' ELSE 'cleaning' END WHERE id = $1 RETURNING condition`,
    [roomId])).rows[0].condition;

// ---- Reading ----

const SELECT = `
    SELECT m.id, m.title, m.description, m.location, m.priority, m.status, m.notes, m.remarks, m.custom, m.close_room,
           m.category_id, c.name AS category, m.room_id, r.number AS room, m.estimated_cost, m.actual_cost,
           to_char(m.issued_on, 'YYYY-MM-DD') AS issued_on, to_char(m.issued_on, 'DD-MM-YYYY') AS issued,
           to_char(${DONE_AT}, 'DD-MM-YYYY') AS completed_on, to_char(${DONE_AT}, 'HH12:MI AM') AS completed_time,
           a.staff_id, a.technician_id, coalesce(s.name, t.name, '') AS assignee,
           t.phone AS tech_phone, t.company AS tech_company, t.info AS tech_info
    FROM maintenance m
    JOIN maintenance_categories c ON c.id = m.category_id
    LEFT JOIN rooms r ON r.id = m.room_id
    LEFT JOIN maintenance_assignments a ON a.maintenance_id = m.id AND a.ended_at IS NULL
    LEFT JOIN staff s ON s.id = a.staff_id
    LEFT JOIN maintenance_technicians t ON t.id = a.technician_id`;

const list = async (where = "true", params = [], order = "m.issued_on DESC, m.id DESC", limit = 500) =>
    (await pool.query(`${SELECT} WHERE ${where} ORDER BY ${order} LIMIT ${limit}`, params)).rows;

const find = async (id, db = pool) => (await db.query(`${SELECT} WHERE m.id = $1`, [id])).rows[0];

const URGENT_FIRST = "array_position(ARRAY['urgent','high','medium','low'], m.priority), m.issued_on, m.id";

async function overview() {
    const counts = (await pool.query(
        `SELECT count(*)::int AS total,
                count(*) FILTER (WHERE status = 'pending')::int AS pending,
                count(*) FILTER (WHERE status = 'in_progress')::int AS in_progress,
                count(*) FILTER (WHERE status = 'completed')::int AS completed,
                coalesce(sum(actual_cost) FILTER (WHERE status = 'completed'
                    AND date_trunc('month', ${LOCAL("completed_at")}) = date_trunc('month', ${TODAY}::timestamp)), 0)::float8 AS cost
         FROM maintenance`)).rows[0];
    const byCategory = (await pool.query(
        `SELECT c.name, count(*)::int AS total FROM maintenance m JOIN maintenance_categories c ON c.id = m.category_id
         GROUP BY c.name ORDER BY total DESC, c.name`)).rows;
    // The last six months, also those without any cost
    const byMonth = (await pool.query(
        `SELECT to_char(g.month, 'Mon') AS month, coalesce(sum(m.actual_cost), 0)::float8 AS cost
         FROM generate_series(date_trunc('month', ${TODAY}::timestamp) - interval '5 months',
                              date_trunc('month', ${TODAY}::timestamp), interval '1 month') AS g(month)
         LEFT JOIN maintenance m ON m.status = 'completed' AND date_trunc('month', ${DONE_AT}) = g.month
         GROUP BY g.month ORDER BY g.month`)).rows;
    return { counts, byCategory, byMonth, open: await list("m.status <> 'completed'", [], URGENT_FIRST, 50) };
}

// month is "YYYY-MM"
async function monthReport(month) {
    const first = `${month}-01`;
    const inMonth = (column) => `(${column} >= $1::date AND ${column} < $1::date + interval '1 month')`;
    const issued = inMonth("m.issued_on");
    const finished = `(m.status = 'completed' AND ${inMonth(DONE_AT)})`;
    const summary = (await pool.query(
        `SELECT count(*) FILTER (WHERE ${issued})::int AS reported,
                count(*) FILTER (WHERE ${finished})::int AS completed,
                count(*) FILTER (WHERE m.status = 'pending')::int AS pending,
                count(*) FILTER (WHERE m.status = 'in_progress')::int AS in_progress,
                coalesce(sum(m.actual_cost) FILTER (WHERE ${finished}), 0)::float8 AS cost
         FROM maintenance m`, [first])).rows[0];
    const categories = (await pool.query(
        `SELECT c.name, count(*) FILTER (WHERE ${issued})::int AS reported,
                count(*) FILTER (WHERE ${finished})::int AS completed,
                coalesce(sum(m.actual_cost) FILTER (WHERE ${finished}), 0)::float8 AS cost
         FROM maintenance m JOIN maintenance_categories c ON c.id = m.category_id
         WHERE ${issued} OR ${finished} GROUP BY c.name ORDER BY c.name`, [first])).rows;
    const events = (await pool.query(
        `SELECT to_char(${LOCAL("h.happened_at")}, 'DD-MM-YYYY') AS day, m.id, m.title, h.note
         FROM maintenance_history h JOIN maintenance m ON m.id = h.maintenance_id
         WHERE ${inMonth(LOCAL("h.happened_at"))} ORDER BY h.happened_at DESC, h.id DESC LIMIT 1000`, [first])).rows;
    return { summary, categories, events, records: await list(`${issued} OR ${finished}`, [first]) };
}

module.exports = { STATUSES, PRIORITIES, code, syncRoom, afterGuestLeaves, list, find, overview, monthReport };
