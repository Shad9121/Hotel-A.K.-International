// Staff accounts. Every change is checked here, so the admin pages and the API follow the same rules
const { and, asc, count, eq, exists, gt, ilike, inArray, or, sql } = require("drizzle-orm");
const { alias } = require("drizzle-orm/pg-core");
const {
    departments, staffUsers, staffUserRoles, roles, rolePermissions, permissions,
} = require("../../db/schema/staff");
const audit = require("../audit/service");
const { loadAccess, endSessions } = require("../auth/service");
const { hashPassword, randomPassword } = require("../auth/passwords");
const { invalid, forbidden, notFound, conflict, rootError } = require("../../shared/errors");

// Changes to who may do what run one at a time, so two admins cannot remove each other in the same moment
const ACCESS_LOCK = 7402;
const lockAccessChanges = (tx) => tx.execute(sql`select pg_advisory_xact_lock(${ACCESS_LOCK})`);

// After taking access away, somebody must still be able to manage staff and roles
async function assertAdminRemains(tx) {
    const { rows } = await tx.execute(sql`
        select 1 from staff_users u
        where u.is_active and 2 = (
            select count(distinct p.code)
            from staff_user_roles ur
            join role_permissions rp on rp.role_id = ur.role_id
            join permissions p on p.id = rp.permission_id
            where ur.staff_user_id = u.id and p.code in ('staff.manage', 'roles.manage'))
        limit 1`);
    if (!rows.length) {
        throw conflict("LAST_ADMIN", "At least one active person must be able to manage staff and roles.");
    }
}

const holdsAll = (person, codes) => [...codes].every((code) => person.permissions.has(code));

// Nobody may manage an account that has more access than their own
const canManage = (actor, target) => holdsAll(actor, target.permissions);

function assertCanManage(actor, target) {
    if (!canManage(actor, target)) {
        throw forbidden("You cannot manage an account that has more access than yours.");
    }
}

// Every role with its permission codes, and whether the actor is allowed to give it
async function rolesFor(db, actor) {
    const rows = await db.select({ id: roles.id, code: roles.code, name: roles.name, description: roles.description, permission: permissions.code })
        .from(roles)
        .leftJoin(rolePermissions, eq(rolePermissions.roleId, roles.id))
        .leftJoin(permissions, eq(permissions.id, rolePermissions.permissionId))
        .orderBy(roles.id);
    const byId = new Map();
    for (const row of rows) {
        const role = byId.get(row.id) ?? { id: row.id, code: row.code, name: row.name, description: row.description, permissions: [] };
        if (row.permission) {
            role.permissions.push(row.permission);
        }
        byId.set(row.id, role);
    }
    return [...byId.values()].map((role) => ({ ...role, assignable: holdsAll(actor, role.permissions) }));
}

async function chosenRoles(tx, actor, ids) {
    const byId = new Map((await rolesFor(tx, actor)).map((role) => [role.id, role]));
    const chosen = [...new Set(ids)].map((roleId) => byId.get(roleId));
    if (chosen.some((role) => !role)) {
        throw invalid({ roleIds: "Choose roles from the list." });
    }
    if (chosen.some((role) => !role.assignable)) {
        throw forbidden("You cannot give a role that has more access than yours.");
    }
    return chosen;
}

async function assertDepartment(tx, departmentId) {
    const [department] = await tx.select({ isActive: departments.isActive }).from(departments).where(eq(departments.id, departmentId));
    if (!department || !department.isActive) {
        throw invalid({ departmentId: "Choose a department from the list." });
    }
}

// Turns "this value already exists" from the database into a message on the right field
function explainDuplicate(err) {
    const { code, constraint } = rootError(err);
    if (code === "23505" && constraint === "staff_users_email_key") {
        return conflict("EMAIL_TAKEN", "Another account already uses this email.", { email: "Another account already uses this email." });
    }
    if (code === "23505" && constraint === "staff_users_employee_code_key") {
        return conflict("EMPLOYEE_CODE_TAKEN", "This employee code is already used.", { employeeCode: "This employee code is already used." });
    }
    return err;
}

async function targetFor(tx, id) {
    const target = await loadAccess(tx, id);
    if (!target) {
        throw notFound("Staff member not found.");
    }
    return target;
}

