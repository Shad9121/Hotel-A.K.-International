const express = require("express");
const { z } = require("zod");
const staffService = require("./service");
const { createStaffSchema, updateStaffSchema } = require("./validation");
const { listDepartments } = require("../departments/service");
const { listActivity } = require("../audit/service");
const { auditContext, requirePermission } = require("../../middleware/auth");
const { AppError, forbidden, notFound } = require("../../shared/errors");
const { parse, id, page, optionalFilter } = require("../../shared/validate");

const filterSchema = z.object({
    q: optionalFilter(z.string().trim().max(100)),
    status: optionalFilter(z.enum(["active", "inactive", "locked"])),
    roleId: optionalFilter(id),
    departmentId: optionalFilter(id),
    page,
});

// An id that is not a number cannot belong to anybody
function staffId(req) {
    const parsed = id.safeParse(req.params.id);
    if (!parsed.success) {
        throw notFound("Staff member not found.");
    }
    return parsed.data;
}

// A checkbox group arrives as nothing, one value, or a list
const list = (value) => (value === undefined ? [] : [value].flat());
const formValues = (body = {}) => ({
    fullName: body.fullName ?? "",
    email: body.email ?? "",
    phone: body.phone ?? "",
    employeeCode: body.employeeCode ?? "",
    jobTitle: body.jobTitle ?? "",
    departmentId: body.departmentId ?? "",
    joinedOn: body.joinedOn ?? "",
    roleIds: list(body.roleIds),
});

function pages(db) {
    const router = express.Router();
    const view = requirePermission("staff.view");
    const manage = requirePermission("staff.manage");

    // The add and edit form. `person` is null when adding
    async function showForm(req, res, { status = 200, person = null, values = {}, fields = {} } = {}) {
        const departments = (await listDepartments(db))
            .filter((department) => department.isActive || department.id === person?.departmentId);
        res.status(status).render("admin/staff-form", {
            title: person ? `Edit ${person.fullName}` : "Add staff member",
            person,
            values: { ...values, roleIds: list(values.roleIds).map(Number) },
            fields,
            roles: await staffService.rolesFor(db, req.staff),
            departments,
        });
    }

    const showTemporaryPassword = (res, data) => res.render("admin/temp-password", { title: "Temporary password", ...data });

    router.get("/", view, async (req, res) => {
        const filters = filterSchema.parse(req.query);
        res.render("admin/staff-list", {
            title: "Staff",
            filters,
            result: await staffService.listStaff(db, filters),
            roles: await staffService.rolesFor(db, req.staff),
            departments: await listDepartments(db),
        });
    });

    router.get("/new", manage, (req, res) => showForm(req, res));

    router.post("/", manage, async (req, res) => {
        const values = formValues(req.body);
        let created;
        try {
            created = await staffService.createStaff(db, req.staff, parse(createStaffSchema, values), auditContext(req));
        } catch (err) {
            if (!(err instanceof AppError) || err.status === 403) {
                throw err;
            }
            return showForm(req, res, { status: err.status, values, fields: err.fields });
        }
        showTemporaryPassword(res, { id: created.id, name: values.fullName, email: values.email, password: created.temporaryPassword, isNew: true });
    });

    router.get("/:id", view, async (req, res) => {
        const person = await staffService.getStaff(db, req.staff, staffId(req));
        res.render("admin/staff-view", {
            title: person.fullName,
            person,
            activity: req.staff.permissions.has("audit.view") ? await listActivity(db, { staffId: person.id, limit: 15 }) : null,
        });
    });

    router.get("/:id/edit", manage, async (req, res) => {
        const person = await staffService.getStaff(db, req.staff, staffId(req));
        if (!person.canManage) {
            throw forbidden("You cannot manage an account that has more access than yours.");
        }
        const values = formValues({
            ...Object.fromEntries(Object.entries(person).map(([key, value]) => [key, value ?? ""])),
            roleIds: person.roles.map((role) => role.id),
        });
        await showForm(req, res, { person, values });
    });

    router.post("/:id", manage, async (req, res) => {
        const person = await staffService.getStaff(db, req.staff, staffId(req));
        const values = formValues(req.body);
        const input = { ...values };
        // Your own roles are shown but cannot be changed, so the form does not send them
        if (person.isSelf) {
            delete input.roleIds;
            values.roleIds = person.roles.map((role) => role.id);
        }
        try {
            await staffService.updateStaff(db, req.staff, person.id, parse(updateStaffSchema, input), auditContext(req));
        } catch (err) {
            if (!(err instanceof AppError) || err.status === 403) {
                throw err;
            }
            return showForm(req, res, { status: err.status, person, values, fields: err.fields });
        }
        res.redirect(303, `/admin/staff/${person.id}?done=saved`);
    });

    router.post("/:id/reset-password", manage, async (req, res) => {
        const target = staffId(req);
        const password = await staffService.resetPassword(db, req.staff, target, auditContext(req));
        const person = await staffService.getStaff(db, req.staff, target);
        showTemporaryPassword(res, { id: target, name: person.fullName, email: person.email, password, isNew: false });
    });

    for (const [action, isActive, done] of [["activate", true, "activated"], ["deactivate", false, "deactivated"]]) {
        router.post(`/:id/${action}`, manage, async (req, res) => {
            const target = staffId(req);
            await staffService.updateStaff(db, req.staff, target, { isActive }, auditContext(req));
            res.redirect(303, `/admin/staff/${target}?done=${done}`);
        });
    }

    router.post("/:id/unlock", manage, async (req, res) => {
        const target = staffId(req);
        await staffService.unlock(db, req.staff, target, auditContext(req));
        res.redirect(303, `/admin/staff/${target}?done=unlocked`);
    });

    return router;
}

function api(db) {
    const router = express.Router();
    const view = requirePermission("staff.view");
    const manage = requirePermission("staff.manage");
    const send = async (req, res, target, status = 200) => {
        const { canManage, isSelf, ...person } = await staffService.getStaff(db, req.staff, target);
        res.status(status).json({ data: person, meta: {} });
    };

    router.get("/", view, async (req, res) => {
        const { rows, ...meta } = await staffService.listStaff(db, filterSchema.parse(req.query));
        res.json({ data: rows, meta });
    });

    router.post("/", manage, async (req, res) => {
        const data = parse(createStaffSchema, req.body);
        const created = await staffService.createStaff(db, req.staff, data, auditContext(req));
        res.status(201).json({ data: created, meta: {} });
    });

    router.get("/:id", view, (req, res) => send(req, res, staffId(req)));

    router.patch("/:id", manage, async (req, res) => {
        const target = staffId(req);
        await staffService.updateStaff(db, req.staff, target, parse(updateStaffSchema, req.body), auditContext(req));
        await send(req, res, target);
    });

    router.post("/:id/reset-password", manage, async (req, res) => {
        const temporaryPassword = await staffService.resetPassword(db, req.staff, staffId(req), auditContext(req));
        res.json({ data: { temporaryPassword }, meta: {} });
    });

    router.post("/:id/unlock", manage, async (req, res) => {
        await staffService.unlock(db, req.staff, staffId(req), auditContext(req));
        res.status(204).end();
    });

    return router;
}

module.exports = { pages, api };
