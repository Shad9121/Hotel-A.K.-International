// Tables for staff login and staff management.
// After changing this file run:  npm run db:generate  and then  npm run migrate
const {
    pgTable, bigint, text, boolean, integer, date, timestamp, varchar, json, jsonb, inet,
    index, uniqueIndex, check, primaryKey,
} = require("drizzle-orm/pg-core");
const { sql } = require("drizzle-orm");

const id = () => bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity();
const moment = (name) => timestamp(name, { withTimezone: true });
const createdAt = () => moment("created_at").notNull().defaultNow();
// Kept current by a database trigger (set_updated_at)
const updatedAt = () => moment("updated_at").notNull().defaultNow();

// Hotel departments, such as Front Office or Housekeeping
const departments = pgTable("departments", {
    id: id(),
    name: text("name").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
}, (t) => [
    uniqueIndex("departments_name_key").on(sql`lower(${t.name})`),
    check("departments_name_check", sql`length(${t.name}) between 1 and 80`),
]);

// One account for each staff member who can log in
const staffUsers = pgTable("staff_users", {
    id: id(),
    fullName: text("full_name").notNull(),
    email: text("email").notNull(),
    phone: text("phone"),
    employeeCode: text("employee_code"),
    jobTitle: text("job_title"),
    departmentId: bigint("department_id", { mode: "number" }).references(() => departments.id),
    joinedOn: date("joined_on", { mode: "string" }),
    passwordHash: text("password_hash").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    mustChangePassword: boolean("must_change_password").notNull().default(true),
    failedLoginCount: integer("failed_login_count").notNull().default(0),
    lockedUntil: moment("locked_until"),
    lastLoginAt: moment("last_login_at"),
    createdBy: bigint("created_by", { mode: "number" }).references(() => staffUsers.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
}, (t) => [
    uniqueIndex("staff_users_email_key").on(sql`lower(${t.email})`),
    uniqueIndex("staff_users_employee_code_key").on(sql`lower(${t.employeeCode})`),
    index("staff_users_department_idx").on(t.departmentId),
    check("staff_users_full_name_check", sql`length(${t.fullName}) between 1 and 120`),
    check("staff_users_email_check", sql`position('@' in ${t.email}) > 1`),
    check("staff_users_employee_code_check", sql`length(${t.employeeCode}) between 1 and 20`),
    check("staff_users_job_title_check", sql`length(${t.jobTitle}) between 1 and 80`),
    check("staff_users_failed_login_count_check", sql`${t.failedLoginCount} >= 0`),
]);

// Job types that decide what a person may do
const roles = pgTable("roles", {
    id: id(),
    code: text("code").notNull().unique(),
    name: text("name").notNull(),
    description: text("description"),
    isSystem: boolean("is_system").notNull().default(false),
    createdAt: createdAt(),
}, (t) => [
    check("roles_code_check", sql`${t.code} ~ '^[a-z_]+$'`),
]);

// Every single action that can be allowed, for example staff.manage
const permissions = pgTable("permissions", {
    id: id(),
    code: text("code").notNull().unique(),
    description: text("description").notNull(),
}, (t) => [
    check("permissions_code_check", sql`${t.code} ~ '^[a-z_]+\\.[a-z_]+$'`),
]);

// Which role may do which action
const rolePermissions = pgTable("role_permissions", {
    roleId: bigint("role_id", { mode: "number" }).notNull().references(() => roles.id, { onDelete: "cascade" }),
    permissionId: bigint("permission_id", { mode: "number" }).notNull().references(() => permissions.id, { onDelete: "cascade" }),
}, (t) => [
    primaryKey({ columns: [t.roleId, t.permissionId] }),
    index("role_permissions_permission_idx").on(t.permissionId),
]);

// Which staff member has which role
const staffUserRoles = pgTable("staff_user_roles", {
    staffUserId: bigint("staff_user_id", { mode: "number" }).notNull().references(() => staffUsers.id, { onDelete: "cascade" }),
    roleId: bigint("role_id", { mode: "number" }).notNull().references(() => roles.id),
    assignedBy: bigint("assigned_by", { mode: "number" }).references(() => staffUsers.id),
    assignedAt: moment("assigned_at").notNull().defaultNow(),
}, (t) => [
    primaryKey({ columns: [t.staffUserId, t.roleId] }),
    index("staff_user_roles_role_idx").on(t.roleId),
]);

// Login sessions. Filled and read by the connect-pg-simple library, which expects these names
const webSessions = pgTable("web_sessions", {
    sid: varchar("sid").primaryKey(),
    sess: json("sess").notNull(),
    expire: timestamp("expire", { precision: 6 }).notNull(),
}, (t) => [
    index("web_sessions_expire_idx").on(t.expire),
]);

// A permanent diary of important actions. A database trigger blocks changes and deletes
const auditLogs = pgTable("audit_logs", {
    id: id(),
    actorType: text("actor_type").notNull(),
    actorStaffId: bigint("actor_staff_id", { mode: "number" }).references(() => staffUsers.id),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: bigint("entity_id", { mode: "number" }),
    changes: jsonb("changes"),
    ip: inet("ip"),
    userAgent: text("user_agent"),
    requestId: text("request_id"),
    createdAt: createdAt(),
}, (t) => [
    check("audit_logs_actor_type_check", sql`${t.actorType} in ('staff', 'guest', 'system')`),
    check("audit_logs_staff_actor_check", sql`${t.actorType} <> 'staff' or ${t.actorStaffId} is not null`),
    index("audit_logs_entity_idx").on(t.entityType, t.entityId),
    index("audit_logs_actor_idx").on(t.actorStaffId, t.createdAt),
    index("audit_logs_created_idx").on(t.createdAt),
]);

module.exports = {
    departments, staffUsers, roles, permissions, rolePermissions, staffUserRoles, webSessions, auditLogs,
};