function createStaff(db, actor, data, context) {
    return db.transaction(async (tx) => {
        await lockAccessChanges(tx);
        const given = await chosenRoles(tx, actor, data.roleIds);
        if (data.departmentId) {
            await assertDepartment(tx, data.departmentId);
        }
        // Made by the server and shown once. It has to be changed at the first login
        const temporaryPassword = randomPassword();
        const { roleIds, ...profile } = data;
        const [created] = await tx.insert(staffUsers)
            .values({ ...profile, passwordHash: await hashPassword(temporaryPassword), createdBy: actor.id })
            .returning({ id: staffUsers.id })
            .catch((err) => { throw explainDuplicate(err); });
        await tx.insert(staffUserRoles).values(given.map((role) => ({ staffUserId: created.id, roleId: role.id, assignedBy: actor.id })));
        await audit.record(tx, context, {
            action: "staff.created",
            entityType: "staff_user",
            entityId: created.id,
            changes: { roles: given.map((role) => role.code) },
        });
        return { id: created.id, temporaryPassword };
    });
}

const PROFILE_FIELDS = ["fullName", "email", "phone", "employeeCode", "jobTitle", "departmentId", "joinedOn"];

function updateStaff(db, actor, id, data, context) {
    return db.transaction(async (tx) => {
        await lockAccessChanges(tx);
        const target = await targetFor(tx, id);
        assertCanManage(actor, target);
        const [current] = await tx.select().from(staffUsers).where(eq(staffUsers.id, id)).for("update");

        // Profile details. Only the names of changed fields go into the diary, not the values
        const changed = PROFILE_FIELDS.filter((field) => data[field] !== undefined && data[field] !== current[field]);
        if (changed.length) {
            if (changed.includes("departmentId") && data.departmentId) {
                await assertDepartment(tx, data.departmentId);
            }
            await tx.update(staffUsers)
                .set(Object.fromEntries(changed.map((field) => [field, data[field]])))
                .where(eq(staffUsers.id, id))
                .catch((err) => { throw explainDuplicate(err); });
            await audit.record(tx, context, { action: "staff.updated", entityType: "staff_user", entityId: id, changes: { fields: changed } });
        }

        if (data.roleIds) {
            const before = target.roles.map((role) => role.id);
            const after = [...new Set(data.roleIds)];
            const added = after.filter((roleId) => !before.includes(roleId));
            const removed = target.roles.filter((role) => !after.includes(role.id));
            if (added.length || removed.length) {
                if (id === actor.id) {
                    throw forbidden("You cannot change your own roles. Ask another administrator.");
                }
                const given = await chosenRoles(tx, actor, after);
                if (removed.length) {
                    await tx.delete(staffUserRoles).where(and(
                        eq(staffUserRoles.staffUserId, id),
                        inArray(staffUserRoles.roleId, removed.map((role) => role.id)),
                    ));
                }
                if (added.length) {
                    await tx.insert(staffUserRoles).values(added.map((roleId) => ({ staffUserId: id, roleId, assignedBy: actor.id })));
                }
                await audit.record(tx, context, {
                    action: "staff.roles_changed",
                    entityType: "staff_user",
                    entityId: id,
                    changes: {
                        added: given.filter((role) => added.includes(role.id)).map((role) => role.code),
                        removed: removed.map((role) => role.code),
                    },
                });
            }
        }

        if (data.isActive !== undefined && data.isActive !== target.isActive) {
            if (id === actor.id) {
                throw forbidden("You cannot turn off your own account.");
            }
            await tx.update(staffUsers)
                .set({ isActive: data.isActive, failedLoginCount: 0, lockedUntil: null })
                .where(eq(staffUsers.id, id));
            if (!data.isActive) {
                await endSessions(tx, id);
            }
            await audit.record(tx, context, {
                action: data.isActive ? "staff.activated" : "staff.deactivated",
                entityType: "staff_user",
                entityId: id,
            });
        }

        await assertAdminRemains(tx);
    });
}

function resetPassword(db, actor, id, context) {
    return db.transaction(async (tx) => {
        if (id === actor.id) {
            throw forbidden("Use \"Change password\" for your own account.");
        }
        await lockAccessChanges(tx);
        assertCanManage(actor, await targetFor(tx, id));
        const temporaryPassword = randomPassword();
        await tx.update(staffUsers)
            .set({ passwordHash: await hashPassword(temporaryPassword), mustChangePassword: true, failedLoginCount: 0, lockedUntil: null })
            .where(eq(staffUsers.id, id));
        await endSessions(tx, id);
        await audit.record(tx, context, { action: "staff.password_reset", entityType: "staff_user", entityId: id });
        return temporaryPassword;
    });
}

