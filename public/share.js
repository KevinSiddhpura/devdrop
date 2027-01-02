// The page of a link works without this. It adds previews, sorting, a search, ticks for downloading only some of the files, and dates
// the way the visitor writes them.
import { icon, make } from "./elements.js";
import { beyond, inField, isCtrl, keyHelp } from "./keys.js";
import { kindBox, kindOf, orderBox, sorted } from "./sorting.js";

for (const time of document.querySelectorAll(".ends time")) {
    const ends = new Date(time.dateTime);
    const soon = ends - Date.now() < 2 * 24 * 60 * 60 * 1000;
    time.textContent = ends.toLocaleString(undefined, soon ? { weekday: "long", hour: "numeric", minute: "2-digit" } : { day: "numeric", month: "short", year: "numeric" });
}
for (const time of document.querySelectorAll(".when")) {
    const at = new Date(time.dateTime);
    const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 86_400_000);
    time.textContent = days === 0 ? `Today, ${at.toLocaleTimeString(undefined, { timeStyle: "short" })}` : days === 1 ? "Yesterday" : at.toLocaleDateString(undefined, { dateStyle: "medium" });
}

// ---------- what to show, and how ----------
const list = document.querySelector(".files");
const tools = document.querySelector(".choose");
const search = document.querySelector(".search input");
const isShown = (li) => !li.hidden;
if (tools) {
    const buttons = [...tools.querySelectorAll("[data-view]")];
    const use = (view) => {
        list.classList.toggle("grid", view === "grid");
        for (const one of buttons) one.setAttribute("aria-pressed", String(one.dataset.view === view));
    };
    const KEY = "devdrop-view"; // The same for every link, as somebody likes it
    try { if (localStorage.getItem(KEY)) use(localStorage.getItem(KEY)); } catch { /* Storage may be off */ }
    for (const one of buttons) one.addEventListener("click", () => {
        use(one.dataset.view);
        try { localStorage.setItem(KEY, one.dataset.view); } catch { /* Then it's only for now */ }
    });
    const [kinds, order] = [".kinds", ".order"].map((what) => tools.querySelector(what));
    const all = [...list.children].map((li) => ({ li, name: li.dataset.name, folder: li.matches(".folder"), bytes: Number(li.dataset.bytes ?? 0), modified: Number(li.dataset.modified) }));
    const fit = () => {
        const wanted = search?.value.trim().toLowerCase() ?? "";
        for (const one of all) one.li.hidden = !one.name.toLowerCase().includes(wanted) || Boolean(kinds.value && kindOf(one) !== kinds.value);
        document.querySelector(".nothing").hidden = all.some((one) => isShown(one.li));
        // What isn't shown isn't downloaded either
        for (const li of list.querySelectorAll(".ticked")) if (!isShown(li)) tick([li], false);
    };
    const sort = () => list.append(...sorted(all, order.value).map((one) => one.li));
    orderBox(order, { remember: "devdrop-order" });
    kindBox(kinds, all);
    if (order.value !== "name") sort(); // It comes that way

    // The names of the columns sort too, as in the app. Once more turns it around
    const COLUMNS = [["Name", "name", "name-down"], ["Size", "smallest", "largest"], ["Changed", "oldest", "newest"]];
    const heads = make("div", "heads");
    const [whole, columns] = [make("label", "tickbox"), make("div")];
    const every = make("input");
    Object.assign(every, { type: "checkbox", className: "every" });
    every.setAttribute("aria-label", "Tick everything");
    every.addEventListener("click", () => tick([...list.children].filter((li) => !every.checked || isShown(li)), every.checked));
    whole.append(every);
    for (const [label, up, down] of COLUMNS) {
        const head = make("button");
        head.type = "button";
        head.addEventListener("click", () => { order.value = order.value === up ? down : up; order.dispatchEvent(new Event("change")); });
        columns.append(head);
        const say = () => { head.textContent = label + (order.value === up ? " ↑" : order.value === down ? " ↓" : ""); head.setAttribute("aria-pressed", String([up, down].includes(order.value))); };
        order.addEventListener("change", say);
        say();
    }
    heads.append(whole, columns);
    list.before(heads);
    order.addEventListener("change", sort);
    for (const [box, when] of [[kinds, "change"], [search, "input"]]) box?.addEventListener(when, fit);
    tools.hidden = false;
    if (search) search.parentElement.hidden = false;
}

