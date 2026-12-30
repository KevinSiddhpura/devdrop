// The page of a link works without this. It adds previews, a search, a check before files are sent, and dates the way the visitor writes them.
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

const count = (n) => `${n.toLocaleString()} file${n === 1 ? "" : "s"}`;
function size(bytes) {
    const i = bytes < 1 ? 0 : Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), 3);
    return `${(bytes / 1024 ** i).toLocaleString(undefined, { maximumFractionDigits: i > 1 ? 1 : 0 })} ${["bytes", "KB", "MB", "GB"][i]}`;
}

// ---------- sending files to somebody who asked for them ----------
const ask = document.querySelector(".ask");
if (ask) {
    const $ = (what) => ask.querySelector(what);
    const [start, check, chosen, bar] = [$(".drop"), $(".check"), $(".chosen"), $(".bar")];
    const [facts, button, meter] = [bar.querySelector(".facts"), bar.querySelector("button"), bar.querySelector("progress")];
    const [heading, hint] = check.querySelectorAll(".head > *");
    const [title, about, choose, blocks] = [start.querySelector("h1"), $(".about"), start.querySelector("label span"), [...start.querySelectorAll(".block")]];
    const most = Number(ask.dataset.most);
    const WHY = {
        too_large: `Too large. The most is ${ask.dataset.limit}`, full: "This link takes no more files. Ask for a new one", bad_name: "This name can’t be used",
        busy: "Too many files are on their way. Try again in a moment", gone: "This link doesn’t work any more", pass: "Load this page again, then choose the file once more", failed: "It didn’t arrive. Try again"
    };
    // Each has a `state`: ready, large (can't be sent), waiting, going, sent or failed
    let rows = [];
    let last = 0;
    const those = (...states) => rows.filter((one) => states.includes(one.state));

    const nameOf = ({ field, ending }) => field.value.trim() + ending;
    const wrongName = ({ field }) => {
        const name = field.value.trim();
        if (!name) return "Give it a name";
        if (/[\\/:*?"<>|]/.test(name)) return "Leave out \\ / : * ? \" < > |";
        return name.startsWith(".") ? "A name can’t start with a dot" : "";
    };
    /** Shows what one file is waiting for. */
    function tell(one, why = "") {
        const { li, field, note, remove, file, state } = one;
        const free = state === "ready" || state === "failed";
        li.className = state;
        field.readOnly = !free;
        remove.hidden = !free && state !== "large";
        const wrong = why || (free && wrongName(one));
        field.setAttribute("aria-invalid", String(Boolean(free && wrongName(one))));
        note.classList.toggle("wrong", Boolean(wrong));
        note.textContent = wrong || { waiting: "Waiting", going: "Sending", sent: "Sent" }[state] || size(file.size);
    }
    /** Shows the step that everything together is at. */
    function step() {
        const [free, busy, sent] = [those("ready", "failed"), those("waiting", "going"), those("sent")];
        const over = rows.length > 0 && sent.length === rows.length;
        start.hidden = rows.length > 0 && !over;
        check.hidden = bar.hidden = !start.hidden;
        if (over) {
            title.textContent = `${count(sent.length)} sent`;
            about.textContent = "Thank you! You can close this page now.";
            choose.textContent = "Send more files";
            blocks.forEach((block, i) => block.replaceChildren(make("b", "", sent[i] ? nameOf(sent[i]) : "")));
            start.className = "drop landed";
        }
        check.classList.toggle("sending", busy.length > 0);
        heading.textContent = busy.length ? "Sending your files" : "Check your files";
        hint.textContent = busy.length ? "Leave this page open until they’re all there." : `${sent.length ? "Some aren’t sent yet." : "Nothing is sent yet."} You can change a name or take a file out.`;
        meter.hidden = !busy.length;
        button.className = busy.length ? "button second" : "button";
        button.disabled = !busy.length && (!free.length || free.some(wrongName));
        button.textContent = busy.length ? "Stop" : those("failed").length ? "Try again" : `Send ${count(free.length)}`;
        const text = busy.length ? `Sending ${count(busy.length)}` : [free.length ? `${count(free.length)}, ${size(free.reduce((sum, one) => sum + one.file.size, 0))}` : "Nothing to send", sent.length && `${count(sent.length)} sent`].filter(Boolean).join(". ");
        if (facts.textContent !== text) facts.textContent = text;
    }

    const send = (one) => new Promise((over) => {
        const way = one.way = new XMLHttpRequest(); // It says how much is sent already
        const end = (state, why) => { one.way = null; one.state = state; tell(one, why); over(); };
        const failed = (code) => end(code === "too_large" ? "large" : "failed", WHY[code] ?? WHY.failed);
        way.upload.addEventListener("progress", (e) => {
            one.part = e.total ? e.loaded / e.total : 0;
            one.note.textContent = `${Math.floor(one.part * 100)}%`;
            const batch = rows.filter((each) => each.now);
            meter.value = batch.reduce((sum, each) => sum + each.part * each.file.size, 0) / (batch.reduce((sum, each) => sum + each.file.size, 0) || 1);
        });
        way.addEventListener("load", () => {
            if (way.status === 201) { one.part = 1; return end("sent"); }
            let code = "failed";
            try { code = JSON.parse(way.responseText).code ?? code; } catch { /* Something in front of DevDrop answered */ }
            failed(way.status === 413 ? "too_large" : code);
        });
        for (const name of ["error", "timeout"]) way.addEventListener(name, () => failed("failed"));
        way.addEventListener("abort", () => end("ready"));
        way.open("PUT", `${ask.dataset.to}?name=${encodeURIComponent(nameOf(one))}`);
        way.send(one.file);
    });
    async function next() {
        const [one] = those("waiting");
        if (one && those("going").length < 2) {
            one.state = "going";
            tell(one);
            next();
            await send(one);
            next();
        }
        step();
    }
    button.addEventListener("click", () => {
        const busy = those("waiting", "going");
        if (busy.length) for (const one of busy) {
            if (one.way) one.way.abort();
            else { one.state = "ready"; tell(one); }
        } else {
            meter.value = 0;
            for (const one of rows) {
                one.now = one.state === "ready" || one.state === "failed";
                one.part = 0;
                if (one.now) { one.state = "waiting"; tell(one); }
            }
            next();
        }
        step();
    });

    function add(files) {
        if (rows.length && those("sent").length === rows.length) { rows = []; chosen.replaceChildren(); }
        for (const file of files) {
            // The same one, chosen twice
            if (rows.some(({ file: had }) => had.name === file.name && had.size === file.size && had.lastModified === file.lastModified)) continue;
            const ending = /[^.](\.[a-z0-9]{1,8})$/i.exec(file.name)?.[1] ?? "";
            const [li, mark, box, field, note, remove] = [make("li"), make("span", "mark"), make("label", "naming"), make("input"), make("p", "size"), make("button", "remove")];
            mark.append(make("b", "", ending.slice(1).toLowerCase()));
            if (/^image\/(png|jpeg|gif|webp|avif|bmp)$/.test(file.type) && file.size < 12 * 1024 * 1024) {
                const picture = make("img");
                const src = URL.createObjectURL(file);
                picture.addEventListener("load", () => mark.replaceChildren(picture), { once: true });
                for (const name of ["load", "error"]) picture.addEventListener(name, () => URL.revokeObjectURL(src), { once: true });
                Object.assign(picture, { alt: "", src });
            }
            Object.assign(field, { value: ending ? file.name.slice(0, -ending.length) : file.name, maxLength: 180, autocomplete: "off", spellcheck: false });
            field.setAttribute("aria-label", `Name of ${file.name}`);
            note.id = `note-${++last}`;
            field.setAttribute("aria-describedby", note.id);
            box.append(field, make("span", "ending", ending));
            Object.assign(remove, { type: "button", title: "Take it out" });
            remove.setAttribute("aria-label", `Take out ${file.name}`);
            li.append(mark, box, note, remove);
            chosen.append(li);
            const one = { file, ending, li, field, note, remove, part: 0, state: file.size > most ? "large" : "ready" };
            rows.push(one);
            field.addEventListener("input", () => { tell(one); step(); });
            field.addEventListener("keydown", (e) => { if (e.key === "Enter") field.blur(); });
            remove.addEventListener("click", () => {
                const after = li.nextElementSibling ?? li.previousElementSibling;
                rows = rows.filter((each) => each !== one);
                li.remove();
                step();
                (after?.querySelector(".remove:not([hidden])") ?? ask.querySelector("main:not([hidden]) input[type=file]")).focus();
            });
            tell(one, one.state === "large" ? WHY.too_large : "");
        }
        step();
    }

    $(".actions").hidden = false;
    for (const picker of ask.querySelectorAll("input[type=file]")) picker.addEventListener("change", () => {
        const first = !start.hidden;
        add([...picker.files]);
        picker.value = "";
        if (first && !check.hidden) { scrollTo(0, 0); button.focus({ preventScroll: true }); }
    });
    addEventListener("dragover", (e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); ask.classList.add("over"); } });
    addEventListener("dragleave", (e) => { if (!e.relatedTarget) ask.classList.remove("over"); });
    addEventListener("drop", (e) => {
        ask.classList.remove("over");
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        if (those("waiting", "going").length) return;
        // A folder looks like a file, but can't be read as one
        const items = [...e.dataTransfer.items].filter((one) => one.kind === "file");
        const files = items.filter((one) => !one.webkitGetAsEntry?.()?.isDirectory).map((one) => one.getAsFile());
        if (files.length) add(files);
        if (files.length < items.length) (start.hidden ? facts : about).textContent = "Folders can’t be sent. Open the folder and choose the files in it.";
    });
    addEventListener("beforeunload", (e) => { if (those("ready", "failed", "waiting", "going").length) e.preventDefault(); });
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
