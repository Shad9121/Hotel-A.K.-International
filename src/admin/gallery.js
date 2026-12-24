// Adding and removing Gallery photos. Mounted behind the admin login
const express = require("express");
const { pool } = require("../../db/pool");
const { MAX_PHOTOS, listPhotos } = require("../gallery/service");

const router = express.Router();
const usualCategories = ["Hotel", "Rooms", "Dining", "Meetings"];

router.get("/gallery", async (req, res) => {
    const photos = await listPhotos();
    res.render("admin/gallery", {
        page: "gallery",
        photos,
        categories: [...new Set([...usualCategories, ...photos.map((photo) => photo.category)])],
    });
});

// The browser sends the photo itself as the request body, already made smaller and saved as JPEG
router.post("/gallery", express.raw({ type: "image/jpeg", limit: "2mb" }), async (req, res) => {
    const value = (name) => (typeof req.query[name] === "string" ? req.query[name].trim() : "");
    const caption = value("caption");
    const category = value("category");
    const fail = (error) => res.status(400).json({ error });
    if (!caption || caption.length > 80) return fail("Say what the photo shows, in up to 80 letters.");
    if (!category || category.length > 30) return fail("Choose a category, in up to 30 letters.");
    // Every JPEG file starts with these three bytes
    if (!Buffer.isBuffer(req.body) || req.body.subarray(0, 3).toString("hex") !== "ffd8ff") {
        return fail("This file is not a photo that can be used.");
    }
    // New photos are shown first
    const added = await pool.query(
        `INSERT INTO gallery_photos (caption, category, image, sort_order)
         SELECT $1, $2, $3, coalesce(min(sort_order), 1) - 1 FROM gallery_photos HAVING count(*) < $4`,
        [caption, category, req.body, MAX_PHOTOS]);
    if (!added.rowCount) return fail(`The gallery holds ${MAX_PHOTOS} photos. Remove one first.`);
    res.json({ ok: true });
});

router.post("/gallery/:id/delete", async (req, res) => {
    const removed = /^\d{1,9}$/.test(req.params.id)
        && (await pool.query("DELETE FROM gallery_photos WHERE id = $1", [req.params.id])).rowCount;
    res.redirect(303, `/admin/gallery${removed ? "?msg=photoRemoved" : ""}`);
});

module.exports = router;
