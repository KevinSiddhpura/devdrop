// What both pages for sending files share: a link with one place for them (ask.js), and one with several folders (mail.js).
export function make(tag, className, text = "") {
    const one = document.createElement(tag);
    if (className) one.className = className;
    one.textContent = text;
    return one;
}
export const count = (n) => `${n.toLocaleString()} file${n === 1 ? "" : "s"}`;
export function size(bytes) {
    const i = bytes < 1 ? 0 : Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), 3);
    return `${(bytes / 1024 ** i).toLocaleString(undefined, { maximumFractionDigits: i > 1 ? 1 : 0 })} ${["bytes", "KB", "MB", "GB"][i]}`;
}
export const total = (rows) => size(rows.reduce((sum, one) => sum + one.file.size, 0));

/** Where files can go, with its rules. */
export const placeOf = ({ dataset }) => ({ folder: dataset.folder, most: Number(dataset.most), limit: dataset.limit, what: dataset.what, endings: dataset.endings?.split(" ") });
/** Why a file can't go to a place, or nothing. DevDrop checks it again when the file arrives. */
export function problemOf({ name, size: bytes }, { endings, most, limit, what }) {
    if (endings && !endings.some((end) => name.length > end.length && name.toLowerCase().endsWith(end))) return `Doesn’t fit here. This takes ${what}`;
    return bytes > most ? `Too large. The most is ${limit}` : "";
}
const WHY = {
    full: "This link takes no more files. Ask for a new one", bad_name: "This name can’t be used", bad_type: "This kind of file doesn’t fit here", too_large: "This file is too large",
    busy: "Too many files are on their way. Try again in a moment", gone: "This link doesn’t work any more", changed: "This folder isn’t asked for any more. Load this page again", pass: "Load this page again, then choose the file once more", failed: "It didn’t arrive. Try again"
};

/** Files that were dropped. A folder looks like one, but can't be read as one. */
export function dropped({ dataTransfer }) {
    const items = [...dataTransfer.items].filter((one) => one.kind === "file");
    const files = items.filter((one) => !one.webkitGetAsEntry?.()?.isDirectory).map((one) => one.getAsFile());
    return { files, folders: files.length < items.length };
}
export const NO_FOLDERS = "Folders can’t be sent. Open the folder and choose the files in it.";
/** The same one, chosen twice. */
export const isSame = (a, b) => a.name === b.name && a.size === b.size && a.lastModified === b.lastModified;

let last = 0;
/** A line for a file, with a name that can be changed. Its `state` is ready, refused (can't be sent), waiting, going, sent or failed. `why` says what's wrong. */
export function rowOf(file, place) {
    const ending = /[^.](\.[a-z0-9]{1,8})$/i.exec(file.name)?.[1] ?? "";
    const [li, mark, naming, field, note, remove] = [make("li"), make("span", "mark"), make("label", "naming"), make("input"), make("p", "size"), make("button", "remove")];
    mark.append(make("b", "", ending.slice(1).toLowerCase()));
    if (/^image\/(png|jpeg|gif|webp|avif|bmp)$/.test(file.type) && file.size < 12 * 1024 * 1024) {
        const picture = make("img");
        const src = URL.createObjectURL(file);
        picture.addEventListener("load", () => mark.replaceChildren(picture), { once: true });
        for (const name of ["load", "error"]) picture.addEventListener(name, () => URL.revokeObjectURL(src), { once: true });
        Object.assign(picture, { alt: "", draggable: false, src });
    }
    Object.assign(field, { value: ending ? file.name.slice(0, -ending.length) : file.name, maxLength: 180, autocomplete: "off", spellcheck: false });
    field.setAttribute("aria-label", `Name of ${file.name}`);
    note.id = `note-${++last}`;
    field.setAttribute("aria-describedby", note.id);
    naming.append(field, make("span", "ending", ending));
    Object.assign(remove, { type: "button", title: "Take it out" });
    remove.setAttribute("aria-label", `Take out ${file.name}`);
    field.addEventListener("keydown", (e) => { if (e.key === "Enter") field.blur(); });
    const why = problemOf(file, place);
    return { file, place, ending, li, mark, naming, field, note, remove, part: 0, why, state: why ? "refused" : "ready" };
}
export const nameOf = ({ field, ending }) => field.value.trim() + ending;
export function wrongName({ field }) {
    const name = field.value.trim();
    if (!name) return "Give it a name";
    return /[\\/:*?"<>|]/.test(name) ? "Leave out \\ / : * ? \" < > |" : "";
}
/** Shows what one file is waiting for. */
export function tell(one) {
    const { li, field, note, remove, file, state, why } = one;
    const free = state === "ready" || state === "failed";
    for (const each of ["ready", "refused", "waiting", "going", "sent", "failed"]) li.classList.toggle(each, each === state);
    field.readOnly = !free;
    remove.hidden = !free && state !== "refused";
    const wrong = why || (free && wrongName(one));
    field.setAttribute("aria-invalid", String(Boolean(free && wrongName(one))));
    note.classList.toggle("wrong", Boolean(wrong));
    note.textContent = wrong || { waiting: "Waiting", going: "Sending", sent: "Sent" }[state] || size(file.size);
}

/** Sends what's ready, two at a time. `rows` gives the files as they are now, and `step` is called after every change. */
export function sender({ to, rows, meter, step }) {
    const those = (...states) => rows().filter((one) => states.includes(one.state));
    const change = (one, state, why = "") => { Object.assign(one, { state, why }); tell(one); };
    const send = (one) => new Promise((over) => {
        const way = one.way = new XMLHttpRequest(); // It says how much is sent already
        const end = (state, code) => { one.way = null; change(one, state, code && (WHY[code] ?? WHY.failed)); over(); };
        const failed = (code) => end(code === "too_large" || code === "bad_type" ? "refused" : "failed", code);
        way.upload.addEventListener("progress", (e) => {
            one.part = e.total ? e.loaded / e.total : 0;
            one.note.textContent = `${Math.floor(one.part * 100)}%`;
            const batch = rows().filter((each) => each.now);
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
        way.open("PUT", `${to}?name=${encodeURIComponent(nameOf(one))}${one.place.folder ? `&to=${one.place.folder}` : ""}`);
        way.send(one.file);
    });
    async function next() {
        const [one] = those("waiting");
        if (one && those("going").length < 2) {
            change(one, "going");
            next();
            await send(one);
            next();
        }
        step();
    }
    // What isn't sent would be lost
    addEventListener("beforeunload", (e) => { if (those("ready", "failed", "waiting", "going").length) e.preventDefault(); });
    return {
        those,
        /** Sends everything that can be, or stops while that's going on. */
        turn() {
            const busy = those("waiting", "going");
            if (busy.length) for (const one of busy) {
                if (one.way) one.way.abort();
                else change(one, "ready");
            } else {
                meter.value = 0;
                for (const one of rows()) {
                    one.now = one.state === "ready" || one.state === "failed";
                    one.part = 0;
                    if (one.now) change(one, "waiting");
                }
                next();
            }
            step();
        }
    };
}
