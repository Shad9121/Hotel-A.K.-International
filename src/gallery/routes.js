// The public Gallery page, and the photos uploaded from the admin panel
const express = require("express");
const { pool } = require("../../db/pool");
const { websitePhotos } = require("./service");

const router = express.Router();

router.get("/", async (req, res) => res.render("gallery", { title: "Gallery", page: "gallery", photos: await websitePhotos() }));

router.get("/photo/:id", async (req, res, next) => {
    const found = pool && /^\d{1,9}$/.test(req.params.id)
        && (await pool.query("SELECT image FROM gallery_photos WHERE id = $1 AND image IS NOT NULL", [req.params.id])).rows[0];
    if (!found) return next();
    res.set({ "Cache-Control": "public, max-age=86400", "X-Content-Type-Options": "nosniff" }).type("image/jpeg").send(found.image);
});

module.exports = router;
