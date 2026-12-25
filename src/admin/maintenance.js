// The Maintenance pages of the admin panel. Mounted behind the login
const express = require("express");
const { pool, transaction, logError } = require("../../db/pool");
const { TODAY } = require("../offers");
const { isDate, cell } = require("./search");
const data = require("./maintenance-data");

const { STATUSES, PRIORITIES, code, syncRoom } = data;
const router = express.Router();

const MAX_FILES = 5;
const MAX_FILE = 3 * 1024 * 1024;
const MAX_COST = 10000000;
const MAX_FIELDS = 10;

// Text from a form, cut to the longest the database accepts
const text = (body, name, limit = 100) => (typeof body?.[name] === "string"
    ? Array.from(body[name].replace(/\r\n/g, "\n").trim()).slice(0, limit).join("") : "");
const isId = (value) => /^\d{1,9}$/.test(value);
const isCost = (value) => value === "" || (/^\d{1,8}$/.test(value) && Number(value) <= MAX_COST);
const costOrNull = (value) => (value === "" ? null : Number(value));
const rupees = (amount) => (amount === null || amount === undefined ? "Not entered" : `₹${Number(amount).toLocaleString("en-IN")}`);
const hotelToday = async () => (await pool.query(`SELECT to_char(${TODAY}, 'YYYY-MM-DD') AS today`)).rows[0].today;

const missing = (res) => res.status(404).render("admin/message", { heading: "Page not found", text: "This maintenance record or file does not exist." });
const detailOf = (res, id, message) => res.redirect(303, `/admin/maintenance/${id}?msg=${message}`);

router.use("/maintenance", (req, res, next) => {
    Object.assign(res.locals, { page: "maintenance", tab: "", STATUSES, PRIORITIES, code, rupees });
    next();
});

// Forms with files arrive as "multipart", which Node reads by itself
const readForm = [
    express.raw({ type: "multipart/form-data", limit: "16mb" }),
    async (req, res, next) => {
        req.files = [];
        if (!Buffer.isBuffer(req.body)) return next();
        let form;
        try {
            form = await new Response(req.body, { headers: { "content-type": req.get("content-type") } }).formData();
        } catch {
            return res.status(400).render("admin/message", { heading: "Form not read", text: "Nothing was saved. Please try again." });
        }
        const body = {};
        for (const [name, value] of form) {
            if (typeof value !== "string") {
                // An empty file box sends one file with no name
                if (value.size || value.name) req.files.push(value);
            } else {
                body[name] = Object.hasOwn(body, name) ? [].concat(body[name], value) : value;
            }
        }
        req.body = body;
        next();
    },
];

// What the file really is comes from its first bytes, not from its name
function kindOf(bytes) {
    const start = bytes.subarray(0, 12).toString("latin1");
    if (start.startsWith("\xff\xd8\xff")) return "image/jpeg";
    if (start.startsWith("\x89PNG")) return "image/png";
    if (start.startsWith("RIFF") && start.slice(8) === "WEBP") return "image/webp";
    if (start.startsWith("%PDF-")) return "application/pdf";
    return "";
}

// Returns { files } ready to save, or { error }
async function readFiles(uploads, already = 0) {
    if (already + uploads.length > MAX_FILES) return { error: `A record holds up to ${MAX_FILES} files.` };
    const files = [];
    for (const upload of uploads) {
        const name = Array.from(String(upload.name).replace(/[\\/\x00-\x1f]/g, "")).slice(-120).join("") || "file";
        if (upload.size > MAX_FILE) return { error: `"${name}" is larger than 3 MB.` };
        const bytes = Buffer.from(await upload.arrayBuffer());
        const mime = kindOf(bytes);
        if (!mime) return { error: `"${name}" is not a photo (JPEG, PNG, WebP) or a PDF.` };
        files.push({ name, mime, bytes });
    }
    return { files };
}

// ---- The add and edit form ----

