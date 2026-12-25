// Ask before cancelling, checking out or deleting
document.addEventListener("submit", (event) => {
    const question = event.target.dataset.confirm;
    if (question && !window.confirm(question)) {
        event.preventDefault();
    }
});

// While the panel is open, look for new website bookings, enquiries and food orders every 10 seconds
let latest = Number(document.body.dataset.latest);
let latestEnquiry = Number(document.body.dataset.latestEnquiry);
let latestOrder = Number(document.body.dataset.latestOrder);
const title = document.title;
let unseen = 0;
let sound;

// Browsers only allow sound after the person has clicked or typed on the page
["pointerdown", "keydown"].forEach((type) => document.addEventListener(type, () => {
    sound = sound || new AudioContext();
    sound.resume();
}, { once: true }));

function beep() {
    if (!sound || sound.state !== "running") {
        return;
    }
    [0, 0.2].forEach((delay) => {
        const tone = sound.createOscillator();
        const volume = sound.createGain();
        tone.frequency.value = 880;
        volume.gain.value = 0.2;
        tone.connect(volume).connect(sound.destination);
        tone.start(sound.currentTime + delay);
        tone.stop(sound.currentTime + delay + 0.12);
    });
}

function announce(text) {
    const note = document.createElement("p");
    const close = document.createElement("button");
    note.className = "notice notice--new";
    note.textContent = text;
    close.type = "button";
    close.className = "plain";
    close.textContent = "Close";
    close.addEventListener("click", () => {
        note.remove();
        unseen = 0;
        document.title = title;
    });
    note.append(close);
    document.querySelector("#alerts").append(note);
}

// Replaces only the lists, so anything half typed in a form stays
const readPage = async (reply) => new DOMParser().parseFromString(await reply.text(), "text/html");
function swap(page) {
    document.querySelectorAll("[data-live]").forEach((part) => {
        const fresh = page.querySelector(`[data-live="${part.dataset.live}"]`);
        if (fresh) {
            part.replaceWith(fresh);
        }
    });
}

let refreshes = 0;
async function refreshLists() {
    const mine = ++refreshes;
    const page = await readPage(await fetch(location.pathname + location.search));
    // A newer search has started since: its answer is the one to show
    if (mine !== refreshes) {
        return;
    }
    swap(page);
}

// Attendance buttons save without reloading the page. One at a time, so quick clicks stay in order
let saving = Promise.resolve();

async function save(address, body, key) {
    try {
        const reply = await fetch(address, { method: "POST", body });
        const page = await readPage(reply);
        // No list in the answer means the login has ended
        if (!reply.ok || !page.querySelector("[data-live]")) {
            location.reload();
            return;
        }
        swap(page);
        const notice = page.querySelector(".notice");
        if (notice) {
            announce(notice.textContent);
        }
        // Keyboard users stay on the button they pressed
        document.querySelector(`[data-key="${key}"]:not(:disabled)`)?.focus();
    } catch {
        announce("Not saved. Check the connection and try again.");
    }
}

document.addEventListener("submit", (event) => {
    // Not sent when the person said no to the question
    if (event.defaultPrevented || !event.target.matches("form[data-inline]")) {
        return;
    }
    event.preventDefault();
    const address = event.target.getAttribute("action");
    const body = new URLSearchParams(new FormData(event.target, event.submitter));
    const key = event.submitter.dataset.key;
    saving = saving.then(() => save(address, body, key));
});

// Shows how a price will read on the website while it is typed
document.querySelectorAll("input[data-price]").forEach((input) => input.addEventListener("input", () => {
    const amount = Math.floor(Number(input.value));
    input.closest("tr").querySelector("output").textContent = amount > 0 ? `₹${amount.toLocaleString("en-IN")} + taxes` : "To be confirmed";
}));

// Choosing a date or month shows it at once
document.querySelectorAll("[data-auto-submit] input").forEach((input) => input.addEventListener("change", () => {
    // While a year is still being typed it reads as 0002, 0020, ...
    if (input.value >= "2000") {
        input.form.requestSubmit();
    }
}));

