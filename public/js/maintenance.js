// Makes the Maintenance forms easier to use. The server checks everything again.
// shrink() comes from admin.js, which is loaded first
const maintenanceForm = document.querySelector("#m-form");

if (maintenanceForm) {
    const fields = maintenanceForm.elements;
    const submit = document.querySelector("button[form='m-form']");

    // Shows only the boxes that belong to what has been chosen
    function arrange() {
        const newCategory = fields.category_id.value === "new";
        document.querySelector("#m-new-category").hidden = !newCategory;
        fields.new_category.required = newCategory;

        const room = fields.room_id.selectedOptions[0];
        document.querySelector("#m-close").hidden = !room.value;
        const warning = document.querySelector("#m-room-warning");
        const bookings = Number(room.dataset.bookings);
        warning.hidden = !(fields.close_room.checked && bookings);
        warning.textContent = bookings
            ? `Room ${room.dataset.number} has ${bookings} current or upcoming ${bookings === 1 ? "booking" : "bookings"}. Closing it does not cancel them: move them with Edit on the Bookings page.` : "";

        const kind = fields.assign.value;
        maintenanceForm.querySelectorAll("[data-kind]").forEach((part) => (part.hidden = part.dataset.kind !== kind));
        fields.staff_id.required = kind === "staff";
        fields.tech_name.required = fields.tech_phone.required = kind === "external";
    }
    maintenanceForm.addEventListener("input", arrange);
    arrange();

    const rows = maintenanceForm.querySelector("#m-custom");
    const addField = maintenanceForm.querySelector("[data-add-field]");
    const blank = rows.lastElementChild?.cloneNode(true);
    addField.addEventListener("click", () => {
        if (rows.children.length >= 10 || !blank) return;
        const row = blank.cloneNode(true);
        row.querySelectorAll("input").forEach((input) => (input.value = ""));
        rows.append(row);
        row.querySelector("input").focus();
    });
    rows.addEventListener("click", (event) => {
        if (event.target.closest("[data-remove]")) event.target.closest(".custom").remove();
    });

    // Photos are made smaller before they are sent. PDF files go as they are
    fields.files?.addEventListener("change", async () => {
        const box = fields.files;
        const message = maintenanceForm.querySelector(".m-file-error");
        const chosen = [...box.files];
        message.textContent = "";
        if (chosen.length > Number(box.dataset.room)) {
            box.value = "";
            message.textContent = `Choose no more than ${box.dataset.room} files.`;
            return;
        }
        submit.disabled = true;
        const ready = new DataTransfer();
        for (const file of chosen) {
            let next = file;
            if (file.type.startsWith("image/")) {
                try {
                    next = new File([await shrink(file)], file.name.replace(/\.\w+$/, ".jpg"), { type: "image/jpeg" });
                } catch {
                    message.textContent = `"${file.name}" could not be read as a photo and was left out.`;
                    continue;
                }
            }
            if (next.size > 3 * 1024 * 1024) {
                message.textContent = `"${file.name}" is larger than 3 MB and was left out.`;
                continue;
            }
            ready.items.add(next);
        }
        box.files = ready.files;
        submit.disabled = false;
    });

    // A double click must not save the same query twice
    maintenanceForm.addEventListener("submit", () => (submit.disabled = true));
    window.addEventListener("pageshow", () => (submit.disabled = false));
}

// Remarks and cost are asked only for completed work
const statusForm = document.querySelector("#m-status");

if (statusForm) {
    const finish = document.querySelector("#m-finish");
    const arrange = () => (finish.hidden = statusForm.elements.status.value !== "completed");
    statusForm.addEventListener("input", arrange);
    arrange();
}

document.querySelector("[data-print]")?.addEventListener("click", () => window.print());