function readQuery(body) {
    const names = [].concat(body.custom_name ?? []);
    const values = [].concat(body.custom_value ?? []);
    const pair = (value, limit) => (typeof value === "string" ? Array.from(value.trim()).slice(0, limit).join("") : "");
    return {
        title: text(body, "title", 120),
        description: text(body, "description", 2000),
        category_id: text(body, "category_id", 10),
        new_category: text(body, "new_category", 40),
        location: text(body, "location", 80),
        room_id: text(body, "room_id", 10),
        close_room: body.close_room === "on",
        priority: text(body, "priority", 10),
        issued_on: text(body, "issued_on", 10),
        estimated_cost: text(body, "estimated_cost", 12),
        notes: text(body, "notes", 1000),
        custom: names.map((name, i) => [pair(name, 40), pair(values[i], 200)]).filter(([name, value]) => name && value).slice(0, MAX_FIELDS),
        assign: text(body, "assign", 10) || "none",
        staff_id: text(body, "staff_id", 10),
        tech_name: text(body, "tech_name", 100),
        tech_phone: text(body, "tech_phone", 20),
        tech_company: text(body, "tech_company", 100),
        tech_info: text(body, "tech_info", 300),
    };
}

const exists = async (sql, value) => (await pool.query(sql, [value])).rowCount > 0;

// Returns why the form cannot be saved, or "" when it can. "before" is the record being edited
async function problem(v, before) {
    if (!v.title) return "Enter a title for the issue.";
    if (!v.description) return "Describe the problem.";
    if (v.category_id === "new") {
        if (!v.new_category) return "Enter a name for the new category.";
    } else if (!isId(v.category_id) || !await exists("SELECT 1 FROM maintenance_categories WHERE id = $1", v.category_id)) {
        return "Choose a category.";
    }
    if (!v.location) return "Enter the location.";
    if (v.room_id && (!isId(v.room_id) || !await exists("SELECT 1 FROM rooms WHERE id = $1", v.room_id))) return "Choose a room from the list.";
    if (!Object.hasOwn(PRIORITIES, v.priority)) return "Choose a priority.";
    if (!isDate(v.issued_on) || v.issued_on < "2000-01-01" || v.issued_on > await hotelToday()) return "Choose the date of issue. It cannot be in the future.";
    if (!isCost(v.estimated_cost)) return "Enter the estimated cost as a whole number of rupees, or leave it empty.";
    if (v.assign === "staff") {
        // Someone who has left can stay on old work, but cannot be given new work
        const kept = before && String(before.staff_id) === v.staff_id;
        if (!isId(v.staff_id) || !(kept || await exists("SELECT 1 FROM staff WHERE id = $1 AND left_on IS NULL", v.staff_id))) return "Choose a staff member.";
    } else if (v.assign === "external") {
        if (!v.tech_name) return "Enter the technician's name.";
        if (!/^\+?[\d ()-]{6,20}$/.test(v.tech_phone)) return "Enter the technician's contact number using digits.";
    } else if (v.assign !== "none") {
        return "Choose who to assign the work to.";
    }
    return "";
}

async function categoryId(db, v) {
    if (v.category_id !== "new") return Number(v.category_id);
    await db.query("INSERT INTO maintenance_categories (name) VALUES ($1) ON CONFLICT ((lower(name))) DO UPDATE SET active = true", [v.new_category]);
    return (await db.query("SELECT id FROM maintenance_categories WHERE lower(name) = lower($1)", [v.new_category])).rows[0].id;
}

const note = (db, id, words) => db.query("INSERT INTO maintenance_history (maintenance_id, note) VALUES ($1, $2)",
    [id, Array.from(words).slice(0, 1500).join("")]);

// Ends the old assignment and starts a new one, only when the person really changes
async function assign(db, id, v, before) {
    let staffId = v.assign === "staff" ? Number(v.staff_id) : null;
    let technicianId = null;
    if (v.assign === "external") {
        const details = [v.tech_name, v.tech_phone, v.tech_company, v.tech_info];
        await db.query(
            "INSERT INTO maintenance_technicians (name, phone, company, info) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING", details);
        technicianId = (await db.query(
            "SELECT id FROM maintenance_technicians WHERE name = $1 AND phone = $2 AND company = $3 AND info = $4", details)).rows[0].id;
    }
    if ((before?.staff_id ?? null) === staffId && (before?.technician_id ?? null) === technicianId) return;
    await db.query("UPDATE maintenance_assignments SET ended_at = now() WHERE maintenance_id = $1 AND ended_at IS NULL", [id]);
    if (!staffId && !technicianId) return note(db, id, "Assignment removed");
    await db.query("INSERT INTO maintenance_assignments (maintenance_id, staff_id, technician_id) VALUES ($1, $2, $3)", [id, staffId, technicianId]);
    const who = staffId ? (await db.query("SELECT name FROM staff WHERE id = $1", [staffId])).rows[0].name : `${v.tech_name} (outside technician)`;
    await note(db, id, `Assigned to ${who}`);
}

