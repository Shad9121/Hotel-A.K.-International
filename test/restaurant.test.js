// Restaurant menu, room PINs and food orders. They need TEST_DATABASE_URL and they empty that database.
const { test, describe, before, after } = require("node:test");
const assert = require("node:assert");
const { Client } = require("pg");
const { startServer, testDatabaseUrl } = require("./helpers");
const { migrate } = require("../db/migrate");
const { hashPassword } = require("../src/admin/auth");

const day = (offset) => new Date(Date.now() + offset * 86400000).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const PIN_SECRET = "test-only-secret-that-is-long-enough-000";
// The smallest thing the server accepts as a JPEG
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
let keys = 0;
const newKey = () => String(++keys).padStart(32, "0");

test("without a database the menu page still answers", async () => {
    const server = await startServer();
    const res = await fetch(`${server.base}/restaurant`);
    assert.strictEqual(res.status, 200);
    assert.match(await res.text(), /menu cannot be shown right now/);
    assert.strictEqual((await fetch(`${server.base}/restaurant/me`)).status, 503);
    server.stop();
});

test("a database that does not answer does not stop the server", async () => {
    const server = await startServer({ DATABASE_URL: "postgresql://nobody:x@127.0.0.1:1/none_test", PIN_SECRET });
    const res = await fetch(`${server.base}/restaurant`);
    assert.strictEqual(res.status, 503);
    assert.match(await res.text(), /menu cannot be shown right now/);
    const order = await fetch(`${server.base}/restaurant/me`, { headers: { cookie: `ak_guest=${"a".repeat(64)}` } });
    assert.strictEqual(order.status, 500);
    assert.doesNotMatch(await order.text(), /ECONNREFUSED|postgres/);
    assert.strictEqual((await fetch(`${server.base}/`)).status, 200);
    server.stop();
});

