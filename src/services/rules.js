// What a link that asks for files takes: which kinds of files, and how large they can be. Every folder of it can have rules of its own.
import { config } from "../config/index.js";

/** What people choose from, with the words for it and the endings that belong to it. */
const KINDS = {
    photos: ["photos", "jpg jpeg png heic heif webp gif avif tif tiff bmp dng raw cr2 cr3 nef arw"],
    videos: ["videos", "mp4 mov m4v webm mkv avi 3gp"],
    sound: ["sound", "mp3 m4a wav flac ogg aac opus"],
    pdf: ["PDFs", "pdf"],
    documents: ["documents", "doc docx odt rtf txt md pages xls xlsx ods csv numbers ppt pptx odp key"],
    zip: ["ZIP files", "zip 7z rar"]
};
const MOST_TYPES = 30;
const LONGEST_NOTE = 300;
const isOwnEnding = (one) => typeof one === "string" && /^\.[a-z0-9]{1,12}$/.test(one);

/** An answer for the client, or null when everything about the rules is right. `types` and `most` can be null, for everything that the server takes. */
export function whatIsWrongWith({ types, most, note, needed } = {}) {
    if (types !== undefined && types !== null && !(Array.isArray(types) && types.length > 0 && types.length <= MOST_TYPES && types.every((one) => (typeof one === "string" && Object.hasOwn(KINDS, one)) || isOwnEnding(one)))) {
        return `types must be some of ${Object.keys(KINDS).join(", ")} or endings such as .psd`;
    }
    if (most !== undefined && most !== null && !(Number.isSafeInteger(most) && most > 0)) return "most must be a number of bytes";
    if (note !== undefined && !(typeof note === "string" && note.length <= LONGEST_NOTE)) return `note can have up to ${LONGEST_NOTE} characters`;
    if (needed !== undefined && typeof needed !== "boolean") return "needed must be true or false";
    return null;
}

/** The endings that fit, or null when every file does. */
export const endingsOf = ({ types }) => types && [...new Set(types.flatMap((one) => (one.startsWith(".") ? one : KINDS[one][1].split(" ").map((end) => `.${end}`))))];
export function takes(rule, name) {
    const endings = endingsOf(rule);
    return !endings || endings.some((end) => name.length > end.length && name.toLowerCase().endsWith(end));
}
/** Never more than the server takes. */
export const mostOf = ({ most }) => Math.min(most ?? Infinity, config.MAX_FILE_SIZE);
/** What fits, in words, such as "photos, PDFs and .psd files". */
export function inWords({ types }) {
    if (!types) return "any files";
    const own = types.filter((one) => one.startsWith("."));
    const all = [...types.filter((one) => !one.startsWith(".")).map((one) => KINDS[one][0]), ...own.map((one, i) => (i === own.length - 1 ? `${one} files` : one))];
    return all.length > 1 ? `${all.slice(0, -1).join(", ")} and ${all.at(-1)}` : all[0];
}