async function addFiles(db, id, files) {
    for (const file of files) {
        await db.query("INSERT INTO maintenance_files (maintenance_id, name, mime, data) VALUES ($1, $2, $3, $4)",
            [id, file.name, file.mime, file.bytes]);
    }
    if (files.length) await note(db, id, `Files added: ${files.map((file) => file.name).join(", ")}`);
}

const columns = (v, category) => [v.title, v.description, category, v.location, v.room_id || null, Boolean(v.room_id) && v.close_room,
    v.priority, v.issued_on, costOrNull(v.estimated_cost), v.notes, JSON.stringify(v.custom)];

async function formPage(res, { record = null, values, error = "", status = 200 } = {}) {
    const today = await hotelToday();
    const chosen = values || (record ? {
        ...record,
        category_id: String(record.category_id),
        room_id: record.room_id ? String(record.room_id) : "",
        estimated_cost: record.estimated_cost ?? "",
        assign: record.staff_id ? "staff" : record.technician_id ? "external" : "none",
        staff_id: String(record.staff_id || ""),
        tech_name: record.technician_id ? record.assignee : "",
    } : {
        title: "", description: "", category_id: "", new_category: "", location: "", room_id: "", close_room: false, priority: "medium",
        issued_on: today, estimated_cost: "", notes: "", custom: [], assign: "none", staff_id: "", tech_name: "",
    });
    res.status(status).render("admin/maintenance-form", {
        record,
        values: chosen,
        error,
        today,
        categories: (await pool.query(
            "SELECT id, name FROM maintenance_categories WHERE active OR id = $1 ORDER BY id", [record?.category_id || 0])).rows,
        rooms: (await pool.query(
            `SELECT r.id, r.number,
                    (SELECT count(*)::int FROM bookings b WHERE b.room_id = r.id AND b.status IN ('booked', 'checked_in') AND b.check_out > ${TODAY}) AS bookings
             FROM rooms r ORDER BY length(r.number), r.number`)).rows,
        staff: (await pool.query(
            "SELECT id, name, job FROM staff WHERE left_on IS NULL OR id = $1 ORDER BY job <> 'Maintenance', lower(name), id",
            [record?.staff_id || 0])).rows,
        files: record ? (await pool.query("SELECT count(*)::int AS n FROM maintenance_files WHERE maintenance_id = $1", [record.id])).rows[0].n : 0,
        maxFiles: MAX_FILES,
    });
}

// ---- Pages ----

router.get("/maintenance", async (req, res) => res.render("admin/maintenance", { tab: "overview", ...await data.overview() }));

function readFilters(query) {
    const value = (name, limit = 60) => (typeof query[name] === "string" ? query[name].trim().slice(0, limit) : "");
    return {
        q: value("q"),
        category: isId(value("category")) ? value("category") : "",
        priority: Object.hasOwn(PRIORITIES, value("priority")) ? value("priority") : "",
        status: Object.hasOwn(STATUSES, value("status")) ? value("status") : "",
        from: isDate(value("from")) ? value("from") : "",
        to: isDate(value("to")) ? value("to") : "",
    };
}

