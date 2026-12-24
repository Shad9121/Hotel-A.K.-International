// Proves that the design in schema.sql really enforces its rules. Not part of the app and not run by npm test.
// Needs an EMPTY throwaway database with schema.sql loaded, then:  TEST_DATABASE_URL=... node --test docs/architecture/schema.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const { Pool } = require("pg");

// It writes test rows, so it refuses any database that is not clearly a throwaway one
const url = process.env.TEST_DATABASE_URL;
if (!url || !/(test|design)/.test(new URL(url).pathname)) {
    throw new Error("Set TEST_DATABASE_URL to an empty database with test or design in its name");
}
const pool = new Pool({ connectionString: url, max: 20 });
const q = (text, params) => pool.query(text, params);
const one = async (text, params) => (await q(text, params)).rows[0];

async function tx(work) {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        const result = await work(client);
        await client.query("COMMIT");
        return result;
    } catch (err) {
        await client.query("ROLLBACK");
        throw err;
    } finally {
        client.release();
    }
}

const fails = (promise, code, label) =>
    assert.rejects(promise, (err) => {
        assert.equal(err.code, code, `${label}: expected ${code}, got ${err.code} ${err.message}`);
        return true;
    });

let staffId;
let guestId;
let bookingCounter = 0;
const ids = {};

async function roomType(name, roomNumbers) {
    const type = await one(
        "INSERT INTO room_types (slug, name, max_adults, max_occupancy, base_rate_paise) VALUES ($1, $2, 2, 3, 200000) RETURNING id",
        [name.toLowerCase().replace(/\s+/g, "-"), name]);
    const rooms = [];
    for (const number of roomNumbers) {
        rooms.push((await one("INSERT INTO rooms (room_type_id, room_number) VALUES ($1, $2) RETURNING id", [type.id, number])).id);
    }
    return { id: type.id, rooms };
}

const reference = () => `AK-T${String(++bookingCounter).padStart(5, "0")}`;

// Inserts a booking with one room inside an already open transaction
async function insertBooking(client, typeId, from, to, status = "confirmed", hold = null) {
    const booking = (await client.query(
        "INSERT INTO bookings (reference, guest_id, status, source, hold_expires_at) VALUES ($1, $2, $3, 'website', $4) RETURNING id",
        [reference(), guestId, status, hold])).rows[0];
    const line = (await client.query(
        "INSERT INTO booking_rooms (booking_id, room_type_id, check_in, check_out, adults) VALUES ($1, $2, $3, $4, 2) RETURNING id",
        [booking.id, typeId, from, to])).rows[0];
    return { booking: booking.id, line: line.id };
}
const book = (...args) => tx((client) => insertBooking(client, ...args));

const assign = (roomId, lineId, from, to) => tx((client) => client.query(
    "INSERT INTO room_allocations (room_id, kind, booking_room_id, start_date, end_date) VALUES ($1, 'guest', $2, $3, $4) RETURNING id",
    [roomId, lineId, from, to]).then((r) => r.rows[0].id));

const block = (roomId, from, to) => tx((client) => client.query(
    "INSERT INTO room_allocations (room_id, kind, block_reason, start_date, end_date) VALUES ($1, 'block', 'repair', $2, $3)",
    [roomId, from, to]));

const free = async (typeId, from, to) =>
    (await q("SELECT free FROM room_type_availability($1, $2, $3)", [typeId, from, to])).rows.map((r) => r.free);

test.before(async () => {
    staffId = (await one("INSERT INTO staff_users (full_name, email, password_hash) VALUES ('Test Staff', 'staff@test.invalid', 'x') RETURNING id")).id;
    guestId = (await one("INSERT INTO guests (full_name, phone) VALUES ('Test Guest', '9000000000') RETURNING id")).id;
    ids.a = await roomType("Test A", ["101", "102"]);
    ids.b = await roomType("Test B", ["201"]);
    ids.c = await roomType("Test C", ["301", "302", "303"]);
});
test.after(() => pool.end());

test("the same physical room cannot be taken twice, but same-day turnover works", async () => {
    const first = await book(ids.a.id, "2027-01-10", "2027-01-12");
    const second = await book(ids.a.id, "2027-01-11", "2027-01-13");
    await assign(ids.a.rooms[0], first.line, "2027-01-10", "2027-01-12");
    await fails(assign(ids.a.rooms[0], second.line, "2027-01-11", "2027-01-13"), "23P01", "overlap");
    const third = await book(ids.a.id, "2027-01-13", "2027-01-14");
    await assign(ids.a.rooms[0], third.line, "2027-01-13", "2027-01-14");
    // one booked room cannot sit in two physical rooms on one night
    await fails(assign(ids.a.rooms[1], first.line, "2027-01-11", "2027-01-12"), "23P01", "two places");
});

