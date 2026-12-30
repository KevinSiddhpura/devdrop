// The page of a link works without this. It adds a way to look through pictures, and dates the way the visitor writes them.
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

// ---------- list or grid ----------
const list = document.querySelector(".files");
const tools = document.querySelector(".tools");
if (tools && list.children.length > 1) {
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
    tools.hidden = false;
}

// ---------- looking at files, one after another ----------
const files = [...document.querySelectorAll("[data-look]")];
for (const one of files) one.hidden = false;
if (files.length) {
    const viewer = make("dialog", "viewer");
    viewer.setAttribute("aria-label", "Preview");
    const [bar, name, steps, get, close, box] = [make("div", "bar"), make("p", "title"), make("div", "steps"), make("a", "get", "Download"), make("button", "close", "Close"), make("div", "box")];
    const [back, count, on] = [make("button", "back"), make("span"), make("button", "on")];
    back.setAttribute("aria-label", "File before");
    on.setAttribute("aria-label", "Next file");
    count.setAttribute("aria-live", "polite");
    steps.append(back, count, on);
    steps.hidden = files.length < 2;
    bar.append(name, steps, get, close);
    viewer.append(bar, box);
    document.body.append(viewer);

    let now = 0;
    let going = new AbortController();
    const say = (text, about) => {
        const note = make("div", "none");
        const download = make("a", "button", "Download");
        download.href = get.href;
        note.append(make("p", "", text), make("p", "soft", about), download);
        box.replaceChildren(note);
    };
    const show = async (i) => {
        now = Math.min(files.length - 1, Math.max(0, i));
        going.abort();
        going = new AbortController();
        const { signal } = going;
        const { look: kind, name: called, bytes, about } = files[now].dataset;
        const path = files[now].getAttribute("href").replace(/^(\/s\/[^/]+)\/(view|get)\//, "$1/view/");
        name.textContent = called;
        name.title = called;
        get.href = path.replace("/view/", "/get/");
        count.textContent = `${now + 1} of ${files.length}`;
        back.disabled = now === 0;
        on.disabled = now === files.length - 1;
        box.className = `box ${kind}`;
        if (kind === "none") return say("There’s no preview for this kind of file.", about);
        if (["picture", "video", "audio"].includes(kind)) {
            const one = make({ picture: "img", video: "video", audio: "audio" }[kind]);
            if (kind === "picture") one.alt = called;
            else Object.assign(one, { controls: true, autoplay: true, playsInline: true });
            one.addEventListener("error", () => { if (!signal.aborted) say("Your browser can’t show this file.", about); });
            // Taking the address away ends its download
            signal.addEventListener("abort", () => one.removeAttribute("src"), { once: true });
            one.src = path;
            return box.replaceChildren(one);
        }
        box.replaceChildren(make("p", "wait", "Opening…"));
        try {
            const { look } = await import("/assets/look/look.js");
            const inside = make("div", "inside");
            box.append(inside);
            await look(kind, { url: path, bytes: Number(bytes), box: inside, signal });
            if (!signal.aborted) box.querySelector(".wait")?.remove();
        } catch (err) {
            if (signal.aborted) return;
            if (!err.said) console.error(err);
            say(err.said ?? "This file can’t be shown here. It may be damaged.", about);
        }
    };
    files.forEach((link, i) => link.addEventListener("click", (e) => {
        if (e.ctrlKey || e.metaKey || e.shiftKey) return;
        e.preventDefault();
        show(i);
        viewer.showModal();
    }));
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
