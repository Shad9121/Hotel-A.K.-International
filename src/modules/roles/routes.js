const express = require("express");
const { z } = require("zod");
const roleService = require("./service");
const { auditContext, requirePermission } = require("../../middleware/auth");
const { notFound } = require("../../shared/errors");
const { parse, id } = require("../../shared/validate");

const codes = z.array(z.string().max(60), { error: "Choose permissions from the list." }).max(200);

function roleId(req) {
    const parsed = id.safeParse(req.params.id);
    if (!parsed.success) {
        throw notFound("Role not found.");
    }
    return parsed.data;
}

// "staff.view" and "staff.manage" are shown together under "staff"
function grouped(permissions) {
    const groups = new Map();
    for (const permission of permissions) {
        const [area] = permission.code.split(".");
        groups.set(area, [...(groups.get(area) ?? []), permission]);
    }
    return [...groups];
}

function pages(db) {
    const router = express.Router();
    const view = requirePermission("staff.view", "roles.manage");

    router.get("/", view, async (req, res) => {
        res.render("admin/roles", { title: "Roles", roles: await roleService.listRoles(db, req.staff) });
    });

    router.get("/:id", view, async (req, res) => {
        const role = await roleService.getRole(db, req.staff, roleId(req));
        res.render("admin/role", {
            title: role.name,
            role,
            groups: grouped(await roleService.listPermissions(db)),
            editable: req.staff.permissions.has("roles.manage") && !role.locked,
        });
    });

    router.post("/:id", requirePermission("roles.manage"), async (req, res) => {
        const target = roleId(req);
        const chosen = parse(z.object({ permissions: codes }), { permissions: [req.body?.permissions ?? []].flat() });
        await roleService.setRolePermissions(db, req.staff, target, chosen.permissions, auditContext(req));
        res.redirect(303, `/admin/roles/${target}?done=role`);
    });

    return router;
}

function api(db) {
    const router = express.Router();
    const view = requirePermission("staff.view", "roles.manage");

    router.get("/", view, async (req, res) => {
        res.json({ data: await roleService.listRoles(db, req.staff), meta: {} });
    });

    router.put("/:id/permissions", requirePermission("roles.manage"), async (req, res) => {
        const target = roleId(req);
        const chosen = parse(z.object({ permissions: codes }), req.body);
        await roleService.setRolePermissions(db, req.staff, target, chosen.permissions, auditContext(req));
        res.json({ data: await roleService.getRole(db, req.staff, target), meta: {} });
    });

    return router;
}

module.exports = { pages, api };