function unlock(db, actor, id, context) {
    return db.transaction(async (tx) => {
        await lockAccessChanges(tx);
        assertCanManage(actor, await targetFor(tx, id));
        await tx.update(staffUsers).set({ failedLoginCount: 0, lockedUntil: null }).where(eq(staffUsers.id, id));
        await audit.record(tx, context, { action: "staff.unlocked", entityType: "staff_user", entityId: id });
    });
}

// Everything about an account that may leave the server. The password hash is never selected
const listColumns = {
    id: staffUsers.id,
    fullName: staffUsers.fullName,
    email: staffUsers.email,
    phone: staffUsers.phone,
    employeeCode: staffUsers.employeeCode,
    jobTitle: staffUsers.jobTitle,
    departmentId: staffUsers.departmentId,
    departmentName: departments.name,
    joinedOn: staffUsers.joinedOn,
    isActive: staffUsers.isActive,
    mustChangePassword: staffUsers.mustChangePassword,
    lockedUntil: staffUsers.lockedUntil,
    lastLoginAt: staffUsers.lastLoginAt,
    createdAt: staffUsers.createdAt,
};

const isLocked = (person) => Boolean(person.lockedUntil && person.lockedUntil > new Date());

async function listStaff(db, { q, status, roleId, departmentId, page = 1, limit = 20 } = {}) {
    // % _ and \ typed by the user are searched for as ordinary characters
    const like = q ? `%${q.replace(/[\\%_]/g, "\\$&")}%` : null;
    const where = and(
        like ? or(
            ilike(staffUsers.fullName, like),
            ilike(staffUsers.email, like),
            ilike(staffUsers.phone, like),
            ilike(staffUsers.employeeCode, like),
        ) : undefined,
        status === "active" ? eq(staffUsers.isActive, true) : undefined,
        status === "inactive" ? eq(staffUsers.isActive, false) : undefined,
        status === "locked" ? gt(staffUsers.lockedUntil, new Date()) : undefined,
        roleId ? exists(db.select({ one: sql`1` }).from(staffUserRoles)
            .where(and(eq(staffUserRoles.staffUserId, staffUsers.id), eq(staffUserRoles.roleId, roleId)))) : undefined,
        departmentId ? eq(staffUsers.departmentId, departmentId) : undefined,
    );
    const [{ total }] = await db.select({ total: count() }).from(staffUsers).where(where);
    const people = await db.select(listColumns)
        .from(staffUsers)
        .leftJoin(departments, eq(departments.id, staffUsers.departmentId))
        .where(where)
        .orderBy(asc(sql`lower(${staffUsers.fullName})`), asc(staffUsers.id))
        .limit(limit)
        .offset((page - 1) * limit);
    const held = people.length
        ? await db.select({ staffUserId: staffUserRoles.staffUserId, name: roles.name })
            .from(staffUserRoles)
            .innerJoin(roles, eq(roles.id, staffUserRoles.roleId))
            .where(inArray(staffUserRoles.staffUserId, people.map((person) => person.id)))
            .orderBy(roles.id)
        : [];
    return {
        rows: people.map((person) => ({
            ...person,
            locked: isLocked(person),
            roleNames: held.filter((row) => row.staffUserId === person.id).map((row) => row.name),
        })),
        total,
        page,
        pages: Math.max(1, Math.ceil(total / limit)),
    };
}

async function getStaff(db, actor, id) {
    const creator = alias(staffUsers, "creator");
    const [person] = await db.select({ ...listColumns, createdByName: creator.fullName })
        .from(staffUsers)
        .leftJoin(departments, eq(departments.id, staffUsers.departmentId))
        .leftJoin(creator, eq(creator.id, staffUsers.createdBy))
        .where(eq(staffUsers.id, id));
    if (!person) {
        throw notFound("Staff member not found.");
    }
    const access = await loadAccess(db, id);
    return {
        ...person,
        locked: isLocked(person),
        roles: access.roles,
        isSelf: id === actor.id,
        canManage: actor.permissions.has("staff.manage") && canManage(actor, access),
    };
}

module.exports = { createStaff, updateStaff, resetPassword, unlock, listStaff, getStaff, rolesFor, lockAccessChanges, assertAdminRemains };