test("a room type cannot be oversold", async () => {
    await book(ids.b.id, "2027-02-01", "2027-02-03");
    await fails(book(ids.b.id, "2027-02-02", "2027-02-04"), "AK001", "oversell");
    await book(ids.b.id, "2027-02-03", "2027-02-05"); // next guest arrives on departure day
    assert.deepEqual(await free(ids.b.id, "2027-02-01", "2027-02-06"), [0, 0, 0, 0, 1]);
});

test("ten people booking three rooms at the same instant: exactly three succeed", async () => {
    let waiting = 10;
    let release;
    const allReady = new Promise((resolve) => { release = resolve; });
    const attempts = Array.from({ length: 10 }, () => tx(async (client) => {
        await insertBooking(client, ids.c.id, "2027-03-01", "2027-03-04");
        if (--waiting === 0) release();
        await allReady; // every transaction commits together
    }));
    const results = await Promise.allSettled(attempts);
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 3);
    for (const result of results.filter((r) => r.status === "rejected")) {
        assert.equal(result.reason.code, "AK001", result.reason.message);
    }
    assert.deepEqual(await free(ids.c.id, "2027-03-01", "2027-03-04"), [0, 0, 0]);
});

test("an expired hold frees the room and cannot be revived once resold", async () => {
    const stale = await book(ids.b.id, "2027-04-01", "2027-04-02", "pending_payment", "2000-01-01T00:00:00Z");
    assert.deepEqual(await free(ids.b.id, "2027-04-01", "2027-04-02"), [1]);
    await book(ids.b.id, "2027-04-01", "2027-04-02");
    await fails(q("UPDATE bookings SET status = 'confirmed' WHERE id = $1", [stale.booking]), "AK001", "late payment");
});

test("a live hold blocks others and can be confirmed", async () => {
    const hold = new Date(Date.now() + 15 * 60000).toISOString();
    const held = await book(ids.b.id, "2027-04-10", "2027-04-11", "pending_payment", hold);
    await fails(book(ids.b.id, "2027-04-10", "2027-04-11"), "AK001", "held room");
    await q("UPDATE bookings SET status = 'confirmed' WHERE id = $1", [held.booking]);
});

test("extending a booking is checked, shortening it is always allowed", async () => {
    const early = await book(ids.b.id, "2027-05-01", "2027-05-03");
    await book(ids.b.id, "2027-05-04", "2027-05-05");
    await q("UPDATE booking_rooms SET check_out = '2027-05-04' WHERE id = $1", [early.line]);
    await fails(q("UPDATE booking_rooms SET check_out = '2027-05-05' WHERE id = $1", [early.line]), "AK001", "extension");
    await q("UPDATE booking_rooms SET check_out = '2027-05-02' WHERE id = $1", [early.line]);
});

test("an upgrade into a sold-out type is refused, and an allowed upgrade moves the inventory", async () => {
    const a1 = await book(ids.a.id, "2027-06-01", "2027-06-02");
    await book(ids.b.id, "2027-06-01", "2027-06-02");
    await fails(assign(ids.b.rooms[0], a1.line, "2027-06-01", "2027-06-02"), "AK001", "upgrade into full type");
    const a2 = await book(ids.a.id, "2027-06-05", "2027-06-06");
    await assign(ids.b.rooms[0], a2.line, "2027-06-05", "2027-06-06");
    assert.deepEqual(await free(ids.a.id, "2027-06-05", "2027-06-06"), [2]);
    assert.deepEqual(await free(ids.b.id, "2027-06-05", "2027-06-06"), [0]);
});

test("a repair block is allowed even when full, and check-in still works for the rest", async () => {
    const one1 = await book(ids.a.id, "2027-07-01", "2027-07-02");
    await book(ids.a.id, "2027-07-01", "2027-07-02");
    await block(ids.a.rooms[1], "2027-07-01", "2027-07-02");
    assert.deepEqual(await free(ids.a.id, "2027-07-01", "2027-07-02"), [-1]); // shown to staff as overbooked
    await assign(ids.a.rooms[0], one1.line, "2027-07-01", "2027-07-02");
    await fails(book(ids.a.id, "2027-07-01", "2027-07-02"), "AK001", "new booking while overbooked");
    await q("UPDATE bookings SET status = 'cancelled', cancelled_at = now() WHERE id = $1", [one1.booking]);
});

