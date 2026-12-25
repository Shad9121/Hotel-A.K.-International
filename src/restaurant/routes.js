// The public Restaurant Menu page, room PIN sign-in and the guest's food orders
const express = require("express");
const hotel = require("../../data/hotel");
const { pool, logError } = require("../../db/pool");
const { sameOrigin } = require("../admin/auth");
const pins = require("./pins");
const service = require("./service");

const router = express.Router();
const WRONG_PIN = "This PIN is not correct or no longer active. Please check it with reception.";
const SIGNED_OUT = "Please enter your room PIN again.";
const OFF = `Ordering online is not available right now. Please call reception on ${hotel.phone}.`;

const page = (res, categories, status = 200) => res.status(status).render("restaurant", {
    title: "Restaurant Menu", page: "restaurant", photoTop: true, styles: "/css/restaurant.css",
    categories, ordering: Boolean(categories && pins.enabled()), maxQuantity: service.MAX_QUANTITY, statuses: service.STATUSES,
});

router.get("/", async (req, res) => {
    // null means the menu could not be read; [] means no dish has been added yet
    res.set("Cache-Control", "no-cache");
    page(res, pool ? await service.menu() : null);
});

router.get("/photo/:id", async (req, res, next) => {
    const found = pool && /^\d{1,9}$/.test(req.params.id)
        && (await pool.query("SELECT image FROM restaurant_dish_images WHERE dish_id = $1", [req.params.id])).rows[0];
    if (!found) return next();
    res.set({ "Cache-Control": "public, max-age=86400", "X-Content-Type-Options": "nosniff" }).type("image/jpeg").send(found.image);
});

// Everything below is personal to one guest
router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (!pool || !pins.enabled()) return res.status(503).json({ error: OFF });
    next();
});
router.use(sameOrigin);
router.use(express.json({ limit: "5kb" }));

const mine = async (guest) => ({
    guest: { name: guest.guest_name, room: guest.room },
    orders: await service.ordersOfBooking(pool, guest.booking_id),
});

router.get("/me", async (req, res) => {
    const guest = await pins.guestOf(pool, req);
    if (!guest) return res.status(401).json({ error: SIGNED_OUT });
    res.json(await mine(guest));
});

router.post("/pin", async (req, res) => {
    const pin = typeof req.body?.pin === "string" ? req.body.pin : "";
    const result = await pins.signIn(pool, req.ip, pin);
    if (result.blocked) {
        return res.status(429).json({ error: `Too many wrong tries. Please wait 15 minutes or call reception on ${hotel.phone}.` });
    }
    if (result.wrong) return res.status(401).json({ error: WRONG_PIN });
    pins.setCookie(res, result.token);
    res.json(await mine(result.guest));
});

router.post("/leave", async (req, res) => {
    await pins.signOut(pool, req, res);
    res.json({ ok: true });
});

router.post("/orders", async (req, res) => {
    const order = service.readOrder(req.body);
    if (!order) return res.status(400).json({ error: "This order could not be read. Refresh the page and try again." });
    const result = await service.placeOrder(req, order);
    if (result.signedOut) return res.status(401).json({ error: SIGNED_OUT });
    if (result.tooMany) return res.status(429).json({ error: "Your earlier orders are still waiting. Please wait for the kitchen, or call reception." });
    if (result.unavailable) return res.status(409).json({ error: "A dish in your cart is not available now.", unavailable: result.unavailable });
    if (result.priceChanged) return res.status(409).json({ error: "A price has just changed. Please check your cart again.", priceChanged: true });
    res.status(201).json({ order: result.order, ...await mine(await pins.guestOf(pool, req)) });
});

router.use((err, req, res, next) => {
    logError("Restaurant page error:", err);
    if (res.headersSent) return next(err);
    const bad = err.status >= 400 && err.status < 500;
    if (req.method === "GET" && req.path === "/") return page(res, null, 503);
    res.status(bad ? err.status : 500).json({ error: bad ? "This request could not be read." : "Something went wrong. Please try again, or call reception." });
});

module.exports = router;
