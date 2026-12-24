const { and, asc, eq, inArray, sql } = require("drizzle-orm");
const { roles, permissions, rolePermissions } = require("../../db/schema/staff");
const audit = require("../audit/service");
const { rolesFor, lockAccessChanges, assertAdminRemains } = require("../staff/service");
const { invalid, forbidden, notFound } = require("../../shared/errors");

// Always has every permission. If it could be reduced, the permissions taken from it
// could never be given to anyone again
const LOCKED_ROLE = "super_admin";

const listPermissions = (db) => db.select().from(permissions).orderBy(asc(permissions.id));

async function listRoles(db, actor) {
    const { rows: counts } = await db.execute(sql`select role_id, count(*)::int as total from staff_user_roles group by role_id`);
    const staffCounts = new Map(counts.map((row) => [Number(row.role_id), row.total]));
    return (await rolesFor(db, actor)).map((role) => ({
        ...role,
        staffCount: staffCounts.get(role.id) ?? 0,
        locked: role.code === LOCKED_ROLE,
    }));
}

async function getRole(db, actor, id) {
    const role = (await listRoles(db, actor)).find((entry) => entry.id === id);
    if (!role) {
        throw notFound("Role not found.");
    }
    return role;
}

function setRolePermissions(db, actor, roleId, codes, context) {
    return db.transaction(async (tx) => {
        await lockAccessChanges(tx);
        const role = await getRole(tx, actor, roleId);
        if (role.locked) {
            throw forbidden("The Super Admin role always has every permission.");
        }
        const all = await listPermissions(tx);
        const wanted = new Set(codes);
        if ([...wanted].some((code) => !all.some((permission) => permission.code === code))) {
            throw invalid({ permissions: "Choose permissions from the list." });
        }
        const current = new Set(role.permissions);
        const held = (code) => actor.permissions.has(code);
        if ([...wanted].some((code) => !held(code) && !current.has(code))) {
            throw forbidden("You cannot give a permission that you do not have yourself.");
        }
        // Permissions the actor does not have stay exactly as they are
        for (const code of current) {
            if (!held(code)) {
                wanted.add(code);
            }
        }
        const added = [...wanted].filter((code) => !current.has(code));
        const removed = [...current].filter((code) => !wanted.has(code));
        if (!added.length && !removed.length) {
            return;
        }
        const idsOf = (list) => all.filter((permission) => list.includes(permission.code)).map((permission) => permission.id);
        if (removed.length) {
            await tx.delete(rolePermissions).where(and(
                eq(rolePermissions.roleId, roleId),
                inArray(rolePermissions.permissionId, idsOf(removed)),
            ));
        }
        if (added.length) {
            await tx.insert(rolePermissions).values(idsOf(added).map((permissionId) => ({ roleId, permissionId })));
        }
        await assertAdminRemains(tx);
        await audit.record(tx, context, {
            action: "role.permissions_changed",
            entityType: "role",
            entityId: roleId,
            changes: { role: role.code, added, removed },
        });
    });
}

module.exports = { listRoles, getRole, listPermissions, setRolePermissions };