test("refunds can never exceed the payment, even when two arrive together", async () => {
    const { booking } = await book(ids.a.id, "2027-08-01", "2027-08-02");
    const paid = (await one(
        "INSERT INTO payments (booking_id, amount_paise, method, status, idempotency_key, paid_at) VALUES ($1, 100000, 'cash', 'succeeded', 'p1', now()) RETURNING id",
        [booking])).id;
    const refund = (client, amount, key) => client.query(
        "INSERT INTO refunds (payment_id, amount_paise, reason, idempotency_key) VALUES ($1, $2, 'test', $3)", [paid, amount, key]);
    let waiting = 2;
    let release;
    const both = new Promise((resolve) => { release = resolve; });
    const attempt = (key) => tx(async (client) => {
        if (--waiting === 0) release();
        await both;
        await refund(client, 70000, key);
    });
    const results = await Promise.allSettled([attempt("r1"), attempt("r2")]);
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    assert.equal(results.find((r) => r.status === "rejected").reason.code, "AK003");
    await refund(pool, 30000, "r3");
    await fails(refund(pool, 1, "r4"), "AK003", "one paisa too much");
    const failed = (await one(
        "INSERT INTO payments (booking_id, amount_paise, method, status, idempotency_key) VALUES ($1, 5000, 'cash', 'failed', 'p2') RETURNING id",
        [booking])).id;
    await fails(q("INSERT INTO refunds (payment_id, amount_paise, reason, idempotency_key) VALUES ($1, 1, 'x', 'r5')", [failed]), "AK003", "refund of failed payment");
});

test("history and audit rows can only be added", async () => {
    await q("INSERT INTO audit_logs (actor_type, action, entity_type) VALUES ('system', 'test.action', 'booking')");
    await fails(q("UPDATE audit_logs SET action = 'changed'"), "AK002", "audit update");
    await fails(q("DELETE FROM audit_logs"), "AK002", "audit delete");
    await fails(q("TRUNCATE audit_logs"), "AK002", "audit truncate");
    const { booking } = await book(ids.a.id, "2027-08-10", "2027-08-11");
    await q("INSERT INTO booking_status_history (booking_id, to_status, source) VALUES ($1, 'confirmed', 'system')", [booking]);
    await fails(q("DELETE FROM booking_status_history"), "AK002", "history delete");
});

test("one current stay per room, and checkout ends room-service access at once", async () => {
    const first = await book(ids.a.id, "2027-09-01", "2027-09-03");
    const second = await book(ids.a.id, "2027-09-05", "2027-09-06");
    const checkIn = (lineId) => one(
        "INSERT INTO stays (booking_room_id, room_id, checked_in_by) VALUES ($1, $2, $3) RETURNING id", [lineId, ids.a.rooms[0], staffId]);
    const stay = (await checkIn(first.line)).id;
    await fails(checkIn(second.line), "23505", "second stay in same room");
    await q("INSERT INTO stay_access_codes (stay_id, code_hash, created_by) VALUES ($1, '\\x01', $2)", [stay, staffId]);
    await q("INSERT INTO guest_sessions (stay_id, token_hash, expires_at) VALUES ($1, '\\x02', now() + interval '1 day')", [stay]);
    await q("UPDATE stays SET status = 'checked_out', checked_out_at = now() WHERE id = $1", [stay]);
    assert.equal((await one("SELECT count(*)::int n FROM guest_sessions WHERE stay_id = $1 AND revoked_at IS NULL", [stay])).n, 0);
    assert.equal((await one("SELECT count(*)::int n FROM stay_access_codes WHERE stay_id = $1 AND revoked_at IS NULL", [stay])).n, 0);
    await checkIn(second.line); // room is free for the next guest
    ids.stayRoom = ids.a.rooms[0];
});

