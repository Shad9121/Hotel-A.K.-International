const menuButton = document.querySelector(".menu-button");
const siteNav = document.querySelector(".site-nav");

function setMenu(open) {
    menuButton.setAttribute("aria-expanded", String(open));
    menuButton.textContent = open ? "Close" : "Menu";
    siteNav.classList.toggle("is-open", open);
}

menuButton.addEventListener("click", () => {
    setMenu(menuButton.getAttribute("aria-expanded") !== "true");
});

document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && siteNav.classList.contains("is-open")) {
        setMenu(false);
        menuButton.focus();
    }
});

// Booking bar: start from tomorrow and never let "Leave" come before "Arrive"
const arrive = document.querySelector("#arrive");
const leave = document.querySelector("#leave");

function dayAfter(date, days) {
    const next = new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
    const pad = (number) => String(number).padStart(2, "0");
    return `${next.getFullYear()}-${pad(next.getMonth() + 1)}-${pad(next.getDate())}`;
}

function updateLeave() {
    if (!arrive.value) {
        return;
    }
    leave.min = dayAfter(new Date(`${arrive.value}T00:00`), 1);
    if (!leave.value || leave.value < leave.min) {
        leave.value = leave.min;
    }
}

if (arrive && leave) {
    arrive.min = dayAfter(new Date(), 0);
    arrive.value = arrive.value || dayAfter(new Date(), 1);
    updateLeave();
    arrive.addEventListener("change", updateLeave);
}

// Contact form: show only the questions for the chosen enquiry type.
// Without JavaScript every group stays visible under its own title
const enquiry = document.querySelector(".enquiry");

if (enquiry) {
    const message = enquiry.querySelector("#message");

    // A disabled group is not sent with the form
    function showQuestions() {
        const type = enquiry.querySelector("input[name='type']:checked").value;
        enquiry.querySelectorAll("[data-group]").forEach((group) => {
            group.hidden = group.disabled = group.dataset.group !== type;
        });
        message.required = type === "other";
        enquiry.querySelector(".message-optional").hidden = message.required;
    }

    enquiry.querySelectorAll(".group__title").forEach((title) => title.classList.add("visually-hidden"));
    enquiry.addEventListener("change", (event) => {
        if (event.target.name === "type") {
            showQuestions();
        }
    });
    showQuestions();
}

// Room photos: tapping a small photo shows it large
document.querySelectorAll(".room__thumbs").forEach((strip) => {
    const main = strip.parentElement.querySelector(".room__shot .photo");
    strip.addEventListener("click", (event) => {
        const chosen = event.target.closest("button");
        if (!chosen) {
            return;
        }
        main.src = chosen.querySelector("img").getAttribute("src");
        strip.querySelectorAll("button").forEach((button) => button.setAttribute("aria-pressed", String(button === chosen)));
    });
});

// Gallery: filter the photos by category, and show one large when it is tapped
const viewer = document.querySelector(".viewer");

if (viewer) {
    const filters = document.querySelectorAll("[data-filter]");
    const figures = [...document.querySelectorAll(".gallery figure")];
    const large = viewer.querySelector("img");
    let shown = figures;
    let position = 0;

    // Moves through the photos of the chosen category only, round and round
    function showPhoto(index) {
        position = (index + shown.length) % shown.length;
        const photo = shown[position].querySelector("img");
        large.src = photo.src;
        large.alt = photo.alt;
        viewer.querySelector("p").textContent = `${photo.alt} · ${position + 1} of ${shown.length}`;
    }

    filters.forEach((filter) => filter.addEventListener("click", () => {
        const chosen = filter.dataset.filter;
        filters.forEach((button) => button.setAttribute("aria-pressed", String(button === filter)));
        figures.forEach((figure) => {
            figure.hidden = chosen !== "All" && figure.dataset.category !== chosen;
        });
        shown = figures.filter((figure) => !figure.hidden);
    }));

    document.querySelector(".gallery").addEventListener("click", (event) => {
        const link = event.target.closest("a");
        // A photo that is still missing has nothing to enlarge
        if (!link || !link.querySelector("img")) {
            return;
        }
        event.preventDefault();
        showPhoto(shown.indexOf(link.closest("figure")));
        viewer.showModal();
    });

    viewer.addEventListener("click", (event) => {
        if (event.target === viewer || event.target.closest("[data-close]")) {
            viewer.close();
        }
        const arrow = event.target.closest("[data-step]");
        if (arrow) {
            showPhoto(position + Number(arrow.dataset.step));
        }
    });

    viewer.addEventListener("keydown", (event) => {
        const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
        if (step) {
            showPhoto(position + step);
        }
    });
}

// Tabs (facilities page and the home page room chooser). Without JavaScript every section stays visible, one below the other
const tabs = [...document.querySelectorAll("[role='tab']")];

function showTab(selected) {
    tabs.forEach((tab) => {
        const on = tab === selected;
        tab.setAttribute("aria-selected", String(on));
        tab.tabIndex = on ? 0 : -1;
        document.getElementById(tab.getAttribute("aria-controls")).hidden = !on;
    });
}

tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => {
        showTab(tab);
        history.replaceState(null, "", `#${tab.getAttribute("aria-controls")}`);
    });
    tab.addEventListener("keydown", (event) => {
        const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
        if (step) {
            const next = tabs[(index + step + tabs.length) % tabs.length];
            next.focus();
            next.click();
        }
    });
});

if (tabs.length) {
    document.querySelectorAll(".tab-panel__title").forEach((title) => title.classList.add("visually-hidden"));
    showTab(tabs.find((tab) => `#${tab.getAttribute("aria-controls")}` === location.hash) || tabs.find((tab) => tab.getAttribute("aria-selected") === "true") || tabs[0]);
}

// "Good to know" on the home page: show one topic of questions at a time
const topics = [...document.querySelectorAll("[data-topic]")];

function showTopic(selected) {
    topics.forEach((button) => {
        const on = button === selected;
        button.setAttribute("aria-pressed", String(on));
        document.getElementById(button.getAttribute("aria-controls")).hidden = !on;
    });
}

topics.forEach((button) => button.addEventListener("click", () => showTopic(button)));

if (topics.length) {
    showTopic(topics[0]);
}

// Offer popup on the booking pages: opens by itself once per visit, the strip opens it again
const offer = document.querySelector("dialog.offer");

if (offer) {
    // The box itself takes the focus, so no button looks chosen before the guest does anything
    const openOffer = () => {
        offer.showModal();
        offer.focus();
    };
    document.querySelector("[data-offer-open]").addEventListener("click", openOffer);
    offer.addEventListener("click", (event) => {
        const box = offer.getBoundingClientRect();
        // A tap on the dark area around the box closes it
        const outside = event.target === offer && (event.clientX < box.left || event.clientX > box.right
            || event.clientY < box.top || event.clientY > box.bottom);
        if (outside || event.target.closest("[data-offer-close]")) {
            offer.close();
        }
    });

    // Storage can be switched off in private windows: then the popup opens on each of these pages
    let seen = "";
    try {
        seen = sessionStorage.getItem("offer-seen");
    } catch {}
    if (offer.hasAttribute("data-auto") && seen !== offer.dataset.offer) {
        setTimeout(() => {
            openOffer();
            try {
                sessionStorage.setItem("offer-seen", offer.dataset.offer);
            } catch {}
        }, 350);
    }
}
