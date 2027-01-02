// What both pages for sending files share: a link with one place for them (ask.js), and one with several folders (mail.js).
import { icon, make } from "./elements.js";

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
    busy: "Too many files are on their way. Try again in a moment", gone: "This link doesn’t work any more", changed: "This folder isn’t asked for any more. Load this page again", bad_path: "It’s too deep in folders, or their names are too long", pass: "Load this page again, then choose the file once more", failed: "It didn’t arrive. Try again"
};

// Systems put these into folders by themselves, and nobody means to send them
const LITTER = /^(\.DS_Store|\._.*|Thumbs\.db|desktop\.ini)$/i;
/** What was chosen, as { file, dir }. `dir` is the folder it's in, such as "Photos/2026", or "" for a file by itself. */
export const fromPicker = (files) => [...files].map((file) => ({ file, dir: file.webkitRelativePath.split("/").slice(0, -1).join("/") })).filter(({ file, dir }) => !dir || !LITTER.test(file.name));
/** The same for what was dropped or pasted, with everything in its folders. */
export async function fromDrop({ items }) {
    // They have to be asked for right away. After the first wait, the browser has forgotten the drop
    const entries = [...items].filter((one) => one.kind === "file").map((one) => one.webkitGetAsEntry?.() ?? one.getAsFile()).filter(Boolean);
    const found = [];
    const look = async (entry, dir) => {
        if (entry instanceof File) return found.push({ file: entry, dir });
        if (entry.isFile) return (!dir || !LITTER.test(entry.name)) && found.push({ file: await new Promise((done, failed) => entry.file(done, failed)), dir });
        const reader = entry.createReader();
        for (;;) { // It gives a hundred at a time
            const some = await new Promise((done, failed) => reader.readEntries(done, failed));
            if (!some.length) return;
            for (const one of some) await look(one, dir ? `${dir}/${entry.name}` : entry.name);
        }
    };
    for (const entry of entries) await look(entry, "");
    return found;
}
/** The same one, chosen twice. */
export const isSame = (a, b) => a.dir === b.dir && a.file.name === b.file.name && a.file.size === b.file.size && a.file.lastModified === b.file.lastModified;

const ICONS = { image: "png jpg jpeg gif webp avif bmp svg heic heif tif tiff", film: "mp4 webm mov m4v mkv avi", music: "mp3 m4a ogg wav flac aac", "file-spreadsheet": "xls xlsx xlsm ods", "file-text": "pdf doc docx docm dotx odt rtf txt md csv log ppt pptx odp" };
const iconFor = (name) => { const ending = name.split(".").at(-1).toLowerCase(); return Object.keys(ICONS).find((one) => ICONS[one].split(" ").includes(ending)) ?? "file"; };

let last = 0;
/** A line for a file, with a name that can be changed. Its `state` is ready, refused (can't be sent), waiting, going, sent or failed. `why` says what's wrong. */
export function rowOf({ file, dir }, place) {
    const ending = /[^.](\.[a-z0-9]{1,8})$/i.exec(file.name)?.[1] ?? "";
    const [li, mark, naming, within, field, note, remove] = [make("li"), make("span", "mark"), make("label", "naming"), make("span", "within"), make("input"), make("p", "size"), make("button", "tool remove")];
    mark.append(icon(iconFor(file.name)));
    remove.append(icon("x"));
    if (/^image\/(png|jpeg|gif|webp|avif|bmp)$/.test(file.type) && file.size < 12 * 1024 * 1024) {
        // Only loaded once it's seen, because a folder can have thousands
        const picture = make("img");
        const src = URL.createObjectURL(file);
        for (const name of ["load", "error"]) picture.addEventListener(name, () => URL.revokeObjectURL(src), { once: true });
        picture.addEventListener("error", () => picture.remove(), { once: true });
        Object.assign(picture, { alt: "", draggable: false, loading: "lazy", decoding: "async", src });
        mark.append(picture);
    }
    Object.assign(field, { value: ending ? file.name.slice(0, -ending.length) : file.name, maxLength: 180, autocomplete: "off", spellcheck: false });
    field.setAttribute("aria-label", `Name of ${file.name}`);
    note.id = `note-${++last}`;
    field.setAttribute("aria-describedby", note.id);
    naming.append(within, field, make("span", "ending", ending));
    Object.assign(remove, { type: "button", title: "Take it out" });
    remove.setAttribute("aria-label", `Take out ${file.name}`);
    field.addEventListener("keydown", (e) => { if (e.key === "Enter") field.blur(); });
    const why = problemOf(file, place);
    return { file, dir, place, ending, li, mark, naming, within, field, note, remove, part: 0, why, state: why ? "refused" : "ready" };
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

const AT_ONCE = 4;
// Folders that are sent from this page stay together on the server, also when some of their files go later
const BATCH = [...crypto.getRandomValues(new Uint8Array(16))].map((one) => one.toString(16).padStart(2, "0")).join("");

/** Sends what's ready, some at a time. `rows` gives the files as they are now, and `step` is called after every change. */
export function sender({ to, rows, meter, step }) {
    let later = 0;
    const soon = () => { later ||= setTimeout(() => { later = 0; step(); }, 50); }; // Small files arrive faster than anybody can see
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
        way.open("PUT", `${to}?name=${encodeURIComponent(nameOf(one))}${one.place.folder ? `&to=${one.place.folder}` : ""}${one.dir ? `&in=${encodeURIComponent(one.dir)}&batch=${BATCH}` : ""}`);
        way.send(one.file);
    });
    async function next() {
        const [one] = those("waiting");
        if (one && those("going").length < AT_ONCE) {
            change(one, "going");
            next();
            await send(one);
            next();
        }
        soon();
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
