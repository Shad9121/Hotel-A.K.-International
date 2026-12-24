// Finding bookings, and turning the result into a file that Excel opens
const showOptions = {
    current: { label: "Current bookings", where: "b.status IN ('booked', 'checked_in')" },
    all: { label: "All bookings", where: "true" },
    checked_out: { label: "Checked out", where: "b.status = 'checked_out'" },
    cancelled: { label: "Cancelled", where: "b.status = 'cancelled'" },
};

const isDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value)
    && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().startsWith(value);

function readFilters(query) {
    const value = (name) => (typeof query[name] === "string" ? query[name].trim().slice(0, 60) : "");
    return {
        q: value("q"),
        show: Object.hasOwn(showOptions, value("show")) ? value("show") : "current",
        from: isDate(value("from")) ? value("from") : "",
        to: isDate(value("to")) ? value("to") : "",
    };
}

// Returns the SQL condition and its values. What the user typed only ever goes into the values
function bookingWhere({ q, show, from, to }) {
    const where = [showOptions[show].where];
    const params = [];
    const add = (value) => `$${params.push(value)}`;
    if (q) {
        const like = add(`%${q.replace(/[\\%_]/g, "\\$&")}%`);
        const any = [`b.guest_name ILIKE ${like}`, `r.number ILIKE ${like}`, `o.reference ILIKE ${like}`];
        const digits = q.replace(/\D/g, "");
        if (digits.length >= 3 && /^[+\d ()-]+$/.test(q)) {
            any.push(`regexp_replace(b.phone, '\\D', '', 'g') LIKE ${add(`%${digits}%`)}`);
        }
        where.push(`(${any.join(" OR ")})`);
    }
    // Stays that touch the chosen dates
    if (from) where.push(`b.check_out > ${add(from)}::date`);
    if (to) where.push(`b.check_in <= ${add(to)}::date`);
    return { where: where.join(" AND "), params };
}

// A tab in front keeps Excel from reading a cell as a formula, or a phone number as a number
const cell = (value, asText = false) => {
    let text = String(value ?? "");
    if (text && (asText || /^[=+\-@\t\r]/.test(text))) text = `\t${text}`;
    return `"${text.replace(/"/g, '""')}"`;
};

function toCsv(bookings, { roomTypes, statuses, idTypes }) {
    const head = ["Booking no", "Guest", "Phone", "Room", "Room type", "Check-in", "Check-out", "Nights", "Adults", "Children",
        "Status", "Source", "City", "Email", "Address", "ID type", "Arrival time", "Note", "Price per night", "Amount before tax", "Offer"];
    const rows = bookings.map((b) => [
        cell(b.reference), cell(b.guest_name), cell(b.phone, true), cell(b.room), cell(roomTypes[b.type] || b.type),
        cell(b.check_in), cell(b.check_out), cell(b.nights), cell(b.adults), cell(b.children), cell(statuses[b.status]),
        cell(b.reference ? "Website" : "Front desk"), cell(b.city), cell(b.email), cell(b.address),
        cell(idTypes[b.id_type]), cell(b.arrival_time), cell(b.note), cell(b.price_per_night), cell(b.amount), cell(b.offer_name),
    ]);
    // The mark at the start tells Excel the file is UTF-8, so Hindi names show correctly
    return `\uFEFF${[head.map((name) => cell(name)), ...rows].map((row) => row.join(",")).join("\r\n")}`;
}

module.exports = { showOptions, readFilters, bookingWhere, toCsv, isDate, cell };
