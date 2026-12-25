// Dishes and categories of the Restaurant Menu. Mounted behind the admin login
const express = require("express");
const { pool, transaction } = require("../../db/pool");
const { MAX_PRICE } = require("../prices");
const { categoryList, dishList } = require("../restaurant/service");

const router = express.Router();
const text = (body, name, limit) => (typeof body?.[name] === "string" ? body[name].trim().slice(0, limit) : "");
const isId = (value) => /^\d{1,9}$/.test(value);
const emptyDish = { id: null, name: "", description: "", price: "", veg: true, categories: [], photo: null };

// The dish form asks for JSON, so it can send the photo right after the dish is saved
const wantsJson = (req) => req.get("accept") === "application/json";

async function restaurantPage(req, res, { values, error = "", status = 200 } = {}) {
    const tab = req.query.tab === "categories" ? "categories" : "dishes";
    const dishes = await dishList();
    let form = values || null;
    if (!form && req.query.edit === "new") form = emptyDish;
    else if (!form && typeof req.query.edit === "string") form = dishes.find((dish) => String(dish.id) === req.query.edit) || null;
    res.status(status).render("admin/restaurant", { page: "restaurant", tab, dishes, categories: await categoryList(), form, error });
}

router.get("/restaurant", (req, res) => restaurantPage(req, res));

function readDish(body) {
    const sent = Array.isArray(body?.category) ? body.category : [body?.category];
    return {
        name: text(body, "name", 60),
        description: text(body, "description", 200),
        price: text(body, "price", 7),
        veg: text(body, "veg", 1) !== "0",
        categories: [...new Set(sent.filter((id) => typeof id === "string" && isId(id)).map(Number))],
    };
}

function problem(dish) {
    if (!dish.name) return "Enter the dish name.";
    if (!/^\d{1,6}$/.test(dish.price) || Number(dish.price) < 1 || Number(dish.price) > MAX_PRICE) {
        return `The price must be a whole number from 1 to ${MAX_PRICE}.`;
    }
    if (!dish.categories.length) return "Choose at least one category.";
    return "";
}

// Adds a dish (no id) or changes one
async function saveDish(req, res) {
    const id = req.params.id;
    if (id !== undefined && !isId(id)) return res.redirect(303, "/admin/restaurant?msg=dishGone");
    const dish = readDish(req.body);
    const fail = async (error, status = 400) => {
        if (wantsJson(req)) return res.status(status).json({ error });
        await restaurantPage(req, res, { values: { ...emptyDish, ...dish, id: id ? Number(id) : null }, error, status });
    };
    const wrong = problem(dish);
    if (wrong) return fail(wrong);

    let saved;
    try {
        saved = await transaction(async (db) => {
            const values = [dish.name, dish.description, dish.price, dish.veg];
            const row = (id === undefined
                ? await db.query("INSERT INTO restaurant_dishes (name, description, price, veg) VALUES ($1, $2, $3, $4) RETURNING id", values)
                : await db.query(`UPDATE restaurant_dishes SET name = $1, description = $2, price = $3, veg = $4, updated_at = now()
                                  WHERE id = $5 AND removed_at IS NULL RETURNING id`, [...values, id])).rows[0];
            if (!row) return null;
            await db.query("DELETE FROM restaurant_dish_categories WHERE dish_id = $1", [row.id]);
            await db.query("INSERT INTO restaurant_dish_categories (dish_id, category_id) SELECT $1, unnest($2::int[])", [row.id, dish.categories]);
            return row.id;
        });
    } catch (err) {
        // 23505: the name is taken. 23503: a category was deleted while the form was open
        if (err.code === "23505") return fail("A dish with this name already exists.", 409);
        if (err.code === "23503") return fail("A category was just deleted. Reload the page and choose again.", 409);
        throw err;
    }
    if (!saved) {
        return wantsJson(req) ? res.status(404).json({ error: "This dish was deleted." }) : res.redirect(303, "/admin/restaurant?msg=dishGone");
    }
    if (wantsJson(req)) return res.json({ id: saved });
    res.redirect(303, "/admin/restaurant?msg=dishSaved");
}

router.post("/restaurant/dishes", saveDish);
router.post("/restaurant/dishes/:id", saveDish);

