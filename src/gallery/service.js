// The photos on the Gallery page
const hotel = require("../../data/hotel");
const { findPhoto } = require("../../data/viewHelpers");
const { pool, logError } = require("../../db/pool");

const MAX_PHOTOS = 100;

const listPhotos = async () => (await pool.query(
    "SELECT id, caption, category, file_name FROM gallery_photos ORDER BY sort_order, id")).rows
    .map((row) => ({
        id: row.id,
        caption: row.caption,
        category: row.category,
        name: row.file_name || "",
        url: row.file_name ? findPhoto(row.file_name) : `/gallery/photo/${row.id}`,
    }));

// Without a database (or if it does not answer) the website shows the list kept in data/hotel.js
async function websitePhotos() {
    if (pool) {
        try {
            return await listPhotos();
        } catch (err) {
            logError("Gallery could not be read from the database:", err);
        }
    }
    return hotel.gallery.map((item) => ({ caption: item.caption, category: item.category, name: item.photo, url: findPhoto(item.photo) }));
}

module.exports = { MAX_PHOTOS, listPhotos, websitePhotos };
