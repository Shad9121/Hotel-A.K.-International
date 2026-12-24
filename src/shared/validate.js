const { z } = require("zod");
const { invalid } = require("./errors");

// Checks input against a zod schema and returns the cleaned values, or throws one message per field
function parse(schema, input) {
    const result = schema.safeParse(input ?? {});
    if (result.success) {
        return result.data;
    }
    const fields = {};
    for (const issue of result.error.issues) {
        fields[issue.path[0] ?? "form"] ??= issue.message;
    }
    throw invalid(fields);
}

// Ids arrive as text from addresses and forms
const id = z.coerce.number().int().positive();

// For list filters: anything unexpected is simply ignored
const optionalFilter = (schema) => schema.optional().catch(undefined);

// Page number for lists
const page = z.coerce.number().int().min(1).max(100000).catch(1);

module.exports = { parse, id, optionalFilter, page };
