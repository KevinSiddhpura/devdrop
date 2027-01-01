// Sorting and filtering a list of files, in the same way on every page of a link. A file is { name, bytes, modified }, and a folder has `folder` too.
const KINDS = {
    picture: ["Pictures", "png jpg jpeg gif webp avif bmp svg heic heif tif tiff ico psd raw dng cr2 cr3 nef arw"],
    film: ["Videos", "mp4 webm mov m4v mkv avi 3gp"],
    sound: ["Sound", "mp3 m4a ogg wav flac aac opus"],
    document: ["Documents", "pdf doc docx docm dotx odt rtf txt md pages xls xlsx xlsm ods csv tsv numbers ppt pptx odp key"],
    packed: ["ZIP files", "zip 7z rar tar gz"]
};
const OF = new Map(Object.entries(KINDS).flatMap(([kind, [, endings]]) => endings.split(" ").map((one) => [one, kind])));
const LABELS = { folder: "Folders", ...Object.fromEntries(Object.entries(KINDS).map(([kind, [label]]) => [kind, label])), other: "Other files" };
const ending = (name) => /\.([a-z0-9]{1,8})$/i.exec(name)?.[1].toLowerCase() ?? "";
export const kindOf = ({ name, folder }) => (folder ? "folder" : OF.get(ending(name)) ?? "other");

const words = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
const byName = (a, b) => words.compare(a.name, b.name);
const ORDERS = {
    added: ["As added", () => 0],
    name: ["A to Z", byName],
    "name-down": ["Z to A", (a, b) => byName(b, a)],
    newest: ["Newest first", (a, b) => b.modified - a.modified],
    oldest: ["Oldest first", (a, b) => a.modified - b.modified],
    largest: ["Largest first", (a, b) => b.bytes - a.bytes],
    smallest: ["Smallest first", (a, b) => a.bytes - b.bytes],
    kind: ["Kind", (a, b) => words.compare(ending(a.name), ending(b.name))]
};
/** Puts folders first, and then sorts by what was chosen. What is the same there goes by name. */
export const sorted = (all, order) => [...all].sort((a, b) => Boolean(b.folder) - Boolean(a.folder) || ORDERS[order][1](a, b) || (order === "added" ? 0 : byName(a, b)));

/** Fills the box to sort by. The choice is kept for every link, as `remember`. */
export function orderBox(box, { added = false, remember }) {
    box.replaceChildren(...Object.entries(ORDERS).filter(([order]) => added || order !== "added").map(([order, [label]]) => new Option(label, order)));
    try { if (ORDERS[localStorage.getItem(remember)]) box.value = localStorage.getItem(remember); } catch { /* Storage may be off */ }
    if (!box.value) box.selectedIndex = 0;
    box.addEventListener("change", () => { try { localStorage.setItem(remember, box.value); } catch { /* Then it's only for now */ } });
}
/** Offers the kinds that are there. With only one, there is nothing to choose. */
export function kindBox(box, all) {
    const there = new Set(all.map(kindOf));
    const kinds = Object.keys(LABELS).filter((kind) => there.has(kind));
    const now = kinds.includes(box.value) ? box.value : "";
    if ([...box.options].slice(1).map((one) => one.value).join() !== kinds.join() || !box.options.length) box.replaceChildren(new Option("All kinds", ""), ...kinds.map((kind) => new Option(LABELS[kind], kind)));
    box.value = now;
    box.hidden = kinds.length < 2;
}