describe("restaurant", { skip: !testDatabaseUrl() && "set TEST_DATABASE_URL to run" }, () => {
    let server, db, admin;
    const rooms = {};
    const guests = {};
    const dishes = {};

    const get = (url, cookie = admin) => fetch(server.base + url, { redirect: "manual", headers: { cookie: cookie || "" } });
    const form = (url, data = {}, headers = {}) => {
        const body = new URLSearchParams();
        for (const [name, value] of Object.entries(data)) [value].flat().forEach((item) => body.append(name, item));
        return fetch(server.base + url, { method: "POST", redirect: "manual", body, headers: { cookie: admin || "", ...headers } });
    };
    const send = (url, data, cookie = "", headers = {}) => fetch(server.base + url, {
        method: "POST", body: typeof data === "string" ? data : JSON.stringify(data),
        headers: { "Content-Type": "application/json", cookie, ...headers },
    });
    const one = async (sql, params) => (await db.query(sql, params)).rows[0];
    const html = async (url, cookie) => (await get(url, cookie)).text();
    const where = async (res) => (await res).headers.get("location");

    async function addDish(name, price, categories = ["1"], extra = {}) {
        const res = await form("/admin/restaurant/dishes", { name, price, veg: "1", description: "", category: categories, ...extra }, { accept: "application/json" });
        assert.strictEqual(res.status, 200, await res.clone().text());
        return (await res.json()).id;
    }
    async function bookAndCheckIn(name, roomId) {
        await form("/admin/bookings", { guest_name: name, phone: "90000 00000", room_id: String(roomId), check_in: day(0), check_out: day(2), adults: "1", children: "0" });
        const { id } = await one("SELECT max(id)::int AS id FROM bookings");
        const location = await where(form(`/admin/bookings/${id}/check-in`));
        assert.match(location, /checkedIn/);
        const shown = (await html(location)).match(/Food PIN for [^<]*<strong class="pinbox">(\d{6})<\/strong>/);
        return { id, name, pin: shown[1] };
    }
    async function signIn(pin) {
        const res = await send("/restaurant/pin", { pin });
        return { res, cookie: (res.headers.get("set-cookie") || "").split(";")[0] };
    }
    const order = (cookie, items, key = newKey()) => send("/restaurant/orders", { items, key }, cookie);
    const move = (id, from, to) => form(`/admin/food-orders/${id}/status`, { from, to });

    before(async () => {
        await migrate(testDatabaseUrl());
        db = new Client({ connectionString: testDatabaseUrl() });
        await db.connect();
        await db.query(`TRUNCATE food_order_history, food_order_items, food_orders, guest_sessions, guest_pins, restaurant_dishes,
            bookings, online_bookings, rooms, admin_sessions, admins RESTART IDENTITY CASCADE`);
        await db.query("DELETE FROM restaurant_categories WHERE name NOT IN ('Breakfast','Lunch','Dinner','Snacks','Beverages','Desserts')");
        await db.query("INSERT INTO admins (username, password_hash) VALUES ('owner', $1)", [await hashPassword("a-test-password")]);
        server = await startServer({ DATABASE_URL: testDatabaseUrl(), PIN_SECRET });
        const res = await fetch(`${server.base}/admin/login`, { method: "POST", redirect: "manual", body: new URLSearchParams({ username: "owner", password: "a-test-password" }) });
        admin = res.headers.get("set-cookie").split(";")[0];
        for (const number of ["101", "102"]) {
            await form("/admin/rooms", { number, type: "deluxe" });
            rooms[number] = (await one("SELECT id FROM rooms WHERE number = $1", [number])).id;
        }
    });
    after(async () => {
        server.stop();
        await db.end();
    });

    test("menu management needs the owner's login", async () => {
        for (const url of ["/admin/restaurant", "/admin/food-orders"]) {
            assert.strictEqual(await where(get(url, "")), "/admin/login", url);
        }
        await form("/admin/restaurant/dishes", { name: "Sneaky", price: "1", category: "1" }, { cookie: "" });
        await form("/admin/restaurant/categories", { name: "Sneaky" }, { cookie: "" });
        assert.strictEqual((await one("SELECT count(*)::int AS n FROM restaurant_dishes")).n, 0);
        assert.strictEqual((await one("SELECT count(*)::int AS n FROM restaurant_categories")).n, 6);
    });

    test("a new dish appears on the menu page", async () => {
        assert.match(await html("/restaurant", ""), /menu is being prepared/);
        dishes.paneer = await addDish("Paneer <b>Masala</b>", "260", ["2", "3"]);
        dishes.chai = await addDish("Masala Chai", "30", ["5"]);
        const page = await html("/restaurant", "");
        assert.match(page, /Paneer &lt;b&gt;Masala&lt;\/b&gt;/);
        assert.match(page, /₹260/);
        assert.doesNotMatch(page, /<b>Masala<\/b>/);
        // In two categories, listed twice, the second time marked so "All" shows it once
        assert.strictEqual(page.match(/data-id="1"/g).length, 2);
        assert.strictEqual(page.match(/dish--again/g).length, 1);
    });

    test("wrong dish details are refused", async () => {
        for (const wrong of [{ name: "" }, { price: "0" }, { price: "12.5" }, { price: "-5" }, { price: "100001" }, { category: [] }, { category: "999" }]) {
            const res = await form("/admin/restaurant/dishes", { name: "Test", price: "10", veg: "1", category: "1", ...wrong }, { accept: "application/json" });
            assert.ok([400, 409].includes(res.status), JSON.stringify(wrong));
        }
        const same = await form("/admin/restaurant/dishes", { name: "masala chai", price: "10", category: "1" }, { accept: "application/json" });
        assert.strictEqual(same.status, 409);
        assert.strictEqual((await one("SELECT count(*)::int AS n FROM restaurant_dishes")).n, 2);
        // Without JavaScript the same form shows the mistake on the page
        const page = await form("/admin/restaurant/dishes", { name: "Test", price: "0", category: "1" });
        assert.strictEqual(page.status, 400);
        assert.match(await page.text(), /price must be a whole number/);
    });

    test("a photo must be a real JPEG, and is then shown on the menu", async () => {
        const upload = (body) => fetch(`${server.base}/admin/restaurant/dishes/${dishes.chai}/photo`, {
            method: "POST", headers: { "Content-Type": "image/jpeg", cookie: admin }, body,
        });
        assert.strictEqual((await upload(Buffer.from("<script>alert(1)</script>"))).status, 400);
        assert.strictEqual((await upload(Buffer.alloc(1100000, 0xff))).status, 413);
        assert.strictEqual((await upload(JPEG)).status, 200);
        const address = (await html("/restaurant", "")).match(/\/restaurant\/photo\/\d+\?v=\d+/)[0];
        const photo = await get(address, "");
        assert.strictEqual(photo.headers.get("content-type"), "image/jpeg");
        assert.strictEqual(photo.headers.get("x-content-type-options"), "nosniff");
        assert.deepStrictEqual(Buffer.from(await photo.arrayBuffer()), JPEG);
        assert.strictEqual((await get("/restaurant/photo/999", "")).status, 404);
    });

    test("a changed price shows on the menu", async () => {
        await form(`/admin/restaurant/dishes/${dishes.paneer}`, { name: "Paneer Masala", price: "280", veg: "1", category: ["2", "3"] });
        const page = await html("/restaurant", "");
        assert.match(page, /₹280/);
        assert.doesNotMatch(page, /₹260/);
    });

    test("check-in makes a PIN that is not stored as readable text", async () => {
        guests.first = await bookAndCheckIn("Asha Rao", rooms["101"]);
        guests.second = await bookAndCheckIn("Vikram Das", rooms["102"]);
        assert.notStrictEqual(guests.first.pin, guests.second.pin);
        const stored = await one("SELECT pin_hash, pin_sealed FROM guest_pins WHERE booking_id = $1", [guests.first.id]);
        assert.ok(!stored.pin_sealed.includes(guests.first.pin) && stored.pin_hash.length === 64);
        const list = await html("/admin/bookings");
        assert.ok(list.includes(guests.first.pin) && list.includes("wa.me/919000000000"));
        // Never on a public page
        const menu = await html("/restaurant", "");
        assert.ok(!menu.includes(guests.first.pin));
    });

    test("an order needs a correct PIN", async () => {
        const items = [{ id: dishes.chai, qty: 1, price: 30 }];
        assert.strictEqual((await order("", items)).status, 401);
        assert.strictEqual((await order(`ak_guest=${"f".repeat(64)}`, items)).status, 401);
        assert.strictEqual((await get("/restaurant/me", "")).status, 401);
        const { res, cookie } = await signIn(guests.first.pin);
        assert.strictEqual(res.status, 200);
        assert.match(res.headers.get("set-cookie"), /HttpOnly/);
        assert.match(res.headers.get("set-cookie"), /SameSite=Strict/);
        const body = await res.json();
        assert.deepStrictEqual(body.guest, { name: "Asha Rao", room: "101" });
        assert.ok(!JSON.stringify(body).includes(guests.first.pin));
        guests.first.cookie = cookie;
        guests.second.cookie = (await signIn(guests.second.pin)).cookie;
    });

    test("the server decides the room, the price and the total", async () => {
        const items = [{ id: dishes.paneer, qty: 2, price: 280 }, { id: dishes.chai, qty: 1, price: 30 }];
        const res = await send("/restaurant/orders", { items, key: newKey(), total: 1, room: "999", booking_id: guests.second.id }, guests.first.cookie);
        assert.strictEqual(res.status, 201);
        const made = await res.json();
        guests.first.order = made.order;
        assert.strictEqual(made.orders[0].total, 590);
        const row = await one("SELECT booking_id, room_number, guest_name, total, status FROM food_orders WHERE id = $1", [made.order]);
        assert.deepStrictEqual(row, { booking_id: guests.first.id, room_number: "101", guest_name: "Asha Rao", total: 590, status: "pending" });
        // A price the guest saw that is no longer true is refused, not charged
        const stale = await order(guests.first.cookie, [{ id: dishes.paneer, qty: 1, price: 1 }]);
        assert.strictEqual(stale.status, 409);
        assert.strictEqual((await stale.json()).priceChanged, true);
    });

    test("sending the same order twice saves it once", async () => {
        const key = newKey();
        const items = [{ id: dishes.chai, qty: 2, price: 30 }];
        const [one1, two] = await Promise.all([order(guests.second.cookie, items, key), order(guests.second.cookie, items, key)]);
        const ids = [(await one1.json()).order, (await two.json()).order];
        assert.strictEqual(ids[0], ids[1]);
        guests.second.order = ids[0];
        assert.strictEqual((await one("SELECT count(*)::int AS n FROM food_orders WHERE booking_id = $1", [guests.second.id])).n, 1);
    });

    test("bad orders and requests are refused", async () => {
        const good = { id: dishes.chai, qty: 1, price: 30 };
        for (const items of [[], [{ ...good, qty: 0 }], [{ ...good, qty: 21 }], [{ ...good, qty: 1.5 }], [{ ...good, id: "1 OR 1=1" }], [good, good], [null]]) {
            assert.strictEqual((await order(guests.first.cookie, items)).status, 400, JSON.stringify(items));
        }
        assert.strictEqual((await order(guests.first.cookie, [good], "short")).status, 400);
        assert.strictEqual((await send("/restaurant/orders", "{not json", guests.first.cookie)).status, 400);
        assert.strictEqual((await send("/restaurant/orders", { items: [good], key: newKey() }, guests.first.cookie, { origin: "https://example.com" })).status, 403);
    });

    test("a finished or hidden dish cannot be ordered", async () => {
        const items = [{ id: dishes.chai, qty: 1, price: 30 }];
        for (const what of ["available", "shown"]) {
            await form(`/admin/restaurant/dishes/${dishes.chai}/switch`, { what, to: "false" });
            const res = await order(guests.first.cookie, items);
            assert.strictEqual(res.status, 409, what);
            assert.deepStrictEqual((await res.json()).unavailable, [dishes.chai]);
            const page = await html("/restaurant", "");
            assert.strictEqual(page.includes("Not available today"), what === "available");
            assert.strictEqual(page.includes("Masala Chai"), what === "available");
            await form(`/admin/restaurant/dishes/${dishes.chai}/switch`, { what, to: "true" });
        }
    });

    test("the order reaches the admin panel and can be searched", async () => {
        const page = await html("/admin/food-orders");
        assert.match(page, new RegExp(`Order #${guests.first.order}`));
        assert.match(page, /Asha Rao/);
        assert.match(page, /Room 101/);
        const latest = await (await get(`/admin/latest?order=${guests.first.order}`)).json();
        assert.deepStrictEqual(latest.orders, [{ room: "102", total: 60 }]);
        const found = async (query) => (await html(`/admin/food-orders?${query}`)).match(/<strong>(\d+) orders? found/)[1];
        assert.strictEqual(await found(`q=${guests.first.order}`), "1");
        assert.strictEqual(await found("q=asha"), "1");
        assert.strictEqual(await found("q=%25"), "0");
        assert.strictEqual(await found("room=102"), "1");
        assert.strictEqual(await found("status=pending"), "2");
        assert.strictEqual(await found(`date=${day(0)}`), "2");
        assert.strictEqual(await found(`date=${day(-3)}`), "0");
        assert.strictEqual(await found("status=nonsense&date=2027-99-99"), "2");
    });

    test("status moves one step at a time and the guest sees it", async () => {
        const id = guests.first.order;
        const status = async () => (await (await get("/restaurant/me", guests.first.cookie)).json()).orders.find((o) => o.id === id).status;
        assert.match(await where(move(id, "pending", "delivered")), /orderChanged/);
        assert.match(await where(move(id, "pending", "nonsense")), /orderChanged/);
        assert.strictEqual(await status(), "pending");
        let from = "pending";
        for (const to of ["accepted", "preparing", "ready", "out_for_delivery", "delivered"]) {
            assert.doesNotMatch(await where(move(id, from, to)), /orderChanged/, to);
            assert.strictEqual(await status(), to);
            from = to;
        }
        assert.match(await where(move(id, "delivered", "cancelled")), /orderChanged/);
        assert.strictEqual((await one("SELECT count(*)::int AS n FROM food_order_history WHERE order_id = $1", [id])).n, 6);
    });

    test("a guest sees only their own orders", async () => {
        const mine = (await (await get("/restaurant/me", guests.second.cookie)).json()).orders;
        assert.deepStrictEqual(mine.map((o) => o.id), [guests.second.order]);
        const theirs = (await (await get("/restaurant/me", guests.first.cookie)).json()).orders;
        assert.ok(!theirs.some((o) => o.id === guests.second.order));
    });

    test("old orders keep their price, even after the dish is deleted", async () => {
        await form(`/admin/restaurant/dishes/${dishes.paneer}`, { name: "Paneer Royale", price: "999", veg: "1", category: "2" });
        await form(`/admin/restaurant/dishes/${dishes.paneer}/delete`);
        assert.doesNotMatch(await html("/restaurant", ""), /Paneer/);
        const item = await one("SELECT dish_name, unit_price, quantity FROM food_order_items WHERE order_id = $1 AND dish_id = $2", [guests.first.order, dishes.paneer]);
        assert.deepStrictEqual(item, { dish_name: "Paneer Masala", unit_price: 280, quantity: 2 });
        assert.match(await html("/admin/food-orders"), /2 × Paneer Masala @ ₹280/);
        // A dish that was never ordered is really erased
        const unused = await addDish("Never Ordered", "10");
        await form(`/admin/restaurant/dishes/${unused}/delete`);
        assert.strictEqual(await one("SELECT 1 FROM restaurant_dishes WHERE id = $1", [unused]), undefined);
    });

    test("a category with a dish cannot be deleted", async () => {
        assert.match(await where(form("/admin/restaurant/categories", { name: "Specials" })), /categoryAdded/);
        assert.match(await where(form("/admin/restaurant/categories", { name: "specials" })), /categoryExists/);
        const { id } = await one("SELECT id FROM restaurant_categories WHERE name = 'Specials'");
        assert.match(await where(form(`/admin/restaurant/categories/${id}`, { name: "Chef specials" })), /categorySaved/);
        assert.match(await where(form("/admin/restaurant/categories/5/delete")), /categoryUsed/);
        assert.match(await where(form(`/admin/restaurant/categories/${id}/delete`)), /categoryDeleted/);
    });

    test("the bookings list shows the food bill, without rejected orders", async () => {
        const res = await order(guests.first.cookie, [{ id: dishes.chai, qty: 1, price: 30 }]);
        await move((await res.json()).order, "pending", "rejected");
        const list = await html("/admin/bookings");
        assert.match(list, /Food ₹590/);
        assert.match(list, /Collect the food bill of ₹590/);
    });

    test("check-out ends the PIN and the guest's pass", async () => {
        assert.match(await where(form(`/admin/bookings/${guests.first.id}/check-out`)), /checkedOut/);
        assert.strictEqual((await get("/restaurant/me", guests.first.cookie)).status, 401);
        assert.strictEqual((await order(guests.first.cookie, [{ id: dishes.chai, qty: 1, price: 30 }])).status, 401);
        assert.strictEqual((await signIn(guests.first.pin)).res.status, 401);
        assert.ok(!(await html("/admin/bookings?show=all")).includes(guests.first.pin));
        // The other guest is not affected, and the finished stay's orders are kept
        assert.strictEqual((await get("/restaurant/me", guests.second.cookie)).status, 200);
        assert.ok((await one("SELECT count(*)::int AS n FROM food_orders WHERE booking_id = $1", [guests.first.id])).n > 0);
    });

    test("ordering stops when the check-out date has passed", async () => {
        await db.query("UPDATE bookings SET check_in = $2, check_out = $3 WHERE id = $1", [guests.second.id, day(-5), day(-1)]);
        assert.strictEqual((await get("/restaurant/me", guests.second.cookie)).status, 401);
        await db.query("UPDATE bookings SET check_in = $2, check_out = $3 WHERE id = $1", [guests.second.id, day(-1), day(0)]);
        assert.strictEqual((await get("/restaurant/me", guests.second.cookie)).status, 200);
    });

    test("a guest without a PIN can be given one", async () => {
        await db.query("UPDATE guest_pins SET revoked_at = now() WHERE booking_id = $1", [guests.second.id]);
        assert.match(await html("/admin/bookings"), /Make food PIN/);
        const location = await where(form(`/admin/bookings/${guests.second.id}/pin`));
        assert.match(location, /pinMade/);
        const pin = (await html(location)).match(/class="pinbox">(\d{6})</)[1];
        assert.strictEqual((await signIn(pin)).res.status, 200);
        assert.match(await where(form(`/admin/bookings/${guests.first.id}/pin`)), /changed/);
    });

    test("guessing PINs is stopped", async () => {
        // The check-out test above used one wrong try; restart for a clean count
        server.stop();
        server = await startServer({ DATABASE_URL: testDatabaseUrl(), PIN_SECRET });
        const answers = await Promise.all(Array.from({ length: 12 }, (_, i) => send("/restaurant/pin", { pin: String(900000 + i) })));
        const statuses = answers.map((res) => res.status);
        assert.strictEqual(statuses.filter((status) => status === 401).length, 5);
        assert.strictEqual(statuses.filter((status) => status === 429).length, 7);
        assert.ok(!server.output().includes("90000"));
    });

    test("without PIN_SECRET check-in still works and ordering is off", async () => {
        server.stop();
        server = await startServer({ DATABASE_URL: testDatabaseUrl(), PIN_SECRET: "" });
        await db.query("UPDATE rooms SET condition = 'ready'");
        await form("/admin/bookings", { guest_name: "No Secret", phone: "90000 00000", room_id: String(rooms["101"]), check_in: day(0), check_out: day(1), adults: "1", children: "0" });
        const { id } = await one("SELECT max(id)::int AS id FROM bookings");
        assert.match(await where(form(`/admin/bookings/${id}/check-in`)), /checkedIn/);
        assert.strictEqual((await send("/restaurant/pin", { pin: "123456" })).status, 503);
        const menu = await html("/restaurant", "");
        assert.match(menu, /Masala Chai/);
        assert.doesNotMatch(menu, /restaurant\.js/);
    });
});
