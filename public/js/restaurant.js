// Cart, room PIN and order status on the Restaurant Menu page.
// The cart is only a wish list: the server decides the prices, the total and the room
const slip = document.querySelector("#slip");
const box = document.querySelector("#slip-in");
const shade = document.querySelector("#shade");
const dock = document.querySelector("#dock");
const track = document.querySelector("#track");
const statuses = JSON.parse(slip.dataset.statuses);
const MAX = Number(slip.dataset.max);
const steps = ["pending", "accepted", "preparing", "ready", "out_for_delivery", "delivered"];

const dishes = new Map([...document.querySelectorAll(".dish")].map((el) => [Number(el.dataset.id), {
    id: Number(el.dataset.id), name: el.dataset.name, price: Number(el.dataset.price), available: el.dataset.available === "true",
}]));

let view = "cart";
let me = null; // { guest, orders } once a PIN was accepted
let notice = "";
let error = "";
let sending = false;
let wantStatus = false;
let orderKey = "";
let timer;

// Text typed by people is put into the page as text, never as HTML
const safe = (value) => String(value).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const rupees = (amount) => `₹${amount.toLocaleString("en-IN")}`;

function readCart() {
    let saved;
    try {
        saved = JSON.parse(localStorage.getItem("ak-cart")) || [];
    } catch {
        saved = [];
    }
    const cart = new Map();
    for (const [id, qty] of Array.isArray(saved) ? saved : []) {
        if (dishes.get(id)?.available && Number.isInteger(qty) && qty > 0) {
            cart.set(id, Math.min(qty, MAX));
        } else {
            notice = "A dish that is not available now was taken out of your cart.";
        }
    }
    return cart;
}
const cart = readCart();
const lines = () => [...cart].map(([id, qty]) => ({ ...dishes.get(id), qty }));
const total = () => lines().reduce((sum, line) => sum + line.price * line.qty, 0);
const count = () => [...cart.values()].reduce((sum, qty) => sum + qty, 0);
const save = () => localStorage.setItem("ak-cart", JSON.stringify([...cart]));

const stepper = (id) => {
    const name = safe(dishes.get(id).name);
    return `<span class="qty"><button type="button" data-minus="${id}" aria-label="One less ${name}">−</button><output>${cart.get(id)}</output><button type="button" data-plus="${id}" aria-label="One more ${name}"${cart.get(id) >= MAX ? " disabled" : ""}>+</button></span>`;
};

const orderCard = (order) => `<div class="slip-order">
    <h3>Order #${order.id}</h3>
    <p class="slip-sub">${safe(order.placed)} · ${rupees(order.total)} + taxes</p>
    <p class="slip-items">${order.items.map((item) => `${item.qty} × ${safe(item.name)} (${rupees(item.price)})`).join(", ")}</p>
    ${steps.includes(order.status)
        ? `<ol class="track">${steps.map((step, i) => `<li class="${i < steps.indexOf(order.status) ? "done" : i === steps.indexOf(order.status) ? "now" : ""}"${step === order.status ? ' aria-current="step"' : ""}>${statuses[step]}</li>`).join("")}</ol>`
        : `<p class="slip-error">${statuses[order.status]}. It is not added to your bill. Please call reception if you have a question.</p>`}
</div>`;

