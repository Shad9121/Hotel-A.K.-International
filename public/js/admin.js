// Ask before cancelling, checking out or deleting
document.addEventListener("submit", (event) => {
    const question = event.target.dataset.confirm;
    if (question && !window.confirm(question)) {
        event.preventDefault();
    }
});

// While the panel is open, look for new website bookings every 10 seconds
let latest = Number(document.body.dataset.latest);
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
let refreshes = 0;
async function refreshLists() {
    const mine = ++refreshes;
    const page = new DOMParser().parseFromString(await (await fetch(location.pathname + location.search)).text(), "text/html");
    // A newer search has started since: its answer is the one to show
    if (mine !== refreshes) {
        return;
    }
    document.querySelectorAll("[data-live]").forEach((part) => {
        const fresh = page.querySelector(`[data-live="${part.dataset.live}"]`);
        if (fresh) {
            part.replaceWith(fresh);
        }
    });
}

async function check() {
    try {
        const reply = await fetch(`/admin/latest?after=${latest}`, { redirect: "manual" });
        if (reply.type === "opaqueredirect") {
            announce("You have been logged out. Reload the page and log in again.");
            return;
        }
        if (reply.ok) {
            const data = await reply.json();
            if (data.bookings.length) {
                latest = data.latest;
                data.bookings.forEach((b) => announce(`New website booking: ${b.name}, ${b.room}, arriving ${b.arrive}`));
                unseen += data.bookings.length;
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
async function shrink(file) {
    const picture = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(picture.width, picture.height));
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
