// Draws the dashboard graphs from /admin/charts.json
(() => {
    let range = 30;
    let data = null;

    const rupees = (amount) => `₹${Math.round(amount).toLocaleString("en-IN")}`;
    const short = (amount) => (amount >= 100000 ? `₹${+(amount / 100000).toFixed(1)}L`
        : amount >= 1000 ? `₹${+(amount / 1000).toFixed(1)}K` : `₹${amount}`);
    const percent = (value) => `${Math.round(value)}%`;
    const toDate = (text) => new Date(...text.split("-").map((part, index) => Number(part) - (index === 1 ? 1 : 0)));
    const dateText = (point, long) => toDate(point.date).toLocaleDateString("en-IN", range === 12
        ? { month: long ? "long" : "short", ...(long && { year: "numeric" }) }
        : { day: "numeric", month: "short", ...(long && { year: "numeric" }) });

    // Share of rooms that had a booking, and of marked attendance that was present (a half day is half)
    const booked = (point) => (data.totalRooms && point.nights ? Math.min(100, (100 * point.rooms) / (point.nights * data.totalRooms)) : 0);
    const marked = (point) => point.present + point.half + point.leave + point.absent;
    const attended = (point) => (marked(point) ? (100 * (point.present + point.half / 2)) / marked(point) : 0);
    const add = (points) => points.reduce((sum, point) => {
        Object.keys(sum).forEach((name) => (sum[name] += point[name]));
        return sum;
    }, { nights: 0, rooms: 0, money: 0, present: 0, half: 0, leave: 0, absent: 0 });

    function draw(plot, points, { title, value, max, axis, tip, empty }) {
        if (!points.some((point) => value(point) > 0)) {
            plot.innerHTML = `<p class="chart-none">${empty}</p>`;
            return;
        }
        const width = plot.clientWidth;
        const height = plot.clientHeight;
        const left = 40;
        const top = 6;
        const plotWidth = width - left;
        const plotHeight = height - 18 - top;
        const slot = plotWidth / points.length;
        const bar = Math.max(2, Math.min(24, slot - 2));
        const y = (amount) => top + plotHeight - (amount / max) * plotHeight;
        const grid = [0, max / 2, max].map((amount) => `<line x1="${left}" x2="${width}" y1="${y(amount)}" y2="${y(amount)}"/>`
            + `<text x="${left - 6}" y="${y(amount) + 4}" text-anchor="end">${axis(amount)}</text>`).join("");
        const bars = points.map((point, i) => {
            const x = left + i * slot + (slot - bar) / 2;
            const tall = (value(point) / max) * plotHeight;
            const round = Math.min(4, bar / 2, tall);
            return tall > 0
                ? `<path d="M${x} ${top + plotHeight}v${-(tall - round)}q0 ${-round} ${round} ${-round}h${bar - 2 * round}q${round} 0 ${round} ${round}v${tall - round}z"/>`
                : "";
        }).join("");
        const last = points.length - 1;
        const labels = [[0, "start", left], [Math.floor(last / 2), "middle", left + Math.floor(last / 2) * slot + slot / 2], [last, "end", width]]
            .map(([i, anchor, x]) => `<text x="${x}" y="${height - 3}" text-anchor="${anchor}">${dateText(points[i])}</text>`).join("");
        const hits = points.map((point, i) => `<rect data-i="${i}" x="${left + i * slot}" y="${top}" width="${slot}" height="${plotHeight}"/>`).join("");
        plot.innerHTML = `<svg role="img" aria-label="${title}. The table below has each value.">${grid}${bars}${labels}${hits}</svg><div class="chart-tip" hidden></div>`;

        const bubble = plot.querySelector(".chart-tip");
        plot.querySelectorAll("rect").forEach((hit) => {
            hit.addEventListener("pointerenter", () => {
                const i = Number(hit.dataset.i);
                bubble.textContent = `${dateText(points[i], true)}: ${tip(points[i])}`;
                bubble.hidden = false;
                const half = bubble.offsetWidth / 2;
                bubble.style.left = `${Math.min(width - half, Math.max(half, left + i * slot + slot / 2))}px`;
            });
            hit.addEventListener("pointerleave", () => (bubble.hidden = true));
        });
    }

    function render() {
        const box = document.querySelector("#charts");
        if (!box) return;
        box.querySelectorAll("[data-range]").forEach((button) => button.setAttribute("aria-pressed", Number(button.dataset.range) === range));
        if (!data) return;

        const points = range === 12 ? data.months : data.days.slice(-range);
        const span = range === 12 ? "12 months" : `${range} days`;
        const all = add(points);
        const part = (kind, id) => box.querySelector(`[data-${kind}="${id}"]`);
        const headline = (id, known, big, small) => (part("value", id).innerHTML = known ? `${big}<span>${small}</span>` : `–<span>over ${span}</span>`);

        headline("rooms", all.rooms > 0, percent(booked(all)), `average over ${span}`);
        part("note", "rooms").textContent = "Rooms with a booking each night, out of all rooms, counted from your first booking.";
        draw(part("plot", "rooms"), points, {
            title: "Rooms booked", value: booked, max: 100, axis: percent,
            tip: (point) => `${percent(booked(point))} booked`, empty: "No bookings in this period.",
        });

        headline("money", all.money > 0, rupees(all.money), `+ taxes, ${span}`);
        part("note", "money").textContent = "Value of bookings by the day they were made. It is not money received.";
        const highest = Math.max(1, ...points.map((point) => point.money));
        const step = 10 ** Math.floor(Math.log10(highest));
        draw(part("plot", "money"), points, {
            title: "Booking amount", value: (point) => point.money, max: Math.ceil(highest / step) * step, axis: short,
            tip: (point) => `${rupees(point.money)} + taxes`, empty: "No priced bookings in this period. Room prices are set on the Rooms page.",
        });

        headline("staff", marked(all) > 0, percent(attended(all)), `over ${span}`);
        part("note", "staff").innerHTML = marked(all)
            ? `Present <b>${all.present}</b> · Half day <b>${all.half}</b> · Leave <b>${all.leave}</b> · Absent <b>${all.absent}</b>`
            : "A half day counts as half.";
        draw(part("plot", "staff"), points, {
            title: "Staff present", value: attended, max: 100, axis: percent,
            tip: (point) => `${percent(attended(point))} present`, empty: "No attendance marked in this period.",
        });

        box.querySelector("tbody").innerHTML = [...points].reverse().map((point) => `<tr><td>${dateText(point, true)}</td><td>${point.nights ? percent(booked(point)) : "–"}</td>`
            + `<td>${rupees(point.money)}</td><td>${marked(point) ? percent(attended(point)) : "–"}</td></tr>`).join("");
    }

    async function load(box) {
        box.dataset.ready = "yes";
        render();
        try {
            const reply = await fetch("/admin/charts.json", { redirect: "manual" });
            if (!reply.ok) throw new Error("not loaded");
            data = await reply.json();
            render();
        } catch {
            box.querySelectorAll("[data-plot]").forEach((plot) => (plot.innerHTML = `<p class="chart-none">Could not load this graph. Reload the page.</p>`));
        }
    }

    // A new website booking redraws the dashboard, which puts in a new, empty set of graphs
    const check = () => {
        const box = document.querySelector("#charts");
        if (box && !box.dataset.ready) load(box);
    };
    new MutationObserver(check).observe(document.querySelector("main"), { childList: true, subtree: true });
    check();

    document.addEventListener("click", (event) => {
        const button = event.target.closest("#charts [data-range]");
        if (button) {
            range = Number(button.dataset.range);
            render();
        }
    });

    let waiting;
    addEventListener("resize", () => {
        clearTimeout(waiting);
        waiting = setTimeout(render, 150);
    });
    // Labels are measured with the page's own font
    document.fonts.ready.then(render);
})();