function content() {
    const alert = error ? `<p class="slip-error" role="alert">${safe(error)}</p>` : "";
    if (view === "pin") {
        return `<h2>Enter your room PIN</h2><p class="slip-sub">You got this 6 digit PIN at check-in.</p>
            <form id="pin-form"><input class="slip-pin" name="pin" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="off" aria-label="Room PIN" required>
            ${alert}<button class="button"${sending ? " disabled" : ""}>${sending ? "Checking…" : "Verify PIN"}</button></form>
            <button type="button" class="slip-link" data-view="cart">Back to my cart</button>`;
    }
    const who = me ? `<div class="slip-who"><span class="slip-sub">Delivering to</span><b>Room ${safe(me.guest.room)}</b>${safe(me.guest.name)}
        <button type="button" class="slip-link" data-leave>Not your room?</button></div>` : "";
    if (view === "confirm") {
        return `<h2>Check your order</h2>${who}
            ${lines().map((line) => `<div class="slip-line"><span>${line.qty} × ${safe(line.name)}</span><span>${rupees(line.price * line.qty)}</span></div>`).join("")}
            <p class="slip-total"><span>Total</span><b>${rupees(total())} <small>+ taxes</small></b></p>
            <p class="slip-sub">Added to your room bill. Pay at check-out.</p>${alert}
            <button type="button" class="button" data-place${sending ? " disabled" : ""}>${sending ? "Sending…" : "Place order"}</button>
            <button type="button" class="slip-link" data-view="cart">Change my order</button>`;
    }
    if (view === "status") {
        return `<h2>${notice ? safe(notice) : "My orders"}</h2>${who}
            ${me.orders.length ? me.orders.map(orderCard).join("") : '<p class="slip-sub">No order yet.</p>'}
            <button type="button" class="slip-link" data-view="cart">Order something more</button>`;
    }
    return `<h2>Your order</h2>
        ${notice ? `<p class="slip-sub" role="status">${safe(notice)}</p>` : ""}${alert}
        ${cart.size
            ? `${lines().map((line) => `<div class="slip-line"><strong>${safe(line.name)}</strong><span>${rupees(line.price * line.qty)}</span>${stepper(line.id)}<button type="button" class="slip-remove" data-remove="${line.id}" aria-label="Remove ${safe(line.name)}">Remove</button></div>`).join("")}
                <p class="slip-total"><span>Total</span><b>${rupees(total())} <small>+ taxes</small></b></p>
                <button type="button" class="button" data-checkout>Order to my room</button>`
            : '<p class="slip-sub">Your cart is empty. Add a dish from the menu.</p>'}
        ${me?.orders.length ? '<button type="button" class="slip-link" data-view="status">See my orders</button>' : ""}`;
}

function draw() {
    // Keyboard users stay on the button they pressed
    const held = document.activeElement;
    const key = held && ["plus", "minus"].find((name) => held.dataset?.[name]);
    const where = key && (held.closest("#slip") ? "#slip" : "#menu");
    const id = key && held.dataset[key];

    for (const el of document.querySelectorAll(".dish")) {
        const pick = el.querySelector(".dish__pick");
        if (pick) {
            const dish = Number(el.dataset.id);
            pick.innerHTML = cart.has(dish) ? stepper(dish) : `<button type="button" class="dish__add" data-plus="${dish}">Add to cart</button>`;
        }
    }
    box.innerHTML = content();
    const latest = me?.orders[0];
    dock.hidden = !count() && !latest;
    document.querySelector("#dock-count").textContent = count() ? `${count()} ${count() === 1 ? "item" : "items"}` : latest ? `Order #${latest.id}` : "";
    document.querySelector("#dock-total").textContent = count() ? `${rupees(total())} + taxes` : latest ? statuses[latest.status] : "";
    track.hidden = false;
    if (where) document.querySelector(`${where} [data-${key}="${id}"]`)?.focus({ preventScroll: true });
}

function open(on) {
    slip.classList.toggle("is-open", on);
    shade.classList.toggle("is-open", on);
}

function show(next) {
    view = next;
    error = "";
    if (next !== "status") notice = "";
    draw();
    // While orders are on screen, ask for their status every 10 seconds
    clearTimeout(timer);
    if (next === "status") timer = setTimeout(check, 10000);
}

