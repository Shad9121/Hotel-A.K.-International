const { asc, count, eq, sql } = require("drizzle-orm");
const { departments, staffUsers } = require("../../db/schema/staff");
const audit = require("../audit/service");
const { conflict, notFound, rootError } = require("../../shared/errors");

const listDepartments = (db) => db.select({
    id: departments.id,
    name: departments.name,
    isActive: departments.isActive,
    staffCount: count(staffUsers.id),
})
    .from(departments)
    .leftJoin(staffUsers, eq(staffUsers.departmentId, departments.id))
    .groupBy(departments.id)
    .orderBy(asc(sql`lower(${departments.name})`));

function explainDuplicate(err) {
    return rootError(err).code === "23505"
        ? conflict("DEPARTMENT_EXISTS", "A department with this name already exists.", { name: "A department with this name already exists." })
        : err;
}

function createDepartment(db, data, context) {
    return db.transaction(async (tx) => {
        const [created] = await tx.insert(departments).values({ name: data.name }).returning({ id: departments.id })
            .catch((err) => { throw explainDuplicate(err); });
        await audit.record(tx, context, { action: "department.created", entityType: "department", entityId: created.id });
        return created.id;
    });
}

// A department is never deleted: turning it off hides it from new choices and keeps old records correct
function updateDepartment(db, id, data, context) {
    return db.transaction(async (tx) => {
        const [current] = await tx.select().from(departments).where(eq(departments.id, id)).for("update");
        if (!current) {
            throw notFound("Department not found.");
        }
        const changed = ["name", "isActive"].filter((field) => data[field] !== undefined && data[field] !== current[field]);
        if (!changed.length) {
            return;
        }
        await tx.update(departments)
            .set(Object.fromEntries(changed.map((field) => [field, data[field]])))
            .where(eq(departments.id, id))
            .catch((err) => { throw explainDuplicate(err); });
        await audit.record(tx, context, { action: "department.updated", entityType: "department", entityId: id, changes: { fields: changed } });
    });
}

module.exports = { listDepartments, createDepartment, updateDepartment };
