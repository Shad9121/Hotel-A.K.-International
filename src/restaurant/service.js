// The menu and food orders
const { pool, transaction } = require("../../db/pool");
const pins = require("./pins");

const STATUSES = {
    pending: "Pending",
    accepted: "Accepted",
    preparing: "Preparing",
    ready: "Ready",
    out_for_delivery: "Out for Delivery",
    delivered: "Delivered",
    rejected: "Rejected",
    cancelled: "Cancelled",
};
// Which status may follow which. Orders only move forward
const NEXT = {
    pending: ["accepted", "rejected", "cancelled"],
    accepted: ["preparing", "cancelled"],
    preparing: ["ready", "cancelled"],
    ready: ["out_for_delivery", "cancelled"],
    out_for_delivery: ["delivered", "cancelled"],
    delivered: [],
    rejected: [],
    cancelled: [],
};
const MAX_QUANTITY = 20;
const MAX_WAITING = 5;

const categoryList = async () => (await pool.query(
    `SELECT c.id, c.name,
            (SELECT count(*) FROM restaurant_dish_categories dc WHERE dc.category_id = c.id)::int AS dishes
     FROM restaurant_categories c ORDER BY c.sort_order, c.id`)).rows;

// Every dish that was not removed, with its categories. The photo address changes when the photo does
const dishList = async (where = "true") => (await pool.query(
    `SELECT d.id, d.name, d.description, d.price, d.veg, d.available, d.shown,
            coalesce((SELECT array_agg(dc.category_id) FROM restaurant_dish_categories dc WHERE dc.dish_id = d.id), '{}') AS categories,
            (SELECT '/restaurant/photo/' || i.dish_id || '?v=' || floor(extract(epoch FROM i.updated_at))::bigint
             FROM restaurant_dish_images i WHERE i.dish_id = d.id) AS photo
     FROM restaurant_dishes d WHERE d.removed_at IS NULL AND ${where} ORDER BY lower(d.name), d.id`)).rows;

// What the website shows: categories that have a dish, each with its dishes
async function menu() {
    const dishes = await dishList("d.shown");
    return (await categoryList())
        .map((category) => ({ ...category, dishes: dishes.filter((dish) => dish.categories.includes(category.id)) }))
        .filter((category) => category.dishes.length);
}

const ITEMS = `(SELECT json_agg(json_build_object('name', i.dish_name, 'price', i.unit_price, 'qty', i.quantity) ORDER BY i.dish_name)
                FROM food_order_items i WHERE i.order_id = o.id) AS items`;
const PLACED = `CASE (o.created_at AT TIME ZONE 'Asia/Kolkata')::date
                    WHEN (now() AT TIME ZONE 'Asia/Kolkata')::date THEN 'Today'
                    ELSE to_char(o.created_at AT TIME ZONE 'Asia/Kolkata', 'DD-MM-YYYY') END
                || to_char(o.created_at AT TIME ZONE 'Asia/Kolkata', ' HH24:MI') AS placed`;

const ordersOfBooking = async (db, bookingId) => (await db.query(
    `SELECT o.id, o.status, o.total, ${PLACED}, ${ITEMS} FROM food_orders o WHERE o.booking_id = $1 ORDER BY o.id DESC LIMIT 20`,
    [bookingId])).rows;

// Checks what the browser sent. Only dish numbers and quantities are used; the price is what the guest saw
function readOrder(body) {
    const { items, key } = body || {};
    const whole = (value, max) => Number.isInteger(value) && value >= 1 && value <= max;
    const good = Array.isArray(items) && items.length >= 1 && items.length <= 30
        && items.every((item) => item && whole(item.id, 999999999) && whole(item.qty, MAX_QUANTITY) && whole(item.price, 100000))
        && new Set(items.map((item) => item.id)).size === items.length
        && typeof key === "string" && /^[a-f0-9]{32}$/.test(key);
    return good ? { items, key } : null;
}

// Returns { order }, or why it was not saved: signedOut, unavailable, priceChanged or tooMany
async function placeOrder(req, { items, key }) {
    return transaction(async (db) => {
        // Room, name and booking come from the guest's pass, never from the request
        const guest = await pins.guestOf(db, req, "FOR UPDATE OF b");
        if (!guest) return { signedOut: true };
        const same = (await db.query("SELECT id FROM food_orders WHERE booking_id = $1 AND request_key = $2", [guest.booking_id, key])).rows[0];
        if (same) return { order: same.id };
        const waiting = (await db.query("SELECT count(*)::int AS n FROM food_orders WHERE booking_id = $1 AND status = 'pending'", [guest.booking_id])).rows[0].n;
        if (waiting >= MAX_WAITING) return { tooMany: true };

        // Held until the order is saved, so the price or availability cannot change halfway
        const dishes = new Map((await db.query(
            "SELECT id, name, price FROM restaurant_dishes WHERE id = ANY($1) AND available AND shown AND removed_at IS NULL FOR SHARE",
            [items.map((item) => item.id)])).rows.map((dish) => [dish.id, dish]));
        const missing = items.filter((item) => !dishes.has(item.id)).map((item) => item.id);
        if (missing.length) return { unavailable: missing };
        if (items.some((item) => dishes.get(item.id).price !== item.price)) return { priceChanged: true };

        const total = items.reduce((sum, item) => sum + dishes.get(item.id).price * item.qty, 0);
        const { id } = (await db.query(
            "INSERT INTO food_orders (booking_id, guest_name, room_number, total, request_key) VALUES ($1, $2, $3, $4, $5) RETURNING id",
            [guest.booking_id, guest.guest_name, guest.room, total, key])).rows[0];
        for (const item of items) {
            const dish = dishes.get(item.id);
            await db.query(
                "INSERT INTO food_order_items (order_id, dish_id, dish_name, unit_price, quantity) VALUES ($1, $2, $3, $4, $5)",
                [id, dish.id, dish.name, dish.price, item.qty]);
        }
        await db.query("INSERT INTO food_order_history (order_id, status) VALUES ($1, 'pending')", [id]);
        return { order: id };
    });
}

// False when the order is no longer in "from", or cannot go from there to "to"
async function moveOrder(id, from, to) {
    if (!Object.hasOwn(NEXT, from) || !NEXT[from].includes(to)) return false;
    return transaction(async (db) => {
        const moved = await db.query("UPDATE food_orders SET status = $3, updated_at = now() WHERE id = $1 AND status = $2", [id, from, to]);
        if (!moved.rowCount) return false;
        await db.query("INSERT INTO food_order_history (order_id, status) VALUES ($1, $2)", [id, to]);
        return true;
    });
}

module.exports = { STATUSES, NEXT, MAX_QUANTITY, ITEMS, PLACED, categoryList, dishList, menu, ordersOfBooking, readOrder, placeOrder, moveOrder };