async function ask(address, body) {
    const reply = await fetch(address, body === undefined ? undefined
        : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return { status: reply.status, data: await reply.json() };
}

function signedOut(message) {
    me = null;
    show("pin");
    error = message;
    draw();
}

async function check() {
    try {
        const { status, data } = await ask("/restaurant/me");
        if (status === 401) return signedOut(data.error);
        if (status === 200) {
            me = data;
            draw();
        }
    } catch {
        // The connection dropped: the next check tries again
    }
    if (view === "status") timer = setTimeout(check, 10000);
}

async function place() {
    sending = true;
    error = "";
    draw();
    try {
        const items = lines().map(({ id, qty, price }) => ({ id, qty, price }));
        const { status, data } = await ask("/restaurant/orders", { items, key: orderKey });
        sending = false;
        if (status === 201) {
            me = data;
            cart.clear();
            save();
            notice = `Order #${data.order} placed`;
            return show("status");
        }
        if (status === 401) return signedOut(data.error);
        if (data.priceChanged || data.unavailable) {
            // Fetch the menu again, so the cart shows what is true now
            sessionStorage.setItem("ak-note", data.error);
            return location.reload();
        }
        error = data.error;
    } catch {
        sending = false;
        error = "Your order was not confirmed. Check the connection and press Place order again. It will not be ordered twice.";
    }
    draw();
}

function newKey() {
    return [...crypto.getRandomValues(new Uint8Array(16))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

document.addEventListener("click", async (event) => {
    if (event.target === shade) return open(false);
    const button = event.target.closest("button");
    if (!button || button.closest("#pin-form")) return;
    const { plus, minus, remove, cat, view: next } = button.dataset;
    if (plus) cart.set(Number(plus), Math.min((cart.get(Number(plus)) || 0) + 1, MAX));
    if (minus) {
        const qty = cart.get(Number(minus)) - 1;
        if (qty > 0) cart.set(Number(minus), qty);
        else cart.delete(Number(minus));
    }
    if (remove) cart.delete(Number(remove));
    if (plus || minus || remove) {
        save();
        // A changed cart is a new order
        orderKey = "";
        return view === "cart" ? draw() : show("cart");
    }
    if (cat) return filter(cat);
    if (next) return show(next);
    if ("checkout" in button.dataset) {
        wantStatus = false;
        orderKey ||= newKey();
        return show(me ? "confirm" : "pin");
    }
    if ("place" in button.dataset && !sending) return place();
    if ("leave" in button.dataset) {
        await ask("/restaurant/leave", {}).catch(() => {});
        me = null;
        return show("cart");
    }
    if (button === track) {
        wantStatus = true;
        show(me ? "status" : "pin");
        if (me) check();
        open(true);
        slip.scrollIntoView({ block: "nearest" });
    }
    if (button.id === "dock-open") {
        if (!cart.size && me?.orders.length) show("status");
        open(true);
    }
});

document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") open(false);
});

document.addEventListener("submit", async (event) => {
    if (event.target.id !== "pin-form") return;
    event.preventDefault();
    const pin = event.target.elements.pin.value;
    sending = true;
    error = "";
    draw();
    try {
        const { status, data } = await ask("/restaurant/pin", { pin });
        sending = false;
        if (status === 200) {
            me = data;
            return show(wantStatus || !cart.size ? "status" : "confirm");
        }
        error = data.error;
    } catch {
        sending = false;
        error = "Could not check the PIN. Check the connection and try again.";
    }
    draw();
    box.querySelector(".slip-pin")?.focus();
});

// Category and veg filters
let category = "all";
const vegOnly = document.querySelector("#veg-only");

function filter(next = category) {
    category = next;
    for (const button of document.querySelectorAll("[data-cat]")) button.setAttribute("aria-pressed", String(button.dataset.cat === category));
    let shown = 0;
    for (const group of document.querySelectorAll("[data-group]")) {
        let here = 0;
        for (const dish of group.querySelectorAll(".dish")) {
            const hide = (vegOnly.checked && dish.dataset.veg !== "true") || (category === "all" && dish.classList.contains("dish--again"));
            dish.hidden = hide;
            if (!hide) here += 1;
        }
        group.hidden = !here || (category !== "all" && group.dataset.group !== category);
        if (!group.hidden) shown += here;
    }
    document.querySelector("#no-dish").hidden = shown > 0;
}
vegOnly.addEventListener("change", () => filter());

// A message kept across the reload after a price or availability change
const kept = sessionStorage.getItem("ak-note");
if (kept) {
    notice = kept;
    sessionStorage.removeItem("ak-note");
    open(true);
}
save();
filter();
draw();
// Someone who already typed their PIN stays signed in
ask("/restaurant/me").then(({ status, data }) => {
    if (status === 200) {
        me = data;
        draw();
    }
}).catch(() => {});
