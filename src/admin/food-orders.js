// Food orders in the admin panel. Mounted behind the admin login
const express = require("express");
const { pool } = require("../../db/pool");
const { STATUSES, NEXT, ITEMS, PLACED, moveOrder } = require("../restaurant/service");
const { isDate } = require("./search");

const router = express.Router();
const isId = (value) => /^\d{1,9}$/.test(value);

// Search boxes on the page. Anything unexpected is ignored
function readFilters(query) {
    const text = (name, limit) => (typeof query[name] === "string" ? query[name].trim().slice(0, limit) : "");
    return {
        q: text("q", 60),
        date: isDate(text("date", 10)) ? text("date", 10) : "",
        room: text("room", 10),
        status: Object.hasOwn(STATUSES, text("status", 20)) ? text("status", 20) : "",
    };
}

async function orderList(where = "true", params = [], order = "o.id DESC") {
    return (await pool.query(
        `SELECT o.id, o.status, o.total, o.guest_name, o.room_number, o.booking_id, b.status AS booking_status, w.reference,
                ${PLACED}, ${ITEMS}
         FROM food_orders o JOIN bookings b ON b.id = o.booking_id LEFT JOIN online_bookings w ON w.id = b.online_booking_id
         WHERE ${where} ORDER BY ${order} LIMIT 200`, params)).rows;
}

function search(filters) {
    const where = ["true"];
    const params = [];
    const add = (sql, value) => {
        params.push(value);
        where.push(sql.replace("?", `$${params.length}`));
    };
    const number = filters.q.match(/^#?(\d{1,9})$/);
    if (number) add("o.id = ?", number[1]);
    // % and _ typed by a person are searched as they are
    else if (filters.q) add("o.guest_name ILIKE ?", `%${filters.q.replace(/[\\%_]/g, "\\$&")}%`);
    if (filters.date) add("(o.created_at AT TIME ZONE 'Asia/Kolkata')::date = ?", filters.date);
    if (filters.room) add("lower(o.room_number) = lower(?)", filters.room);
    if (filters.status) add("o.status = ?", filters.status);
    return { where: where.join(" AND "), params };
}

// The newest order and those after the one an open panel already knows
const latestOrderId = async () => (await pool.query("SELECT coalesce(max(id), 0)::int AS id FROM food_orders")).rows[0].id;
async function ordersAfter(id) {
    const { rows } = await pool.query("SELECT id, room_number, total FROM food_orders WHERE id > $1 ORDER BY id LIMIT 20", [id]);
    return {
        latestOrder: rows.length ? rows[rows.length - 1].id : id,
        orders: rows.map((row) => ({ room: row.room_number, total: row.total })),
    };
}

// The number of new orders in the menu, on every admin page
router.use(async (req, res, next) => {
    res.locals.foodStatuses = STATUSES;
    if (req.method === "GET") {
        res.locals.newOrders = (await pool.query("SELECT count(*)::int AS n FROM food_orders WHERE status = 'pending'")).rows[0].n;
    }
    next();
});

router.get("/food-orders", async (req, res) => {
    const filters = readFilters(req.query);
    const { where, params } = search(filters);
    res.render("admin/food-orders", {
        page: "food",
        filters,
        query: new URLSearchParams(filters).toString(),
        next: NEXT,
        waiting: await orderList("o.status = 'pending'", [], "o.id"),
        kitchen: await orderList("o.status IN ('accepted', 'preparing', 'ready', 'out_for_delivery')", [], "o.id"),
        orders: await orderList(where, params),
    });
});

router.post("/food-orders/:id/status", async (req, res) => {
    const { from, to } = req.body || {};
    const moved = isId(req.params.id) && typeof from === "string" && typeof to === "string" && await moveOrder(req.params.id, from, to);
    // Back to the same search. Only the known filter names are carried over
    const query = new URLSearchParams(readFilters(req.query));
    if (!moved) query.set("msg", "orderChanged");
    res.redirect(303, `/admin/food-orders?${query}`);
});

module.exports = { router, latestOrderId, ordersAfter };
