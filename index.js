require("dotenv").config({ quiet: true });

const express = require("express");
const path = require("path");
const { Pool } = require("pg");
const hotel = require("./data/hotel");
const { fill, findPhoto, usesSamplePhotos } = require("./data/viewHelpers");

const app = express();
const port = process.env.PORT || 1000;

// One shared pool of database connections for the whole app.
// The public pages do not need the database yet, so the site can run without it.
const pool = process.env.DATABASE_URL
    ? new Pool({
        connectionString: process.env.DATABASE_URL,
        connectionTimeoutMillis: 10000,
    })
    : null;

// Log only the code and message: the full error object can contain the connection link
function logError(label, err) {
    console.error(label, err.code || "", err.message || "");
}

// Without this handler, a dropped idle connection would crash the app
if (pool) {
    pool.on("error", (err) => logError("Idle database connection error:", err));
}

app.set("view engine", "ejs");
app.use(express.static(path.join(__dirname, "public")));

// Available in every page template
Object.assign(app.locals, { hotel, fill, findPhoto, usesSamplePhotos });

app.get("/", (req, res) => res.render("home", { title: "", page: "home" }));
app.get("/facilities", (req, res) => res.render("facilities", { title: "Facilities", page: "facilities" }));
app.get("/gallery", (req, res) => res.render("gallery", { title: "Gallery", page: "gallery" }));
app.get("/contact", (req, res) => {
    // Dates and guests chosen in the booking bar. Anything that is not in the expected form is ignored
    const pick = (value, pattern) => (typeof value === "string" && pattern.test(value) ? value : "");
    const stay = {
        arrive: pick(req.query.arrive, /^\d{4}-\d{2}-\d{2}$/),
        leave: pick(req.query.leave, /^\d{4}-\d{2}-\d{2}$/),
        guests: pick(req.query.guests, /^\d{1,2}$/),
    };
    res.render("contact", { title: "Contact", page: "contact", stay });
});

// The questions of each enquiry type, as [field name, label in the WhatsApp message], in form order
const enquiryTypes = {
    room: {
        label: "Room stay",
        fields: [["checkIn", "Check-in"], ["checkOut", "Check-out"], ["adults", "Adults"], ["children", "Children"], ["rooms", "Rooms"], ["roomType", "Room type"]],
    },
    party: {
        label: "Wedding or party",
        fields: [["functionType", "Function"], ["functionDate", "Date"], ["partyGuests", "Guests"], ["dayTime", "Time"], ["catering", "Catering"], ["partyRooms", "Rooms for guests"]],
    },
    meeting: {
        label: "Meeting or conference",
        fields: [["company", "Company"], ["meetingDate", "Date"], ["people", "People"], ["duration", "Duration"], ["food", "Tea or food"], ["meetingRooms", "Rooms for stay"]],
    },
    other: { label: "Something else", fields: [] },
};

// The enquiry is not stored: WhatsApp opens with the message typed, and the visitor presses send
app.post("/contact", express.urlencoded({ extended: false }), (req, res) => {
    const body = req.body || {};
    const text = (name, limit) =>
        typeof body[name] === "string" ? Array.from(body[name].trim()).slice(0, limit).join("") : "";
    const type = Object.hasOwn(enquiryTypes, text("type", 10)) ? text("type", 10) : "room";
    // Only the chosen type's questions go into the message, and unanswered ones are left out
    const details = [
        ["Enquiry", enquiryTypes[type].label],
        ["Full name", text("name", 100)],
        ["Phone", text("phone", 30)],
        ["Email", text("email", 100)],
        // A date field sends 2027-01-10, which is shown as 10-01-2027
        ...enquiryTypes[type].fields.map(([name, label]) =>
            [label, text(name, 100).replace(/^(\d{4})-(\d{2})-(\d{2})$/, "$3-$2-$1")]),
        ["Message", text("message", 1000)],
    ];
    const lines = details.filter(([, value]) => value).map(([label, value]) => `*${label}:* ${value}`);
    const message = [`*New enquiry – ${hotel.name}*`, "", ...lines].join("\n");
    res.redirect(303, `https://wa.me/${hotel.phone.replace(/\D/g, "")}?text=${encodeURIComponent(message)}`);
});

app.get("/health",async (req, res) => {
    if (!pool) {
        return res.status(503).json({ status: "unavailable" });
    }
    try {
        await pool.query("SELECT 1");
        res.json({ status: "ok" });
    } catch (err) {
        logError("Health check failed:", err);
        res.status(503).json({ status: "unavailable" });
    }
});

// Must stay after every other route
app.use((req, res) => res.status(404).render("not-found", { title: "Page not found", page: "" }));

async function checkDatabase() {
    if (!pool) {
        console.warn("DATABASE_URL is missing: running without a database.");
        return;
    }
    try {
        await pool.query("SELECT 1");
        console.log("database connected");
    } catch (err) {
        logError("Could not connect to the database:", err);
    }
}

app.listen(port, (err) => {
    if (err) {
        logError("Could not start the server:", err);
        process.exit(1);
    }
    console.log(`server has started on ${port}`);
    checkDatabase();
});
