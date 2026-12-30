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

// ---------- sending files to somebody who asked for them ----------
const ask = document.querySelector(".ask");
if (ask) {
    const [button, picker, said, sent] = [ask.querySelector("label.button"), ask.querySelector("input[type=file]"), ask.querySelector(".said"), document.querySelector(".sent")];
    const most = Number(ask.dataset.most);
    const WHY = {
        too_large: "It’s too large", full: "This link takes no more files. Ask for a new one", bad_name: "Its name can’t be used. Rename it, then try again",
        busy: "Too many files are on their way. Try again in a moment", gone: "This link doesn’t work any more", pass: "Load this page again, then choose the file once more", failed: "It didn’t work. Try again"
    };
    const waiting = [];
    let [going, done, wrong] = [0, 0, 0];
    const count = (n) => `${n.toLocaleString()} file${n === 1 ? "" : "s"}`;
    const tell = () => {
        const left = going + waiting.length;
        ask.classList.toggle("landing", !left && done > 0 && !wrong);
        said.textContent = left ? `Sending ${count(left)}. Leave this page open.` : [done && `${count(done)} sent. Thank you!`, wrong && `${count(wrong)} not sent.`].filter(Boolean).join(" ");
    };
    const send = ({ file, state, meter, again }) => new Promise((over) => {
        const way = new XMLHttpRequest(); // It says how much is sent already
        const end = (code) => {
            const good = code === null;
            state.textContent = good ? "Sent" : WHY[code] ?? WHY.failed;
            state.parentElement.className = good ? "good" : "bad";
            meter.value = good ? 1 : 0;
            if (good) done++; else wrong++;
            again.hidden = good || !["failed", "busy"].includes(code);
            over();
        };
        way.upload.addEventListener("progress", (e) => { if (e.total) { meter.value = e.loaded / e.total; state.textContent = `${Math.floor(e.loaded / e.total * 100)}%`; } });
        way.addEventListener("load", () => {
            if (way.status === 201) return end(null);
            let code = "failed";
            try { code = JSON.parse(way.responseText).code ?? code; } catch { /* Something in front of DevDrop answered */ }
            end(way.status === 413 ? "too_large" : code);
        });
        for (const name of ["error", "abort", "timeout"]) way.addEventListener(name, () => end("failed"));
        way.open("PUT", `${ask.dataset.to}?name=${encodeURIComponent(file.name)}`);
        way.send(file);
    });
    const next = async () => {
        if (going >= 2 || !waiting.length) return tell();
        going++;
        const one = waiting.shift();
        next();
        await send(one);
        going--;
        next();
    };
    const add = (files) => {
        for (const file of files) {
            const [row, state, meter, again] = [make("li"), make("span", "state", "Waiting"), make("progress"), make("button", "again", "Try again")];
            meter.max = 1;
            meter.value = 0;
            meter.setAttribute("aria-label", file.name);
            again.type = "button";
            again.hidden = true;
            row.append(make("span", "name", file.name), state, again, meter);
            sent.append(row);
            const one = { file, state, meter, again };
            again.addEventListener("click", () => { wrong--; again.hidden = true; row.className = ""; waiting.push(one); next(); });
            if (file.size > most) { wrong++; row.className = "bad"; state.textContent = WHY.too_large; } else waiting.push(one);
        }
        sent.hidden = !sent.children.length;
        next();
    };
    button.hidden = false;
    picker.addEventListener("change", () => { add([...picker.files]); picker.value = ""; });
    addEventListener("dragover", (e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); ask.classList.add("over"); } });
    addEventListener("dragleave", (e) => { if (!e.relatedTarget) ask.classList.remove("over"); });
    addEventListener("drop", (e) => {
        e.preventDefault();
        ask.classList.remove("over");
        // A folder looks like a file, but can't be read as one
        const items = [...e.dataTransfer.items].filter((one) => one.kind === "file");
        const files = items.filter((one) => !one.webkitGetAsEntry?.()?.isDirectory).map((one) => one.getAsFile());
        if (files.length) add(files);
        if (files.length < items.length) said.textContent = "Folders can’t be sent. Open the folder and choose the files in it.";
    });
    addEventListener("beforeunload", (e) => { if (going || waiting.length) e.preventDefault(); });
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
