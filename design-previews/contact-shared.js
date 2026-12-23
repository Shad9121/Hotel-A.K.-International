// Shared by the four Contact page prototypes: the questions, the type switching and the message preview
const IMG = "../public/images/";

const TYPES = {
    room: { label: "Room stay", photo: "room-suite.webp", alt: "Suite room", line: "Your dates, guests and the room you like" },
    party: { label: "Wedding or party", photo: "celebration-hall.jpeg", alt: "Celebration hall", line: "Our celebration hall, with rooms in the same building" },
    meeting: { label: "Meeting or conference", photo: "conference-room.jpeg", alt: "Conference room", line: "A conference room with a U-shaped table" },
    other: { label: "Something else", photo: "reception.jpeg", alt: "Reception desk", line: "Reception is open 24 hours" },
};

const field = (label, control, wide) => `<label class="f${wide ? " f--wide" : ""}"><span>${label}</span>${control}</label>`;
const input = (name, attrs) => `<input data-label="${name}" ${attrs}>`;
const select = (name, options) =>
    `<select data-label="${name}">${options.map((o) => `<option value="${o === "Choose one" ? "" : o}">${o}</option>`).join("")}</select>`;
const count = (name, min) => input(name, `type="number" min="${min}" max="999" inputmode="numeric"`);
const date = (name) => input(name, 'type="date"');

const GROUPS = {
    room: [
        field("Check-in", date("Check-in")), field("Check-out", date("Check-out")),
        field("Adults", count("Adults", 1)), field("Children", count("Children", 0)),
        field("Number of rooms", count("Rooms", 1)),
        field("Room type", select("Room type", ["Not sure", "Standard Room", "Deluxe Room", "Super Deluxe Room", "Super Deluxe Family Room", "Suite Room"])),
    ],
    party: [
        field("Function type", select("Function", ["Choose one", "Wedding", "Reception", "Engagement", "Birthday", "Other"])),
        field("Function date", date("Date")), field("Guests (roughly)", count("Guests", 1)),
        field("Day or evening", select("Time", ["Choose one", "Day", "Evening", "Not sure"])),
        field("Catering", select("Catering", ["Choose one", "Yes", "No", "Not sure"])),
        field("Rooms for your guests", count("Rooms for guests", 0)),
    ],
    meeting: [
        field("Company name", input("Company", 'autocomplete="organization"'), true),
        field("Meeting date", date("Date")), field("Number of people", count("People", 1)),
        field("How long", select("Duration", ["Choose one", "Half day", "Full day"])),
        field("Tea or food", select("Tea or food", ["Choose one", "Tea and snacks", "Meal", "Both", "Not needed"])),
        field("Rooms for overnight stay", count("Rooms for stay", 0), true),
    ],
};

const CONTACT_FIELDS = [
    field("Full name", input("Full name", 'autocomplete="name" required')),
    field("Phone", input("Phone", 'type="tel" autocomplete="tel" required')),
    field("Email (optional)", input("Email", 'type="email" autocomplete="email"'), true),
].join("");

const MESSAGE_FIELD = field('Message <small class="optional">(optional)</small>', '<textarea data-label="Message" rows="4" maxlength="1000"></textarea>', true);

const WHATSAPP_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 0 0-7.8 13.5L3 21l4.6-1.2A9 9 0 1 0 12 3Z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M9.2 7.8c-.9.6-1.2 1.8-.6 3.2 1.1 2.5 3 4.2 5.4 5 1.3.3 2.4-.3 2.7-1.500l-2.3-1.200-1 1.100c-1.6-.6-2.800-1.800-3.500-3.300l.9-1-1-2.400Z" fill="currentColor"/></svg>`;

const groupsHTML = () => Object.entries(GROUPS)
    .map(([type, fields]) => `<fieldset class="grid" data-group="${type}"><legend class="hide">${TYPES[type].label}</legend>${fields.join("")}</fieldset>`)
    .join("");

// Puts the fields into their places and wires up the type choice and the preview
function setupForm(form, onType = () => {}) {
    const slot = (name, html) => { const el = form.querySelector(`[data-slot="${name}"]`); if (el) el.innerHTML = html; };
    slot("contact", CONTACT_FIELDS);
    slot("groups", groupsHTML());
    slot("message", MESSAGE_FIELD);
    document.querySelectorAll("[data-wa]").forEach((el) => el.insertAdjacentHTML("afterbegin", WHATSAPP_ICON));

    const currentType = () => form.querySelector('input[name="type"]:checked').value;

    function setType() {
        const type = currentType();
        // A disabled group is left out of the message
        form.querySelectorAll("[data-group]").forEach((group) => {
            group.hidden = group.disabled = group.dataset.group !== type;
        });
        const message = form.querySelector('[data-label="Message"]');
        if (message) {
            message.required = type === "other";
            const note = form.querySelector(".optional");
            if (note) note.hidden = message.required;
        }
        onType(type);
    }

    form.addEventListener("change", (event) => { if (event.target.name === "type") setType(); });

    document.body.insertAdjacentHTML("beforeend", `<dialog class="sent"><h2>WhatsApp will open with this message</h2><pre></pre><p>This is a prototype, so nothing is sent.</p><form method="dialog"><button class="btn">Close</button></form></dialog>`);
    const dialog = document.querySelector(".sent");

    form.addEventListener("submit", (event) => {
        event.preventDefault();
        if (event.defaultStepHandled) return;
        const lines = [...form.querySelectorAll("[data-label]")]
            .filter((el) => !el.matches(":disabled") && el.value.trim())
            .map((el) => `${el.dataset.label}: ${el.type === "date" ? el.value.split("-").reverse().join("-") : el.value.trim()}`);
        dialog.querySelector("pre").textContent = ["New enquiry – Hotel A.K. International", "", `Enquiry: ${TYPES[currentType()].label}`, ...lines].join("\n");
        dialog.showModal();
    });

    setType();
}