test("food orders move only forward, and line totals are calculated by the database", async () => {
    const stay = (await one("SELECT id, room_id FROM stays WHERE status = 'in_house' LIMIT 1"));
    const category = (await one("INSERT INTO menu_categories (name) VALUES ('Test Menu') RETURNING id")).id;
    const item = (await one("INSERT INTO menu_items (category_id, name, price_paise, food_type) VALUES ($1, 'Test Dish', 12000, 'veg') RETURNING id", [category])).id;
    await fails(q(
        "INSERT INTO food_orders (order_number, stay_id, room_id, subtotal_paise, total_paise, idempotency_key) VALUES ('X', $1, $2, 1, 1, 'k0')",
        [stay.id, stay.room_id]), "23514", "order with nobody placing it");
    const order = (await one(
        "INSERT INTO food_orders (order_number, stay_id, room_id, placed_by_staff_id, subtotal_paise, total_paise, idempotency_key) VALUES ('RS-T-001', $1, $2, $3, 24000, 24000, 'k1') RETURNING id",
        [stay.id, stay.room_id, staffId])).id;
    const line = await one(
        "INSERT INTO food_order_items (food_order_id, menu_item_id, item_name, unit_price_paise, quantity) VALUES ($1, $2, 'Test Dish', 12000, 2) RETURNING line_total_paise",
        [order, item]);
    assert.equal(Number(line.line_total_paise), 24000);
    const move = (status, extra = "") => q(`UPDATE food_orders SET status = '${status}'${extra} WHERE id = $1`, [order]);
    await fails(move("ready"), "AK005", "skipping a step");
    await move("preparing");
    await move("ready");
    await move("out_for_delivery");
    await fails(move("delivered"), "23514", "delivered without a time");
    await move("delivered", ", delivered_at = now()");
    await fails(move("preparing"), "AK005", "going backwards");
    await fails(q(
        "INSERT INTO food_orders (order_number, stay_id, room_id, placed_by_staff_id, subtotal_paise, total_paise, idempotency_key) VALUES ('RS-T-002', $1, $2, $3, 1, 1, 'k1')",
        [stay.id, stay.room_id, staffId]), "23505", "double tap");
});

test("document numbers have no gaps", async () => {
    const client = await pool.connect();
    await client.query("BEGIN");
    assert.equal(Number((await client.query("SELECT next_document_number('invoice', 'T') n")).rows[0].n), 1);
    await client.query("ROLLBACK");
    client.release();
    const numbers = await Promise.all(Array.from({ length: 8 }, () => one("SELECT next_document_number('invoice', 'T') n")));
    assert.deepEqual(numbers.map((r) => Number(r.n)).sort((x, y) => x - y), [1, 2, 3, 4, 5, 6, 7, 8]);
});

test("bad data is refused", async () => {
    await fails(q("INSERT INTO room_types (slug, name, is_bookable_online) VALUES ('no-price', 'No Price', true)"), "23514", "bookable without price");
    await fails(q("INSERT INTO guests (full_name, phone) VALUES ('X', 'abc')"), "23514", "bad phone");
    const tax = (from, to) => q("INSERT INTO tax_rules (name, applies_to, min_amount_paise, max_amount_paise, rate_percent, effective_from) VALUES ('T', 'room', $1, $2, 1, '2027-01-01')", [from, to]);
    await tax(0, 100000);
    await tax(100001, null);
    await fails(tax(90000, 110000), "23P01", "overlapping tax");
    const event = () => q("INSERT INTO payment_webhook_events (provider, event_id, event_type, payload) VALUES ('p', 'evt_1', 't', '{}')");
    await event();
    await fails(event(), "23505", "duplicate webhook");
    const qr = (code) => q("INSERT INTO room_qr_codes (room_id, public_code, created_by) VALUES ($1, $2, $3)", [ids.a.rooms[0], code, staffId]);
    await qr("a".repeat(22));
    await fails(qr("b".repeat(22)), "23505", "two live stickers");
    await fails(q("INSERT INTO popups (title, button_url, starts_at, ends_at) VALUES ('t', 'javascript:alert(1)', now(), now() + interval '1 day')"), "23514", "unsafe link");
});