// What the owner typed only ever goes into the values, never into the SQL text
function search({ q, category, priority, status, from, to }) {
    const where = ["true"];
    const params = [];
    const add = (value) => `$${params.push(value)}`;
    const number = q.match(/^mnt[\s-]*0*(\d{1,9})$/i);
    if (number) {
        where.push(`m.id = ${add(number[1])}::int`);
    } else if (q) {
        const like = add(`%${q.replace(/[\\%_]/g, "\\$&")}%`);
        const any = [`m.title ILIKE ${like}`, `r.number ILIKE ${like}`];
        if (isId(q)) any.push(`m.id = ${add(q)}::int`);
        where.push(`(${any.join(" OR ")})`);
    }
    if (category) where.push(`m.category_id = ${add(category)}::int`);
    if (priority) where.push(`m.priority = ${add(priority)}`);
    if (status) where.push(`m.status = ${add(status)}`);
    if (from) where.push(`m.issued_on >= ${add(from)}::date`);
    if (to) where.push(`m.issued_on <= ${add(to)}::date`);
    return { where: where.join(" AND "), params };
}

router.get("/maintenance/records", async (req, res) => {
    const filters = readFilters(req.query);
    const { where, params } = search(filters);
    res.render("admin/maintenance-records", {
        tab: "records",
        filters,
        query: new URLSearchParams(filters).toString(),
        categories: (await pool.query("SELECT id, name FROM maintenance_categories ORDER BY id")).rows,
        records: await data.list(where, params),
    });
});

const HEAD = ["Maintenance ID", "Title", "Description", "Category", "Location", "Room", "Priority", "Status", "Reported on",
    "Assigned to", "Estimated cost", "Actual cost", "Completed on", "Completed at", "Remarks", "Notes"];
const csvLine = (values) => values.map((value) => cell(value)).join(",");
const recordLine = (r) => csvLine([code(r.id), r.title, r.description, r.category, r.location, r.room, PRIORITIES[r.priority], STATUSES[r.status],
    r.issued, r.assignee, r.estimated_cost, r.status === "completed" ? r.actual_cost : "", r.completed_on, r.completed_time,
    r.status === "completed" ? r.remarks : "", r.notes]);
// The mark at the start tells Excel the file is UTF-8, so Hindi text shows correctly
const sendCsv = (res, name, lines) => res.attachment(name).type("text/csv; charset=utf-8").send(`\uFEFF${lines.join("\r\n")}`);

router.get("/maintenance/records.csv", async (req, res) => {
    const { where, params } = search(readFilters(req.query));
    const records = await data.list(where, params, undefined, 10000);
    sendCsv(res, `maintenance-${await hotelToday()}.csv`, [csvLine(HEAD), ...records.map(recordLine)]);
});

async function askedMonth(value) {
    const current = (await hotelToday()).slice(0, 7);
    return typeof value === "string" && /^20\d\d-(0[1-9]|1[0-2])$/.test(value) && value <= current ? value : current;
}
const monthName = (month) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

router.get("/maintenance/reports", async (req, res) => {
    const month = await askedMonth(req.query.month);
    res.render("admin/maintenance-reports", {
        tab: "reports",
        month,
        monthLabel: monthName(month),
        thisMonth: (await hotelToday()).slice(0, 7),
        ...await data.monthReport(month),
    });
});

router.get("/maintenance/reports.csv", async (req, res) => {
    const month = await askedMonth(req.query.month);
    const { summary, categories, events, records } = await data.monthReport(month);
    sendCsv(res, `maintenance-report-${month}.csv`, [
        csvLine(["Maintenance report", monthName(month)]),
        csvLine(["Reported", summary.reported]), csvLine(["Completed", summary.completed]), csvLine(["Cost of completed work", summary.cost]),
        csvLine(["Pending now", summary.pending]), csvLine(["In Progress now", summary.in_progress]),
        "", csvLine(["Category", "Reported", "Completed", "Cost"]),
        ...categories.map((c) => csvLine([c.name, c.reported, c.completed, c.cost])),
        "", csvLine(HEAD), ...records.map(recordLine),
        "", csvLine(["Date", "Maintenance ID", "Title", "What happened"]),
        ...events.map((e) => csvLine([e.day, code(e.id), e.title, e.note])),
    ]);
});

// ---- Categories ----

router.get("/maintenance/categories", async (req, res) => res.render("admin/maintenance-categories", {
    tab: "categories",
    categories: (await pool.query(
        `SELECT c.id, c.name, c.active, (SELECT count(*)::int FROM maintenance m WHERE m.category_id = c.id) AS records
         FROM maintenance_categories c ORDER BY c.id`)).rows,
}));

