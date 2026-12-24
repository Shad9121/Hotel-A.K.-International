const { z } = require("zod");

const trimmed = (value) => (typeof value === "string" ? value.trim() : value);
// An empty form field means "no value"
const emptyToNull = (value) => (trimmed(value) === "" ? null : trimmed(value));
const optionalField = (schema) => z.preprocess(emptyToNull, schema.nullable()).optional();

const fullName = z.preprocess(trimmed, z.string({ error: "Enter the full name." })
    .min(1, "Enter the full name.")
    .max(120, "Keep the name within 120 characters."));
const email = z.preprocess(
    (value) => (typeof value === "string" ? value.trim().toLowerCase() : value),
    z.email({ error: "Enter a valid email address." }).max(254, "This email address is too long."),
);
const roleIds = z.array(z.coerce.number().int().positive(), { error: "Choose at least one role." })
    .min(1, "Choose at least one role.")
    .max(20, "Too many roles.");

const profile = {
    phone: optionalField(z.string().regex(/^[0-9+()\- ]{6,20}$/, "Use digits only, for example +91 98765 43210.")),
    employeeCode: optionalField(z.string().regex(/^[A-Za-z0-9-]{1,20}$/, "Use letters, numbers or - (20 at most).")),
    jobTitle: optionalField(z.string().max(80, "Keep the job title within 80 characters.")),
    departmentId: optionalField(z.coerce.number({ error: "Choose a department from the list." }).int().positive()),
    joinedOn: optionalField(z.iso.date({ error: "Enter the date as YYYY-MM-DD." })),
};

const createStaffSchema = z.object({ fullName, email, ...profile, roleIds });

// Only the values that are sent are changed
const updateStaffSchema = z.object({
    fullName: fullName.optional(),
    email: email.optional(),
    ...profile,
    roleIds: roleIds.optional(),
    isActive: z.boolean({ error: "Use true or false." }).optional(),
});

module.exports = { createStaffSchema, updateStaffSchema };