test("the bill, balance and room status are calculated correctly", async () => {
    const { booking, line } = await book(ids.c.id, "2027-10-01", "2027-10-03");
    await q("INSERT INTO booking_room_nights (booking_room_id, stay_date, rate_paise, tax_percent, tax_paise) VALUES ($1, '2027-10-01', 200000, 10, 20000), ($1, '2027-10-02', 200000, 10, 20000)", [line]);
    await q("INSERT INTO folio_charges (booking_id, charge_type, description, unit_amount_paise, created_by) VALUES ($1, 'service', 'Laundry', 5000, $2)", [booking, staffId]);
    await q("INSERT INTO payments (booking_id, amount_paise, method, status, idempotency_key, paid_at) VALUES ($1, 100000, 'upi', 'succeeded', 'bill-1', now())", [booking]);
    const summary = await one("SELECT * FROM v_booking_summary WHERE booking_id = $1", [booking]);
    assert.equal(Number(summary.bill_paise), 445000);
    assert.equal(Number(summary.balance_paise), 345000);
    await q("UPDATE bookings SET status = 'cancelled', cancelled_at = now() WHERE id = $1", [booking]);
    const cancelled = await one("SELECT * FROM v_booking_summary WHERE booking_id = $1", [booking]);
    assert.equal(Number(cancelled.balance_paise), -95000); // money the hotel still holds beyond the laundry
    const statuses = (await q("SELECT room_number, status FROM v_room_status ORDER BY room_number")).rows;
    assert.equal(statuses.find((r) => r.room_number === "101").status, "occupied");
    assert.equal(statuses.find((r) => r.room_number === "301").status, "available");
});

test("updated_at is set by the database", async () => {
    const before = await one("SELECT updated_at FROM guests WHERE id = $1", [guestId]);
    await q("UPDATE guests SET notes = 'changed' WHERE id = $1", [guestId]);
    const after = await one("SELECT updated_at FROM guests WHERE id = $1", [guestId]);
    assert.ok(after.updated_at > before.updated_at);
});

test("ending a booking, removing a room or checking out early lets go of the physical room", async () => {
    const type = await roomType("Test E", ["501"]);
    const room = type.rooms[0];
    const day = async (offset) => (await one("SELECT (hotel_today() + $1::int)::text AS d", [offset])).d;
    const live = async (lineId) => (await one(
        "SELECT count(*)::int n FROM room_allocations WHERE booking_room_id = $1 AND released_at IS NULL", [lineId])).n;

    // cancelled booking
    const cancelled = await book(type.id, "2027-11-01", "2027-11-03");
    await assign(room, cancelled.line, "2027-11-01", "2027-11-03");
    await q("UPDATE bookings SET status = 'cancelled', cancelled_at = now() WHERE id = $1", [cancelled.booking]);
    assert.equal(await live(cancelled.line), 0);

    // one room removed from a booking
    const removed = await book(type.id, "2027-11-01", "2027-11-03");
    await assign(room, removed.line, "2027-11-01", "2027-11-03");
    await q("UPDATE booking_rooms SET cancelled_at = now() WHERE id = $1", [removed.line]);
    assert.equal(await live(removed.line), 0);

    // a guest in the room blocks cancellation, and an early checkout frees the remaining nights
    const stayed = await book(type.id, await day(-2), await day(3), "checked_in");
    await assign(room, stayed.line, await day(-2), await day(3));
    const stay = (await one("INSERT INTO stays (booking_room_id, room_id, checked_in_by) VALUES ($1, $2, $3) RETURNING id",
        [stayed.line, room, staffId])).id;
    await fails(q("UPDATE bookings SET status = 'cancelled', cancelled_at = now() WHERE id = $1", [stayed.booking]), "AK006", "cancel with guest in room");
    await fails(q("UPDATE booking_rooms SET cancelled_at = now() WHERE id = $1", [stayed.line]), "AK006", "remove room with guest in it");
    await q("UPDATE stays SET status = 'checked_out', checked_out_at = now() WHERE id = $1", [stay]);
    const left = await one("SELECT end_date::text AS end_date, released_at FROM room_allocations WHERE booking_room_id = $1", [stayed.line]);
    assert.equal(left.end_date, await day(0));
    assert.equal(left.released_at, null);
    const next = await book(type.id, await day(0), await day(2));
    await assign(room, next.line, await day(0), await day(2));
});

test("a guest who has overstayed still takes a room tonight, one leaving today does not", async () => {
    const type = await roomType("Test D", ["401", "402"]);
    const day = async (offset) => (await one("SELECT (hotel_today() + $1::int)::text AS d", [offset])).d;
    const today = await day(0);
    const tomorrow = await day(1);
    const over = await book(type.id, await day(-3), await day(-1));
    const leaving = await book(type.id, await day(-2), today);
    for (const [line, room] of [[over.line, type.rooms[0]], [leaving.line, type.rooms[1]]]) {
        await q("INSERT INTO stays (booking_room_id, room_id, checked_in_by) VALUES ($1, $2, $3)", [line, room, staffId]);
    }
    assert.deepEqual(await free(type.id, today, tomorrow), [1]);
});
