const express = require("express");
const { z } = require("zod");
const departmentService = require("./service");
const { auditContext, requirePermission } = require("../../middleware/auth");
const { AppError, notFound } = require("../../shared/errors");
const { parse, id } = require("../../shared/validate");

const name = z.string({ error: "Enter a department name." }).trim()
    .min(1, "Enter a department name.").max(80, "Keep the name within 80 characters.");
const createSchema = z.object({ name });
const updateSchema = z.object({ name: name.optional(), isActive: z.boolean({ error: "Use true or false." }).optional() });

function departmentId(req) {
    const parsed = id.safeParse(req.params.id);
    if (!parsed.success) {
        throw notFound("Department not found.");
    }
    return parsed.data;
}

function pages(db) {
    const router = express.Router();
    const manage = requirePermission("staff.manage");

    const show = async (res, status = 200, fields = {}) => res.status(status).render("admin/departments", {
        title: "Departments",
        departments: await departmentService.listDepartments(db),
        fields,
    });

    // Runs a change, and shows the list again with the message if the name is not acceptable
    const change = (work) => async (req, res) => {
        try {
            await work(req);
        } catch (err) {
            if (!(err instanceof AppError) || !err.fields.name) {
                throw err;
            }
            return show(res, err.status, err.fields);
        }
        res.redirect(303, "/admin/departments?done=department");
    };

    router.get("/", requirePermission("staff.view"), (req, res) => show(res));

    router.post("/", manage, change((req) =>
        departmentService.createDepartment(db, parse(createSchema, req.body), auditContext(req))));

    router.post("/:id", manage, change((req) => {
        // The rename form sends a name, the on/off button sends isActive
        const { name: newName, isActive } = req.body ?? {};
        const data = isActive === undefined ? { name: newName ?? "" } : { isActive: isActive === "true" };
        return departmentService.updateDepartment(db, departmentId(req), parse(updateSchema, data), auditContext(req));
    }));

    return router;
}

function api(db) {
    const router = express.Router();
    const manage = requirePermission("staff.manage");

    router.get("/", requirePermission("staff.view"), async (req, res) => {
        res.json({ data: await departmentService.listDepartments(db), meta: {} });
    });

    router.post("/", manage, async (req, res) => {
        const created = await departmentService.createDepartment(db, parse(createSchema, req.body), auditContext(req));
        res.status(201).json({ data: { id: created }, meta: {} });
    });

    router.patch("/:id", manage, async (req, res) => {
        await departmentService.updateDepartment(db, departmentId(req), parse(updateSchema, req.body), auditContext(req));
        res.status(204).end();
    });

    return router;
}

module.exports = { pages, api };