async function check() {
    try {
        const reply = await fetch(`/admin/latest?after=${latest}&enquiry=${latestEnquiry}&order=${latestOrder}`, { redirect: "manual" });
        if (reply.type === "opaqueredirect") {
            announce("You have been logged out. Reload the page and log in again.");
            return;
        }
        if (reply.ok) {
            const data = await reply.json();
            const arrived = data.bookings.length + data.enquiries.length + data.orders.length;
            if (arrived) {
                latest = data.latest;
                latestEnquiry = data.latestEnquiry;
                latestOrder = data.latestOrder;
                data.orders.forEach((o) => announce(`New food order: room ${o.room}, ₹${o.total.toLocaleString("en-IN")}`));
                data.bookings.forEach((b) => announce(`New website booking: ${b.name}, ${b.room}, arriving ${b.arrive}`));
                data.enquiries.forEach((e) => announce(`New enquiry: ${e.name}, ${e.type}`));
                unseen += arrived;
                document.title = `(${unseen}) ${title}`;
                beep();
                await refreshLists();
            }
        }
    } catch {
        // The connection dropped: the next check tries again
    }
    setTimeout(check, 10000);
}

if (document.body.dataset.latest !== undefined) {
    setTimeout(check, 10000);
}

// Search the bookings while typing
const filters = document.querySelector("#filters");

if (filters) {
    let waiting;
    const apply = () => {
        clearTimeout(waiting);
        waiting = setTimeout(async () => {
            history.replaceState(null, "", `${location.pathname}?${new URLSearchParams(new FormData(filters))}`);
            try {
                await refreshLists();
            } catch {
                announce("Could not search. Check the connection and try again.");
            }
        }, 250);
    };
    filters.addEventListener("input", apply);
    filters.addEventListener("submit", (event) => {
        event.preventDefault();
        apply();
    });
    document.querySelector("#clear").addEventListener("click", (event) => {
        event.preventDefault();
        ["q", "from", "to"].forEach((name) => (filters.elements[name].value = ""));
        filters.elements.show.value = "current";
        apply();
    });
}

// Gallery: make the chosen photo smaller in the browser, then send it
const photoForm = document.querySelector("#photo-form");

// Redrawing also removes hidden details such as where the photo was taken
async function shrink(file, longest = 1600) {
    const picture = await createImageBitmap(file);
    const scale = Math.min(1, longest / Math.max(picture.width, picture.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(picture.width * scale);
    canvas.height = Math.round(picture.height * scale);
    const drawing = canvas.getContext("2d");
    drawing.fillStyle = "#fff";
    drawing.fillRect(0, 0, canvas.width, canvas.height);
    drawing.drawImage(picture, 0, 0, canvas.width, canvas.height);
    return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
}

if (photoForm) {
    const { file, caption, category, newCategory } = photoForm.elements;
    const button = photoForm.querySelector("button");
    category.addEventListener("change", () => {
        document.querySelector("#new-category").hidden = category.value !== "";
    });
    file.addEventListener("change", () => {
        const box = document.querySelector("#preview");
        box.textContent = "";
        if (file.files[0]) {
            const picture = new Image();
            picture.src = URL.createObjectURL(file.files[0]);
            picture.alt = "Chosen photo";
            box.append(picture);
        }
    });
    photoForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        button.disabled = true;
        button.textContent = "Adding…";
        try {
            const query = new URLSearchParams({ caption: caption.value, category: category.value || newCategory.value });
            const reply = await fetch(`/admin/gallery?${query}`, {
                method: "POST", redirect: "manual", headers: { "Content-Type": "image/jpeg" }, body: await shrink(file.files[0]),
            });
            if (reply.ok) {
                location.href = "/admin/gallery?msg=photoAdded";
                return;
            }
            if (reply.type === "opaqueredirect") {
                location.reload();
                return;
            }
            announce((await reply.json()).error);
        } catch {
            announce("The photo could not be added. Use a JPEG, PNG or WebP file.");
        }
        button.disabled = false;
        button.textContent = "Add photo";
    });
}

// Offers: shows what one room will cost while the discount is being typed
const offerForm = document.querySelector(".offer-form");