router.post("/maintenance/categories", async (req, res) => {
    const name = text(req.body, "name", 41);
    let message = "mCatInvalid";
    if (name && Array.from(name).length <= 40) {
        const added = await pool.query("INSERT INTO maintenance_categories (name) VALUES ($1) ON CONFLICT ((lower(name))) DO NOTHING", [name]);
        message = added.rowCount ? "mCatAdded" : "mCatExists";
    }
    res.redirect(303, `/admin/maintenance/categories?msg=${message}`);
});

router.post("/maintenance/categories/:id/toggle", async (req, res) => {
    if (isId(req.params.id)) await pool.query("UPDATE maintenance_categories SET active = NOT active WHERE id = $1", [req.params.id]);
    res.redirect(303, "/admin/maintenance/categories");
});

// ---- Files ----

router.get("/maintenance/files/:file", async (req, res) => {
    const file = isId(req.params.file)
        && (await pool.query("SELECT name, mime, data FROM maintenance_files WHERE id = $1", [req.params.file])).rows[0];
    if (!file) return missing(res);
    // PDF files are downloaded; photos open in the browser
    if (file.mime === "application/pdf") res.attachment(file.name);
    res.set({ "Content-Type": file.mime, "X-Content-Type-Options": "nosniff" }).send(file.data);
});

// ---- One record ----

router.get("/maintenance/new", (req, res) => formPage(res));

router.post("/maintenance", readForm, async (req, res) => {
    const values = readQuery(req.body || {});
    const fail = (error) => formPage(res, { values, error, status: 400 });
    const error = await problem(values);
    if (error) return fail(error);
    const { files, error: fileError } = await readFiles(req.files);
    if (fileError) return fail(fileError);
    const id = await transaction(async (db) => {
        const added = (await db.query(
            `INSERT INTO maintenance (title, description, category_id, location, room_id, close_room, priority, issued_on, estimated_cost, notes, custom)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id, room_id`,
            columns(values, await categoryId(db, values)))).rows[0];
        await note(db, added.id, "Query created");
        await assign(db, added.id, values, null);
        await addFiles(db, added.id, files);
        await syncRoom(db, added.room_id, false);
        return added.id;
    });
    detailOf(res, id, "mCreated");
});

// The record named in the address, or nothing
const asked = async (req) => (isId(req.params.id) ? data.find(req.params.id) : undefined);

router.get("/maintenance/:id", async (req, res) => {
    const record = await asked(req);
    if (!record) return missing(res);
    res.render("admin/maintenance-detail", {
        record,
        files: (await pool.query(
            "SELECT id, name, mime, octet_length(data) AS size FROM maintenance_files WHERE maintenance_id = $1 ORDER BY id", [record.id])).rows,
        history: (await pool.query(
            `SELECT to_char(happened_at AT TIME ZONE 'Asia/Kolkata', 'DD-MM-YYYY HH12:MI AM') AS at, note
             FROM maintenance_history WHERE maintenance_id = $1 ORDER BY id DESC`, [record.id])).rows,
    });
});

router.get("/maintenance/:id/edit", async (req, res) => {
    const record = await asked(req);
    if (!record) return missing(res);
    await formPage(res, { record });
});

// The words used in the history for what was changed
const LABELS = { title: "title", description: "description", category_id: "category", location: "location", room_id: "room",
    close_room: "room closing", priority: "priority", issued_on: "date of issue", estimated_cost: "estimated cost", notes: "notes", custom: "own fields" };

