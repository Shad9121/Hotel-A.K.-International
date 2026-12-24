// An error whose message is safe to show to the person using the admin panel
class AppError extends Error {
    constructor(status, code, message, fields = {}) {
        super(message);
        this.status = status;
        this.code = code;
        // Messages for single form fields, by field name
        this.fields = fields;
    }
}

const invalid = (fields, message = "Please correct the marked fields.") => new AppError(422, "VALIDATION", message, fields);
const forbidden = (message = "You do not have permission to do this.") => new AppError(403, "FORBIDDEN", message);
const notFound = (message = "This record was not found.") => new AppError(404, "NOT_FOUND", message);
const conflict = (code, message, fields) => new AppError(409, code, message, fields);

// Drizzle wraps database errors: the PostgreSQL error, with its code, is in `cause`.
// The wrapper's own message holds the query values, so it must never be logged
const rootError = (err) => (err && err.query && err.cause ? err.cause : err);

module.exports = { AppError, invalid, forbidden, notFound, conflict, rootError };