if (offerForm) {
    const rupees = (amount) => `₹${amount.toLocaleString("en-IN")}`;
    const example = () => {
        const room = offerForm.querySelector("input[name='rooms']:checked:not([data-usual=''])");
        const amount = Math.floor(Number(offerForm.elements.amount.value));
        const usual = Number(room?.dataset.usual);
        const now = offerForm.elements.kind.value === "percent" ? Math.round(usual * (100 - amount) / 100) : usual - amount;
        offerForm.querySelector("[data-example]").textContent = room && amount > 0 && now >= 1
            ? `Example: ${room.dataset.room} will show ${rupees(now)} instead of ${rupees(usual)} per night.` : "";
    };
    offerForm.addEventListener("input", example);
    example();
}

// Edit booking: shows the new total and which rooms are free while the form is changed. The server checks everything again
const editForm = document.querySelector("#edit-form");

if (editForm) {
    const was = JSON.parse(editForm.dataset.was);
    const others = JSON.parse(editForm.dataset.others);
    const fields = editForm.elements;
    const tiles = [...editForm.querySelectorAll("input[name='room_id']")];
    const staying = was.status === "checked_in";
    const rupees = (amount) => (amount === null ? "Not set" : `₹${amount.toLocaleString("en-IN")}`);
    const dmy = (iso) => (iso ? iso.split("-").reverse().join("-") : "Not set");
    const dayName = (iso) => (iso ? new Date(iso).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }) : "");
    const nights = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000) || 0;
    const addDays = (iso, count) => new Date(Date.parse(iso) + count * 86400000).toISOString().slice(0, 10);
    const oldCount = nights(was.check_in, was.check_out);
    const oldTotal = was.price_per_night === null ? null : was.price_per_night * oldCount;

    // Text is set as text, so nothing typed by a person is read as HTML
    const make = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
    const row = (label, before, after) => {
        const line = document.createElement("div");
        const value = document.createElement("dd");
        if (before !== after) {
            line.className = "changed";
            value.append(make("s", before));
        }
        value.append(String(after));
        line.append(make("dt", label), value);
        return line;
    };

    function update() {
        const from = fields.check_in.value;
        const to = fields.check_out.value;
        const count = from && to ? Math.max(nights(from, to), 0) : 0;
        fields.check_out.min = from ? addDays(from, 1) : "";

        editForm.querySelector("[data-day='check_in']").textContent = dayName(from) + (staying ? ". Fixed, because the guest has checked in." : "");
        editForm.querySelector("[data-day='check_out']").textContent = dayName(to);
        document.querySelector("#count").textContent = `${count} ${count === 1 ? "night" : "nights"}`;
        editForm.querySelector("[data-step='-1']").disabled = count <= 1 || addDays(to, -1) < was.today;
        editForm.querySelector("[data-step='1']").disabled = !to;

        const taken = (room) => count > 0 && others.some((b) => b.room === room && b.from < to && from < b.to);
        for (const tile of tiles) {
            const busy = taken(Number(tile.value));
            tile.disabled = busy || Boolean(tile.dataset.blocked);
            tile.nextElementSibling.querySelector("small").textContent = busy ? "Booked"
                : tile.dataset.blocked || (Number(tile.value) === was.room_id ? "Current room" : "Free");
        }

        const tile = tiles.find((input) => input.checked);
        const sameType = !tile || tile.dataset.type === was.type;
        const price = sameType ? was.price_per_night : Number(tile.dataset.price) || null;
        const room = tile ? tile.dataset.number : "Not chosen";
        const total = price === null ? null : price * count;

        const problem = count < 1 ? "Check-out must be after check-in."
            : !staying && from !== was.check_in && from < was.today ? "Check-in cannot be before today."
            : to !== was.check_out && to < was.today ? "Check-out cannot be before today."
            : !tile ? "Choose a room."
            : taken(Number(tile.value)) ? `Room ${room} is booked on these dates. Pick a free room or change the dates.`
            : tile.dataset.blocked ? `Room ${room} cannot be used now (${tile.dataset.blocked}). Pick another room.`
            : "";

        const gap = total === null || oldTotal === null ? null : total - oldTotal;
        const change = gap === null ? "" : gap > 0 ? `${rupees(gap)} more than before` : gap < 0 ? `${rupees(-gap)} less than before` : "Same as before";
        const note = change ? `${change} (taxes extra)` : "Taxes extra";

        for (const shown of document.querySelectorAll("[data-total]")) {
            if (shown.textContent !== rupees(total)) {
                shown.classList.remove("flash");
                void shown.offsetWidth;
                shown.classList.add("flash");
                shown.textContent = rupees(total);
            }
        }
        const diff = document.querySelector("#diff");
        diff.textContent = note;
        diff.classList.toggle("moved", Boolean(gap));
        document.querySelector("#dock-note").textContent = problem ? "Check the room and dates" : note;

        document.querySelector("#summary").replaceChildren(
            row("Room", was.room, room),
            row("Nights", oldCount, count),
            row("Price a night", rupees(was.price_per_night), rupees(price)),
            row("Check-out", dmy(was.check_out), dmy(to)),
        );

        const why = [];
        if (!sameType) {
            why.push("The room type changed, so the new room's price applies.");
            // The guest has already slept here at the old price, so say that those nights change too
            if (staying && was.check_in < was.today) why.push("It applies to every night of this stay, including the nights already spent.");
            if (was.offer_name) why.push(`The offer "${was.offer_name}" no longer applies.`);
        } else if (was.offer_name) {
            why.push(`Offer: ${was.offer_name}`);
        }
        if (staying && tile && Number(tile.value) !== was.room_id) why.push(`Room ${was.room} will be marked Cleaning.`);
        document.querySelector("#why").textContent = why.join(" ");

        const warning = document.querySelector("#problem");
        warning.textContent = problem;
        warning.hidden = !problem;

        const changed = ["guest_name", "phone", "check_in", "check_out", "adults", "children", "note"]
            .some((name) => fields[name].value !== String(was[name])) || Number(tile?.value) !== was.room_id;
        for (const save of document.querySelectorAll("[data-save]")) {
            save.disabled = Boolean(problem) || !changed;
        }
    }

    for (const button of editForm.querySelectorAll("[data-step]")) {
        button.addEventListener("click", () => {
            fields.check_out.value = addDays(fields.check_out.value, Number(button.dataset.step));
            update();
        });
    }
    editForm.addEventListener("input", update);
    update();
}