// ---------- downloading only some of it ----------
const [chosen, get] = [document.querySelector(".chosen"), document.querySelector(".save")];
const getText = get?.querySelector("span");
const [allText, allOf] = [getText?.textContent, get?.getAttribute("href")];
const ticked = () => [...list.querySelectorAll(".ticked")];
const count = (n, what) => `${n.toLocaleString()} ${what}${n === 1 ? "" : "s"}`;
function size(bytes) {
    const i = bytes < 1 ? 0 : Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), 4);
    return `${(bytes / 1024 ** i).toLocaleString(undefined, { maximumFractionDigits: i > 1 ? 1 : 0 })} ${["bytes", "KB", "MB", "GB", "TB"][i]}`;
}
const none = make("button", "tool");
Object.assign(none, { type: "button", title: "Untick everything" });
none.setAttribute("aria-label", "Untick everything");
none.append(icon("x"));
none.addEventListener("click", () => tick([...list.children], false));
let last = null; // With Shift, everything from there on is ticked
function tick(some, on) {
    for (const li of some) {
        li.classList.toggle("ticked", on);
        li.querySelector(".tickbox input").checked = on;
    }
    const now = ticked();
    const files = now.filter((li) => !li.matches(".folder"));
    const folders = now.length - files.length;
    chosen.hidden = !now.length;
    chosen.replaceChildren(`${[folders && count(folders, "folder"), files.length && `${count(files.length, "file")}, ${size(files.reduce((sum, li) => sum + Number(li.dataset.bytes), 0))}`].filter(Boolean).join(" and ")} chosen`, none);
    const every = document.querySelector(".every");
    every.checked = now.length > 0 && now.length === [...list.children].filter(isShown).length;
    every.indeterminate = now.length > 0 && !every.checked;
    getText.textContent = now.length ? `Download ${now.length.toLocaleString()}` : allText;
    get.href = now.length === 1 ? now[0].querySelector(".get").href : allOf;
}
const between = (from, to) => {
    const all = [...list.children].filter(isShown);
    const [a, b] = [all.indexOf(from), all.indexOf(to)];
    return a < 0 ? [to] : all.slice(Math.min(a, b), Math.max(a, b) + 1);
};
if (list?.children.length > 1) {
    for (const li of list.children) {
        const [box, input] = [make("label", "tickbox"), make("input")];
        input.type = "checkbox";
        input.setAttribute("aria-label", `Tick ${li.dataset.name}`);
        box.append(input);
        li.prepend(box);
        input.addEventListener("click", (e) => { tick(e.shiftKey ? between(last, li) : [li], input.checked); last = li; });
    }
    // As in the app: a click opens, and once something is ticked, it ticks
    list.addEventListener("click", (e) => {
        const li = e.target.closest("li");
        if (!e.target.closest(".open") || !(e.shiftKey || isCtrl(e) || ticked().length)) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.shiftKey) tick(between(last, li), true); else tick([li], !li.matches(".ticked"));
        last = li;
    });
    get.addEventListener("click", (e) => {
        const some = ticked();
        if (some.length < 2) return;
        e.preventDefault();
        // They come as one ZIP file, with their folders as they are here
        const form = make("form");
        Object.assign(form, { method: "post", action: `${list.dataset.base}/zip`, hidden: true });
        const field = (name, value) => { const one = make("input"); Object.assign(one, { type: "hidden", name, value }); form.append(one); };
        for (const li of some) field("at", li.dataset.at);
        document.body.append(form);
        form.submit();
        form.remove();
    });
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
const only = document.querySelector(".tile [data-look]");
if (only) {
    const open = () => preview(only, only.closest(".box"), new AbortController().signal, !("now" in only.dataset));
    if ("now" in only.dataset) open();
    else only.addEventListener("click", (e) => { e.preventDefault(); open(); });
}

