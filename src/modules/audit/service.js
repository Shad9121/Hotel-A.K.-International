const { and, count, desc, eq, or } = require("drizzle-orm");
const { alias } = require("drizzle-orm/pg-core");
const { auditLogs, staffUsers } = require("../../db/schema/staff");

// Call with the same transaction as the change itself, so there is never one without the other.
// Never put passwords, hashes, tokens or personal details in `changes`: entries can never be removed
function record(tx, context, { action, entityType, entityId = null, changes = null }) {
    return tx.insert(auditLogs).values({
        actorType: context.actorType ?? (context.actorId ? "staff" : "system"),
        actorStaffId: context.actorId ?? null,
        action,
        entityType,
        entityId,
        changes,
        ip: context.ip ?? null,
        userAgent: context.userAgent ?? null,
        requestId: context.requestId ?? null,
    });
}

// `staffId` limits the list to what one person did or what was done to their account
async function listActivity(db, { page = 1, limit = 30, staffId, action } = {}) {
    const actor = alias(staffUsers, "actor");
    const subject = alias(staffUsers, "subject");
    const where = and(
        staffId ? or(
            eq(auditLogs.actorStaffId, staffId),
            and(eq(auditLogs.entityType, "staff_user"), eq(auditLogs.entityId, staffId)),
        ) : undefined,
        action ? eq(auditLogs.action, action) : undefined,
    );
    const [{ total }] = await db.select({ total: count() }).from(auditLogs).where(where);
    const rows = await db.select({
        id: auditLogs.id,
        createdAt: auditLogs.createdAt,
        actorType: auditLogs.actorType,
        actorName: actor.fullName,
        action: auditLogs.action,
        entityType: auditLogs.entityType,
        entityId: auditLogs.entityId,
        subjectName: subject.fullName,
        changes: auditLogs.changes,
        ip: auditLogs.ip,
    })
        .from(auditLogs)
        .leftJoin(actor, eq(actor.id, auditLogs.actorStaffId))
        .leftJoin(subject, and(eq(auditLogs.entityType, "staff_user"), eq(subject.id, auditLogs.entityId)))
        .where(where)
        .orderBy(desc(auditLogs.id))
        .limit(limit)
        .offset((page - 1) * limit);
    return { rows, total, page, pages: Math.max(1, Math.ceil(total / limit)) };
}

module.exports = { record, listActivity };
