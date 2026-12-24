const express = require("express");
const { z } = require("zod");
const { login, changePassword } = require("./service");
const audit = require("../audit/service");
const { passwordLimiter } = require("../../middleware/security");
const { startSession, destroy, auditContext, signedIn } = require("../../middleware/auth");
const { AppError } = require("../../shared/errors");
const { parse } = require("../../shared/validate");

const loginSchema = z.object({
    email: z.string().trim().toLowerCase().min(1).max(254),
    password: z.string().min(1).max(128),
});

const passwordFields = {
    currentPassword: z.string({ error: "Enter your current password." }).min(1, "Enter your current password.").max(1000),
    newPassword: z.string({ error: "Enter a new password." }).min(1, "Enter a new password.").max(1000),
};
const passwordSchema = z.object(passwordFields);
const passwordFormSchema = z.object({ ...passwordFields, confirmPassword: z.string().optional() })
    .refine((data) => data.newPassword === data.confirmPassword, {
        path: ["confirmPassword"],
        message: "The two new passwords do not match.",
    });

// The same words for a wrong email, a wrong password, a locked and a turned-off account
const WRONG = "Email or password is not correct. After 5 wrong tries, an account is paused for 15 minutes.";

async function signOut(db, req, res) {
    if (req.staff) {
        await audit.record(db, auditContext(req), { action: "auth.logout", entityType: "staff_user", entityId: req.staff.id });
    }
    await destroy(req);
    res.clearCookie("ak.sid");
}

async function newPassword(db, req, data) {
    await changePassword(db, req.staff.id, data, auditContext(req), req.sessionID);
    await startSession(req, req.staff.id);
}

function pages(db) {
    const router = express.Router();
    const showLogin = (res, status, message = "", email = "") =>
        res.status(status).render("admin/login", { title: "Staff login", message, email });
    const showPassword = (res, status, fields = {}) =>
        res.status(status).render("admin/password", { title: "Change password", fields });

    router.get("/login", (req, res) => (req.staff ? res.redirect(303, "/admin") : showLogin(res, 200)));

    router.post("/login", passwordLimiter, async (req, res) => {
        const input = loginSchema.safeParse(req.body ?? {});
        if (!input.success) {
            return showLogin(res, 401, WRONG);
        }
        const staffId = await login(db, input.data, auditContext(req));
        if (!staffId) {
            return showLogin(res, 401, WRONG, input.data.email);
        }
        await startSession(req, staffId);
        res.redirect(303, "/admin");
    });

    router.post("/logout", async (req, res) => {
        await signOut(db, req, res);
        res.redirect(303, "/admin/login");
    });

    router.get("/password", signedIn({ api: false }), (req, res) => showPassword(res, 200));

    router.post("/password", signedIn({ api: false }), passwordLimiter, async (req, res) => {
        try {
            await newPassword(db, req, parse(passwordFormSchema, req.body));
        } catch (err) {
            if (!(err instanceof AppError)) {
                throw err;
            }
            return showPassword(res, err.status, err.fields);
        }
        res.redirect(303, "/admin?done=password");
    });

    return router;
}

function api(db) {
    const router = express.Router();
    const me = (staff) => ({
        id: staff.id,
        fullName: staff.fullName,
        email: staff.email,
        mustChangePassword: staff.mustChangePassword,
        roles: staff.roles.map((role) => role.code),
        permissions: [...staff.permissions].sort(),
    });
    // Send this back in the X-CSRF-Token header with every POST, PATCH and PUT
    router.get("/csrf-token", (req, res) => res.json({ data: { csrfToken: req.csrfToken() }, meta: {} }));

    router.post("/login", passwordLimiter, async (req, res) => {
        const input = loginSchema.safeParse(req.body ?? {});
        const staffId = input.success ? await login(db, input.data, auditContext(req)) : null;
        if (!staffId) {
            throw new AppError(401, "LOGIN_FAILED", WRONG);
        }
        await startSession(req, staffId);
        // Logging in starts a new session, so it has a new token
        res.json({ data: { id: staffId }, meta: { csrfToken: req.csrfToken() } });
    });

    router.post("/logout", async (req, res) => {
        await signOut(db, req, res);
        res.status(204).end();
    });

    router.get("/me", signedIn({ api: true }), (req, res) => res.json({ data: me(req.staff), meta: {} }));

    router.post("/change-password", signedIn({ api: true }), passwordLimiter, async (req, res) => {
        await newPassword(db, req, parse(passwordSchema, req.body));
        res.status(204).end();
    });

    return router;
}

module.exports = { pages, api };