// Several are shown one after another
if (list?.querySelector("[data-look]")) {
    const viewer = make("dialog", "viewer window");
    viewer.setAttribute("aria-label", "Preview");
    const [top, words, name, about, steps, save, close, box] = [make("header", "view-head"), make("div", "facts"), make("h2", "display"), make("p"), make("div", "steps"), make("a", "button low"), make("button", "tool close"), make("div", "box")];
    const [back, place, on] = [make("button", "tool"), make("span"), make("button", "tool")];
    for (const [button, label, mark] of [[back, "File before", "chevron-left"], [on, "Next file", "chevron-right"], [close, "Close", "x"]]) {
        Object.assign(button, { type: "button", title: label });
        button.setAttribute("aria-label", label);
        button.append(icon(mark, button === close ? "large" : ""));
    }
    place.setAttribute("aria-live", "polite");
    steps.append(back, place, on);
    words.append(name, about);
    save.append(icon("download"), "Download");
    top.append(words, steps, save, close);
    viewer.append(top, box);
    document.body.append(viewer);

    let files = [];
    let now = 0;
    let going = new AbortController();
    const show = (i) => {
        now = i;
        going.abort();
        going = new AbortController();
        const { dataset } = files[now];
        name.textContent = name.title = dataset.name;
        about.textContent = dataset.about;
        save.href = viewOf(files[now]).replace("/view/", "/get/");
        place.textContent = `${now + 1} of ${files.length}`;
        back.disabled = now === 0;
        on.disabled = now === files.length - 1;
        preview(files[now], box, going.signal, true);
    };
    list.addEventListener("click", (e) => {
        const link = e.target.closest("[data-look]");
        if (!link) return;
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
        if (!viewer.open) return;
        if (isCtrl(e) && e.key.toLowerCase() === "s") { e.preventDefault(); save.click(); return; }
        if (e.target.closest(".cells") || e.altKey || e.shiftKey || document.fullscreenElement) return;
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

// ---------- the keyboard ----------
if (list) {
    const links = () => [...list.children].filter(isShown).map((li) => li.querySelector(".open"));
    const canTick = list.children.length > 1;
    let [typed, when] = ["", 0];
    /** Goes to the next name that starts with what's typed quickly. */
    const byLetter = (letter, from) => {
        const before = Date.now() - when < 800 && typed !== letter ? typed : ""; // The same letter again goes on to the next one
        [typed, when] = [before + letter, Date.now()];
        const all = links();
        const start = all.indexOf(from) + (before && from ? 0 : 1);
        const to = [...all.slice(start), ...all.slice(0, start)].find((one) => one.parentElement.dataset.name.toLowerCase().startsWith(typed));
        to?.focus();
    };
    addEventListener("keydown", (e) => {
        if (e.defaultPrevented || e.isComposing || document.querySelector("dialog[open]")) return;
        const done = (run) => { e.preventDefault(); if (!e.repeat) run(); };
        const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
        if (isCtrl(e) && key === "s") return done(() => get.click());
        if (inField(e.target)) {
            if (e.target === search && key === "Escape") { search.value = ""; search.dispatchEvent(new Event("input")); } else if (e.target === search && key === "ArrowDown") done(() => links()[0]?.focus());
            return;
        }
        const li = e.target.closest(".files li");
        const up = document.querySelector(".way a:last-of-type");
        if (isCtrl(e)) { if (key === "a" && canTick && !e.shiftKey) done(() => tick([...list.children].filter(isShown), true)); return; }
        if (up && (key === "Backspace" || (e.altKey && key === "ArrowUp"))) return done(() => up.click());
        if (e.altKey) return;
        if (key === "Escape" && ticked().length) done(() => tick([...list.children], false));
        else if (key === "/" && search) done(() => search.focus());
        else if (key === " " && e.target.matches(".open") && canTick) done(() => { tick([li], !li.matches(".ticked")); last = li; });
        else if (["ArrowUp", "ArrowDown", "Home", "End"].includes(key) || (["ArrowLeft", "ArrowRight"].includes(key) && list.matches(".grid"))) {
            const to = beyond(links(), li?.querySelector(".open"), key);
            if (!to) return;
            e.preventDefault();
            to.focus();
            if (e.shiftKey && li && canTick) tick(between(li, to.parentElement), true);
        } else if (/^[\p{L}\p{N}]$/u.test(key)) byLetter(key, li?.querySelector(".open"));
    });
    keyHelp([
        ["↑ or ↓", "Go from one to the next"], ["A letter", "Go to the next name that starts with it"], ["Enter", "Open"], ["Ctrl+S", "Download what’s ticked, or all of it"],
        ...(canTick ? [["Space", "Tick or untick"], ["Shift+↑ or Shift+↓", "Tick several"], ["Ctrl+A", "Tick everything"], ["Esc", "Untick everything, or close"]] : []),
        ["← or →", "File before or next file, in a preview"], ...(document.querySelector(".way a") ? [["Backspace", "One folder up"]] : []), ...(search ? [["/", "Find a file"]] : [])
    ]);
}
