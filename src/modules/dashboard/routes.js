const express = require("express");
const { staffSummary } = require("./service");
const { listActivity } = require("../audit/service");

// The admin home. Everybody sees their own details, the rest depends on permissions
function pages(db) {
    const router = express.Router();
    router.get("/", async (req, res) => {
        const { permissions } = req.staff;
        res.render("admin/home", {
            title: "Home",
            summary: permissions.has("staff.view") ? await staffSummary(db) : null,
            activity: permissions.has("audit.view") ? await listActivity(db, { limit: 8 }) : null,
        });
    });
    return router;
}

module.exports = { pages };