router.post("/maintenance/:id/edit", readForm, async (req, res) => {
    const record = await asked(req);
    if (!record) return missing(res);
    const values = readQuery(req.body || {});
    const fail = (error) => formPage(res, { record, values, error, status: 400 });
    const error = await problem(values, record);
    if (error) return fail(error);
    const held = (await pool.query("SELECT count(*)::int AS n FROM maintenance_files WHERE maintenance_id = $1", [record.id])).rows[0].n;
    const { files, error: fileError } = await readFiles(req.files, held);
    if (fileError) return fail(fileError);
    await transaction(async (db) => {
        await db.query("SELECT 1 FROM maintenance WHERE id = $1 FOR UPDATE", [record.id]);
        const before = await data.find(record.id, db);
        const category = await categoryId(db, values);
        const next = columns(values, category);
        const now = [before.title, before.description, before.category_id, before.location, before.room_id && String(before.room_id),
            before.close_room, before.priority, before.issued_on, before.estimated_cost, before.notes, JSON.stringify(before.custom)];
        const changed = Object.values(LABELS).filter((_, i) => String(next[i] ?? "") !== String(now[i] ?? ""));
        await db.query(
            `UPDATE maintenance SET title = $1, description = $2, category_id = $3, location = $4, room_id = $5, close_room = $6,
                    priority = $7, issued_on = $8, estimated_cost = $9, notes = $10, custom = $11, updated_at = now()
             WHERE id = $12`, [...next, record.id]);
        if (changed.length) await note(db, record.id, `Details edited: ${changed.join(", ")}`);
        await assign(db, record.id, values, before);
        await addFiles(db, record.id, files);

        const wasHeld = before.close_room && before.status !== "completed";
        const newRoom = values.room_id ? Number(values.room_id) : null;
        // Rooms are always locked in the same order, so two edits cannot block each other
        for (const room of [...new Set([before.room_id, newRoom])].filter(Boolean).sort((a, b) => a - b)) {
            await syncRoom(db, room, wasHeld && room === before.room_id);
        }
    });
    detailOf(res, record.id, "mSaved");
});

router.post("/maintenance/:id/status", readForm, async (req, res) => {
    if (!isId(req.params.id)) return missing(res);
    const status = text(req.body, "status", 20);
    const remarks = text(req.body, "remarks", 1000);
    const cost = text(req.body, "actual_cost", 12);
    if (!Object.hasOwn(STATUSES, status) || (status === "completed" && !isCost(cost))) {
        return res.status(400).render("admin/message", {
            heading: "Status not changed", text: "Choose a status, and write the cost as a whole number of rupees or leave it empty.",
        });
    }
    const message = await transaction(async (db) => {
        const before = (await db.query("SELECT status, room_id, close_room FROM maintenance WHERE id = $1 FOR UPDATE", [req.params.id])).rows[0];
        if (!before) return "";
        const again = before.status === status;
        if (again && status !== "completed") return "mSame";
        if (status === "completed") {
            // The first completion time is kept when only the remarks or cost are corrected
            await db.query(
                `UPDATE maintenance SET status = 'completed', completed_at = coalesce(completed_at, now()), remarks = $2, actual_cost = $3,
                        updated_at = now() WHERE id = $1`, [req.params.id, remarks, costOrNull(cost)]);
            await note(db, req.params.id, [again ? "Completion details updated." : "Completed.",
                remarks && `Remarks: ${remarks}`, cost !== "" && `Cost: ${rupees(cost)}`].filter(Boolean).join(" "));
        } else {
            await db.query("UPDATE maintenance SET status = $2, completed_at = NULL, updated_at = now() WHERE id = $1", [req.params.id, status]);
            await note(db, req.params.id, `Status changed to ${STATUSES[status]}`);
        }
        await syncRoom(db, before.room_id, before.close_room && before.status !== "completed");
        return "mStatus";
    });
    if (!message) return missing(res);
    detailOf(res, req.params.id, message);
});

router.post("/maintenance/:id/files/:file/remove", async (req, res) => {
    if (!isId(req.params.id) || !isId(req.params.file)) return missing(res);
    const removed = await transaction(async (db) => {
        const file = (await db.query("DELETE FROM maintenance_files WHERE id = $1 AND maintenance_id = $2 RETURNING name",
            [req.params.file, req.params.id])).rows[0];
        if (file) await note(db, req.params.id, `File removed: ${file.name}`);
        return Boolean(file);
    });
    if (!removed) return missing(res);
    detailOf(res, req.params.id, "mFileRemoved");
});

router.use("/maintenance", (err, req, res, next) => {
    if (err.type !== "entity.too.large") return next(err);
    logError("Maintenance upload too large:", err);
    res.status(413).render("admin/message", { heading: "Files too large", text: "Nothing was saved. Choose up to 5 files of 3 MB each." });
});

module.exports = router;
