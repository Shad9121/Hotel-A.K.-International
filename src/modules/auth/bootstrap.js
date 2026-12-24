// Makes the first Super Admin, or gets one back in if every admin has lost their password.
// Only reachable from the server itself (npm run create-admin), never from the website
const { eq, sql } = require("drizzle-orm");
const { staffUsers, staffUserRoles, roles } = require("../../db/schema/staff");
const audit = require("../audit/service");
const { endSessions } = require("./service");
const { hashPassword, passwordProblem } = require("./passwords");

const findByEmail = async (db, email) =>
    (await db.select({ id: staffUsers.id }).from(staffUsers).where(sql`lower(${staffUsers.email}) = ${email.toLowerCase()}`))[0];

async function createSuperAdmin(db, { fullName, email, password }) {
    const problem = passwordProblem(password, email);
    if (problem) {
        throw new Error(problem);
    }
    const passwordHash = await hashPassword(password);
    return db.transaction(async (tx) => {
        const [role] = await tx.select({ id: roles.id }).from(roles).where(eq(roles.code, "super_admin"));
        const existing = await findByEmail(tx, email);
        // The person typed this password themselves, so it does not have to be changed at login
        const access = { passwordHash, isActive: true, mustChangePassword: false, failedLoginCount: 0, lockedUntil: null };
        let id = existing?.id;
        if (existing) {
            await tx.update(staffUsers).set(access).where(eq(staffUsers.id, id));
            await endSessions(tx, id);
        } else {
            [{ id }] = await tx.insert(staffUsers)
                .values({ ...access, fullName, email: email.toLowerCase() })
                .returning({ id: staffUsers.id });
        }
        await tx.insert(staffUserRoles).values({ staffUserId: id, roleId: role.id }).onConflictDoNothing();
        await audit.record(tx, {}, {
            action: "staff.bootstrap",
            entityType: "staff_user",
            entityId: id,
            changes: { roles: ["super_admin"] },
        });
        return { id, existed: Boolean(existing) };
    });
}

module.exports = { createSuperAdmin, findByEmail };
