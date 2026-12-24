const { AppError, rootError } = require("../shared/errors");
const { csrf } = require("./security");

// Turns any thrown error into a safe message. Details of unexpected errors go only to the log
function describe(err, req) {
    if (err instanceof AppError) {
        return { status: err.status, code: err.code, message: err.message, fields: err.fields };
    }
    if (err === csrf.invalidCsrfTokenError) {
        return { status: 403, code: "CSRF", message: "This page is out of date. Go back, reload it and try again.", fields: {} };
    }
    const status = err.status || err.statusCode;
    if (status && status < 500) {
        return { status, code: "BAD_REQUEST", message: "The request could not be read.", fields: {} };
    }
    const root = rootError(err);
    // A database error's stack repeats the query values, so it is logged without one
    console.error(`[${req.id}] ${req.method} ${req.baseUrl}${req.path} failed:`, root.code || "", root.message || "", err.query ? "" : err.stack);
    return { status: 500, code: "SERVER_ERROR", message: "Something went wrong. Please try again.", fields: {} };
}

function pageErrors(err, req, res, next) {
    if (res.headersSent) {
        return next(err);
    }
    const { status, message } = describe(err, req);
    res.status(status).render("admin/error", { title: status === 403 ? "Not allowed" : "There is a problem", message });
}

function apiErrors(err, req, res, next) {
    if (res.headersSent) {
        return next(err);
    }
    const { status, code, message, fields } = describe(err, req);
    const details = Object.entries(fields).map(([field, problem]) => ({ field, message: problem }));
    res.status(status).json({ error: { code, message, details } });
}

module.exports = { describe, pageErrors, apiErrors };
