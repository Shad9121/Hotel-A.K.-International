const express = require("express");
const { z } = require("zod");
const { listActivity } = require("./service");
const { requirePermission } = require("../../middleware/auth");
const { actionLabels } = require("../../shared/format");
const { id, page, optionalFilter } = require("../../shared/validate");

const filterSchema = z.object({
    staffId: optionalFilter(id),
    action: optionalFilter(z.enum(Object.keys(actionLabels))),
    page,
});

function pages(db) {
    const router = express.Router();
    router.get("/", requirePermission("audit.view"), async (req, res) => {
        const filters = filterSchema.parse(req.query);
        res.render("admin/activity", { title: "Activity", filters, actionLabels, result: await listActivity(db, filters) });
    });
    return router;
}

function api(db) {
    const router = express.Router();
    router.get("/", requirePermission("audit.view"), async (req, res) => {
        const { rows, ...meta } = await listActivity(db, filterSchema.parse(req.query));
        res.json({ data: rows, meta });
    });
    return router;
}

module.exports = { pages, api };
