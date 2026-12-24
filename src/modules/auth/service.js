const { eq, sql } = require("drizzle-orm");
const { staffUsers, staffUserRoles, roles, rolePermissions, permissions } = require("../../db/schema/staff");
const audit = require("../audit/service");
const { invalid } = require("../../shared/errors");
const { hashPassword, verifyPassword, passwordProblem, spendHashTime } = require("./passwords");

const MAX_FAILURES = 5;
const LOCK_MINUTES = 15;

// Who a staff member is and what they may do. Read again on every request, so changes apply at once
async function loadAccess(db, staffId) {
    const [user] = await db.select({
        id: staffUsers.id,
        fullName: staffUsers.fullName,
        email: staffUsers.email,
        isActive: staffUsers.isActive,
        mustChangePassword: staffUsers.mustChangePassword,
        lastLoginAt: staffUsers.lastLoginAt,
    }).from(staffUsers).where(eq(staffUsers.id, staffId));
    if (!user) {
        return null;
    }
    const rows = await db.select({ roleId: roles.id, code: roles.code, name: roles.name, permission: permissions.code })
        .from(staffUserRoles)
        .innerJoin(roles, eq(roles.id, staffUserRoles.roleId))
        .leftJoin(rolePermissions, eq(rolePermissions.roleId, roles.id))
        .leftJoin(permissions, eq(permissions.id, rolePermissions.permissionId))
        .where(eq(staffUserRoles.staffUserId, staffId))
        .orderBy(roles.id);
    return {
        ...user,
        roles: [...new Map(rows.map((row) => [row.roleId, { id: row.roleId, code: row.code, name: row.name }])).values()],
        permissions: new Set(rows.map((row) => row.permission).filter(Boolean)),
    };
}

// Returns the staff member's id, or null. Null never says why, so nobody can find out which emails exist.
// Nothing is thrown inside the transaction: the count of wrong attempts has to be saved
function login(db, { email, password }, context) {
    return db.transaction(async (tx) => {
        // The row stays locked until the end, so guesses sent at the same moment are counted one by one
        const [user] = await tx.select().from(staffUsers).where(sql`lower(${staffUsers.email}) = ${email}`).for("update");
        const now = new Date();
        if (!user || (user.lockedUntil && user.lockedUntil > now)) {
            await spendHashTime(password);
            return null;
        }
        const matches = await verifyPassword(user.passwordHash, password);
        if (matches && user.isActive) {
            await tx.update(staffUsers)
                .set({ failedLoginCount: 0, lockedUntil: null, lastLoginAt: now })
                .where(eq(staffUsers.id, user.id));
            await audit.record(tx, { ...context, actorId: user.id }, { action: "auth.login", entityType: "staff_user", entityId: user.id });
            return user.id;
        }
        // A lock that has run out starts a new count
        const failures = (user.lockedUntil ? 0 : user.failedLoginCount) + 1;
        const lockedUntil = failures >= MAX_FAILURES ? new Date(now.getTime() + LOCK_MINUTES * 60000) : null;
        await tx.update(staffUsers).set({ failedLoginCount: failures, lockedUntil }).where(eq(staffUsers.id, user.id));
        await audit.record(tx, { ...context, actorId: null, actorType: "guest" }, {
            action: lockedUntil ? "auth.locked" : "auth.login_failed",
            entityType: "staff_user",
            entityId: user.id,
        });
        return null;
    });
}

// Signs a person out everywhere, except the session given in `keepSid`
const endSessions = (db, staffId, keepSid = null) => db.execute(
    sql`delete from web_sessions where sess->>'staffId' = ${String(staffId)} and sid is distinct from ${keepSid}::varchar`,
);

function changePassword(db, staffId, { currentPassword, newPassword }, context, keepSid) {
    return db.transaction(async (tx) => {
        const [user] = await tx.select({ email: staffUsers.email, passwordHash: staffUsers.passwordHash })
            .from(staffUsers).where(eq(staffUsers.id, staffId)).for("update");
        if (!(await verifyPassword(user.passwordHash, currentPassword))) {
            throw invalid({ currentPassword: "Your current password is not correct." });
        }
        const problem = newPassword === currentPassword
            ? "Choose a password different from the current one."
            : passwordProblem(newPassword, user.email);
        if (problem) {
            throw invalid({ newPassword: problem });
        }
        await tx.update(staffUsers)
            .set({ passwordHash: await hashPassword(newPassword), mustChangePassword: false })
            .where(eq(staffUsers.id, staffId));
        await endSessions(tx, staffId, keepSid);
        await audit.record(tx, context, { action: "auth.password_changed", entityType: "staff_user", entityId: staffId });
    });
}

module.exports = { MAX_FAILURES, LOCK_MINUTES, loadAccess, login, changePassword, endSessions };