// The browser sends the photo itself as the request body, already made smaller and saved as JPEG
router.post("/restaurant/dishes/:id/photo", express.raw({ type: "image/jpeg", limit: "1mb" }), async (req, res) => {
    // Every JPEG file starts with these three bytes
    if (!isId(req.params.id) || !Buffer.isBuffer(req.body) || req.body.subarray(0, 3).toString("hex") !== "ffd8ff") {
        return res.status(400).json({ error: "This file is not a photo that can be used." });
    }
    const added = await pool.query(
        `INSERT INTO restaurant_dish_images (dish_id, image) SELECT id, $2 FROM restaurant_dishes WHERE id = $1 AND removed_at IS NULL
         ON CONFLICT (dish_id) DO UPDATE SET image = EXCLUDED.image, updated_at = now()`, [req.params.id, req.body]);
    if (!added.rowCount) return res.status(404).json({ error: "This dish was deleted." });
    res.json({ ok: true });
});

// "Available today" and "Shown on the website"
router.post("/restaurant/dishes/:id/switch", async (req, res) => {
    const column = { available: "available", shown: "shown" }[req.body?.what];
    if (column && isId(req.params.id)) {
        await pool.query(`UPDATE restaurant_dishes SET ${column} = $2, updated_at = now() WHERE id = $1 AND removed_at IS NULL`,
            [req.params.id, req.body.to === "true"]);
    }
    res.redirect(303, "/admin/restaurant");
});

router.post("/restaurant/dishes/:id/delete", async (req, res) => {
    if (!isId(req.params.id)) return res.redirect(303, "/admin/restaurant?msg=dishGone");
    const done = await transaction(async (db) => {
        // Locked, so an order for this dish cannot arrive halfway through
        const found = await db.query("SELECT 1 FROM restaurant_dishes WHERE id = $1 AND removed_at IS NULL FOR UPDATE", [req.params.id]);
        if (!found.rowCount) return false;
        const ordered = await db.query("SELECT 1 FROM food_order_items WHERE dish_id = $1 LIMIT 1", [req.params.id]);
        if (!ordered.rowCount) {
            await db.query("DELETE FROM restaurant_dishes WHERE id = $1", [req.params.id]);
            return true;
        }
        // It is on an old bill: hide it for good, and keep the row
        await db.query("UPDATE restaurant_dishes SET removed_at = now(), shown = false, available = false WHERE id = $1", [req.params.id]);
        await db.query("DELETE FROM restaurant_dish_categories WHERE dish_id = $1", [req.params.id]);
        await db.query("DELETE FROM restaurant_dish_images WHERE dish_id = $1", [req.params.id]);
        return true;
    });
    res.redirect(303, `/admin/restaurant?msg=${done ? "dishDeleted" : "dishGone"}`);
});

const categoriesTab = (res, message) => res.redirect(303, `/admin/restaurant?tab=categories&msg=${message}`);

router.post("/restaurant/categories", async (req, res) => {
    const name = text(req.body, "name", 30);
    if (!name) return categoriesTab(res, "categoryInvalid");
    try {
        await pool.query("INSERT INTO restaurant_categories (name, sort_order) SELECT $1, coalesce(max(sort_order), 0) + 1 FROM restaurant_categories", [name]);
    } catch (err) {
        if (err.code !== "23505") throw err;
        return categoriesTab(res, "categoryExists");
    }
    categoriesTab(res, "categoryAdded");
});

router.post("/restaurant/categories/:id", async (req, res) => {
    const name = text(req.body, "name", 30);
    if (!name || !isId(req.params.id)) return categoriesTab(res, "categoryInvalid");
    try {
        await pool.query("UPDATE restaurant_categories SET name = $2 WHERE id = $1", [req.params.id, name]);
    } catch (err) {
        if (err.code !== "23505") throw err;
        return categoriesTab(res, "categoryExists");
    }
    categoriesTab(res, "categorySaved");
});

router.post("/restaurant/categories/:id/delete", async (req, res) => {
    if (!isId(req.params.id)) return categoriesTab(res, "categoryInvalid");
    try {
        await pool.query("DELETE FROM restaurant_categories WHERE id = $1", [req.params.id]);
    } catch (err) {
        // 23001 and 23503: dishes still point to this category
        if (err.code !== "23001" && err.code !== "23503") throw err;
        return categoriesTab(res, "categoryUsed");
    }
    categoriesTab(res, "categoryDeleted");
});

module.exports = router;
