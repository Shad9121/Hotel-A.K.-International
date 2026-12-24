// Small helpers for staff screens. Everything still works without them

// Ask before actions that sign someone out or replace their password
document.addEventListener("submit", (event) => {
    const question = event.target.dataset.confirm;
    if (question && !window.confirm(question)) {
        event.preventDefault();
    }
});

// Clicking the temporary password selects all of it, ready to copy
document.addEventListener("focusin", (event) => {
    if (event.target.matches("[data-select]")) {
        event.target.select();
    }
});
