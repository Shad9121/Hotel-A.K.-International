// How dates and activity entries are shown on admin screens. Times are shown in the hotel's time zone
const dateTime = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });
const dateOnly = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "UTC" });

const formatDateTime = (value) => (value ? dateTime.format(value) : "Never");
// For a calendar date such as 2027-01-10, which has no time zone
const formatDate = (value) => (value ? dateOnly.format(new Date(`${value}T00:00:00Z`)) : "");

const actionLabels = {
    "auth.login": "Signed in",
    "auth.logout": "Signed out",
    "auth.login_failed": "Wrong password entered",
    "auth.locked": "Account locked after wrong passwords",
    "auth.password_changed": "Changed own password",
    "staff.bootstrap": "Super Admin set up from the terminal",
    "staff.created": "Added a staff member",
    "staff.updated": "Edited staff details",
    "staff.roles_changed": "Changed roles",
    "staff.activated": "Turned an account on",
    "staff.deactivated": "Turned an account off",
    "staff.password_reset": "Reset a password",
    "staff.unlocked": "Unlocked an account",
    "role.permissions_changed": "Changed what a role may do",
    "department.created": "Added a department",
    "department.updated": "Edited a department",
};

const actionLabel = (action) => actionLabels[action] || action;

// "jobTitle" is shown as "job title"
const words = (name) => name.replace(/([A-Z])/g, " $1").toLowerCase();

// The extra details of a diary entry in one line
function describeChanges(changes) {
    if (!changes) {
        return "";
    }
    const parts = [
        ["Role", changes.role ? [changes.role] : []],
        ["Roles", changes.roles],
        ["Changed", changes.fields?.map(words)],
        ["Added", changes.added],
        ["Removed", changes.removed],
    ];
    return parts.filter(([, list]) => list?.length).map(([label, list]) => `${label}: ${list.join(", ")}`).join(" · ");
}

// Short state of an account, with the style used to show it
function accountStatus(person) {
    if (!person.isActive) {
        return { label: "Turned off", tone: "off" };
    }
    if (person.locked) {
        return { label: "Locked", tone: "warn" };
    }
    return person.mustChangePassword ? { label: "First login pending", tone: "wait" } : { label: "Active", tone: "ok" };
}

module.exports = { formatDateTime, formatDate, actionLabel, actionLabels, describeChanges, accountStatus };