// Restaurant: show the chosen dish photo, then save the dish and send its photo after it
const dishForm = document.querySelector("#dish-form");

if (dishForm) {
    const { file } = dishForm.elements;
    const button = dishForm.querySelector("button");
    const label = button.textContent;
    file.addEventListener("change", () => {
        if (file.files[0]) {
            const picture = new Image();
            picture.src = URL.createObjectURL(file.files[0]);
            picture.alt = "Chosen photo";
            document.querySelector("#photo-box").replaceChildren(picture);
        }
    });
    dishForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        button.disabled = true;
        button.textContent = "Saving\u2026";
        const fail = (message) => {
            announce(message);
            button.disabled = false;
            button.textContent = label;
        };
        try {
            const body = new URLSearchParams(new FormData(dishForm));
            body.delete("file");
            // Read the photo before saving, so a file that cannot be used saves nothing
            const photo = file.files[0] ? await shrink(file.files[0], 900) : null;
            const reply = await fetch(dishForm.action, { method: "POST", redirect: "manual", headers: { Accept: "application/json" }, body });
            if (reply.type === "opaqueredirect") {
                location.reload();
                return;
            }
            const saved = await reply.json().catch(() => ({}));
            if (!reply.ok) {
                fail(saved.error || "The dish could not be saved.");
                return;
            }
            // From now on the form changes this dish, so pressing Save again cannot add it twice
            dishForm.action = `/admin/restaurant/dishes/${saved.id}`;
            if (photo) {
                const sent = await fetch(`${dishForm.action}/photo`, { method: "POST", redirect: "manual", headers: { "Content-Type": "image/jpeg" }, body: photo });
                if (!sent.ok) {
                    fail("The dish is saved, but its photo could not be added. Press Save again.");
                    return;
                }
            }
            location.href = "/admin/restaurant?msg=dishSaved";
        } catch {
            fail("Not saved. Check the connection, and use a JPEG, PNG or WebP photo.");
        }
    });
}
