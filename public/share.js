// The page of a link works without this. It adds previews, a search, and dates the way the visitor writes them.
for (const time of document.querySelectorAll("time")) {
    const ends = new Date(time.dateTime);
    const soon = ends - Date.now() < 2 * 24 * 60 * 60 * 1000;
    time.textContent = ends.toLocaleString(undefined, soon ? { weekday: "long", hour: "numeric", minute: "2-digit" } : { day: "numeric", month: "long", year: "numeric" });
}

function make(tag, className, text = "") {
    const one = document.createElement(tag);
    if (className) one.className = className;
    one.textContent = text;
    return one;
}

// ---------- list or grid, and the search ----------
const list = document.querySelector(".files");
const tools = document.querySelector(".tools");
if (tools) {
    const buttons = [...tools.querySelectorAll("[data-view]")];
    const use = (view) => {
        list.classList.toggle("grid", view === "grid");
        for (const one of buttons) one.setAttribute("aria-pressed", String(one.dataset.view === view));
        // A list leaves out large pictures, because it only shows them small
        if (view === "grid") for (const one of list.querySelectorAll("[data-picture]")) {
            const picture = make("img");
            Object.assign(picture, { loading: "lazy", decoding: "async", alt: "", src: one.dataset.picture });
            one.replaceWith(picture);
        }
    };
    const KEY = "devdrop-view"; // The same for every link, as somebody likes it
    try { if (localStorage.getItem(KEY)) use(localStorage.getItem(KEY)); } catch { /* Storage may be off */ }
    for (const one of buttons) one.addEventListener("click", () => {
        use(one.dataset.view);
        try { localStorage.setItem(KEY, one.dataset.view); } catch { /* Then it's only for now */ }
    });
    tools.querySelector("input")?.addEventListener("input", (e) => {
        const wanted = e.target.value.trim().toLowerCase();
        for (const one of list.children) one.hidden = !one.querySelector(".name").textContent.toLowerCase().includes(wanted);
        document.querySelector(".nothing").hidden = Boolean(list.querySelector("li:not([hidden])"));
    });
    tools.hidden = false;
}

// ---------- looking at a file ----------
const viewOf = (link) => link.getAttribute("href").replace(/^(\/s\/[^/]+)\/(view|get)\//, "$1/view/");
/** Shows the file behind a link in `box`, until `signal` ends it. */
async function preview(link, box, signal, autoplay) {
    const { look: kind, name, bytes, about } = link.dataset;
    const path = viewOf(link);
    const say = (text) => {
        const note = make("div", "sorry");
        note.append(make("p", "", text), make("p", "soft", about));
        box.replaceChildren(note);
    };
    box.className = `box ${kind}`;
    if (kind === "none") return say("There’s no preview for this kind of file.");
    if (["picture", "video", "audio"].includes(kind)) {
        const one = make({ picture: "img", video: "video", audio: "audio" }[kind]);
        if (kind === "picture") one.alt = name;
        else Object.assign(one, { controls: true, autoplay, playsInline: true, preload: "metadata" });
        one.addEventListener("error", () => { if (!signal.aborted) say("Your browser can’t show this file."); });
        // Taking the address away ends its download
        signal.addEventListener("abort", () => one.removeAttribute("src"), { once: true });
        one.src = path;
        return box.replaceChildren(one);
    }
    box.replaceChildren(make("p", "wait", "Opening…"));
    try {
        const { look } = await import("/assets/look/look.js");
        const inside = make("div", "inside");
        inside.tabIndex = 0; // So the arrow keys scroll it
        box.append(inside);
        await look(kind, { url: path, bytes: Number(bytes), box: inside, signal });
        if (!signal.aborted) box.querySelector(".wait")?.remove();
    } catch (err) {
        if (signal.aborted) return;
        if (!err.said) console.error(err);
        say(err.said ?? "This file can’t be shown here. It may be damaged.");
    }
}

// A link to a single file shows it right away, unless it's a large one
const only = document.querySelector(".tile[data-look]");
if (only) {
    const open = () => preview(only, only.parentElement, new AbortController().signal, !("now" in only.dataset));
    if ("now" in only.dataset) open();
    else only.addEventListener("click", (e) => { e.preventDefault(); open(); });
}

// Several are shown one after another
if (list?.querySelector("[data-look]")) {
    const viewer = make("dialog", "viewer");
    viewer.setAttribute("aria-label", "Preview");
    const [top, close, steps, box, bar, facts, name, about, get] = [make("div", "top side"), make("button", "close", "Close"), make("div", "steps"), make("div", "box"), make("div", "tray bar side"), make("div", "facts"), make("h2"), make("p"), make("a", "button", "Download")];
    const [back, place, on] = [make("button", "back"), make("span"), make("button", "on")];
    back.setAttribute("aria-label", "File before");
    on.setAttribute("aria-label", "Next file");
    place.setAttribute("aria-live", "polite");
    steps.append(back, place, on);
    top.append(steps, close);
    facts.append(name, about);
    bar.append(facts, get);
    viewer.append(top, box, bar);
    document.body.append(viewer);

    let files = [];
    let now = 0;
    let going = new AbortController();
    const show = (i) => {
        now = i;
        going.abort();
        going = new AbortController();
        const { dataset } = files[now];
        name.textContent = dataset.name;
        about.textContent = dataset.about;
        get.href = viewOf(files[now]).replace("/view/", "/get/");
        place.textContent = `${now + 1} of ${files.length}`;
        back.disabled = now === 0;
        on.disabled = now === files.length - 1;
        preview(files[now], box, going.signal, true);
    };
    list.addEventListener("click", (e) => {
        const link = e.target.closest("[data-look]");
        if (!link || e.ctrlKey || e.metaKey || e.shiftKey) return;
        e.preventDefault();
        files = [...list.querySelectorAll("li:not([hidden]) [data-look]")];
        steps.hidden = files.length < 2;
        show(files.indexOf(link));
        viewer.showModal();
    });
    back.addEventListener("click", () => show(now - 1));
    on.addEventListener("click", () => show(now + 1));
    close.addEventListener("click", () => viewer.close());
    viewer.addEventListener("close", () => { going.abort(); box.replaceChildren(); });
    // On the whole page: what had the focus may be gone with the file before
    document.addEventListener("keydown", (e) => {
        if (!viewer.open || e.target.closest(".cells") || e.altKey || e.shiftKey || document.fullscreenElement) return;
        const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
        if (!by) return;
        // The arrows alone skip in a film or a sound, before its own controls take them
        const played = !e.ctrlKey && !e.metaKey && box.querySelector("video, audio");
        if (played) {
            e.preventDefault();
            e.stopPropagation();
            if (Number.isFinite(played.duration)) played.currentTime = Math.min(played.duration, Math.max(0, played.currentTime + by * 5));
        } else if (files[now + by]) show(now + by);
    }, true);
    // A picture can be wiped away on a phone
    let from = null;
    box.addEventListener("touchstart", (e) => { from = e.touches.length === 1 && box.classList.contains("picture") ? e.touches[0].clientX : null; }, { passive: true });
    box.addEventListener("touchend", (e) => {
        const far = from === null || (globalThis.visualViewport?.scale ?? 1) > 1 ? 0 : e.changedTouches[0].clientX - from;
        const next = now - Math.sign(far);
        if (Math.abs(far) > 50 && files[next]) show(next);
    });
}
