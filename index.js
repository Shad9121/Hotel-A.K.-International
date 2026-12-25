require("dotenv").config({ quiet: true });

const express = require("express");
const path = require("path");
const hotel = require("./data/hotel");
const { fill, findPhoto, usesSamplePhotos } = require("./data/viewHelpers");
const { pool, logError } = require("./db/pool");
const { publicPrices, priceText } = require("./src/prices");
const adminPanel = require("./src/admin/routes");
const { saveEnquiry } = require("./src/enquiries");
const bookingPages = require("./src/booking/routes");
const galleryPages = require("./src/gallery/routes");
const restaurantPages = require("./src/restaurant/routes");

const app = express();
const port = process.env.PORT || 1000;

// Behind the hosting company's proxy, this lets the login limit see each visitor's own address
if (process.env.TRUST_PROXY) {
    app.set("trust proxy", Number(process.env.TRUST_PROXY));
}

app.set("view engine", "ejs");
app.use(express.static(path.join(__dirname, "public")));

// Available in every page template
Object.assign(app.locals, { hotel, fill, findPhoto, usesSamplePhotos, priceText });

app.get("/", async (req, res) => res.render("home", { title: "", page: "home", prices: await publicPrices() }));
app.get("/facilities", (req, res) => res.render("facilities", { title: "Facilities", page: "facilities" }));
app.get("/contact", (req, res) => {
    // Dates and guests chosen in the booking bar. Anything that is not in the expected form is ignored
    const pick = (value, pattern) => (typeof value === "string" && pattern.test(value) ? value : "");
    const stay = {
        arrive: pick(req.query.arrive, /^\d{4}-\d{2}-\d{2}$/),
        leave: pick(req.query.leave, /^\d{4}-\d{2}-\d{2}$/),
        guests: pick(req.query.guests, /^\d{1,2}$/),
    };
    res.render("contact", { title: "Contact", page: "contact", stay, saves: Boolean(pool) });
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

// WhatsApp opens with the message typed, and the visitor presses send. A copy is kept for the admin panel
app.post("/contact", express.urlencoded({ extended: false }), async (req, res) => {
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
    // Name, phone, email and message have their own columns: the rest is kept as question and answer
    const answers = details.slice(4, -1).filter(([, value]) => value);
    await saveEnquiry(req, type, text, answers);
    const lines = details.filter(([, value]) => value).map(([label, value]) => `*${label}:* ${value}`);
    const message = [`*New enquiry – ${hotel.name}*`, "", ...lines].join("\n");
    res.redirect(303, `https://wa.me/${hotel.phone.replace(/\D/g, "")}?text=${encodeURIComponent(message)}`);
});

app.use("/admin", adminPanel);
app.use("/book", bookingPages);
app.use("/gallery", galleryPages);
app.use("/restaurant", restaurantPages);

app.get("/health", async (req, res) => {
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

// Must stay after every other route
app.use((req, res) => res.status(404).render("not-found", { title: "Page not found", page: "" }));

app.listen(port, (err) => {
    if (err) {
        console.error("Could not start the server:", err.code || "", err.message);
        process.exit(1);
    }
    console.log(`server has started on ${port}`);
    checkDatabase();
});
