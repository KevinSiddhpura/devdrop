import path from "node:path";
import { styleText } from "node:util";

const MAX_NAME_BYTES = 180;

export function splitExtension(name) {
    const ext = path.extname(name);
    return { stem: name.slice(0, name.length - ext.length), ext };
}

const OWN = new Set([".devdrop", ".partial", ".trash"]);
/** The folders that DevDrop keeps its own things in, however they are written. Some disks ignore capitals and characters without a width. */
export const isOwn = (name) => OWN.has(name.replace(/\p{Default_Ignorable_Code_Point}/gu, "").toLowerCase());
/** Whether something, or a folder that it is in, begins with a dot. Such files often hold passwords, so they have no link unless their owner makes one. */
export const isHidden = (value) => value.split("/").some((part) => part.startsWith("."));

/** The name as it can be stored: no control characters, nothing that Windows refuses, and not too long. */
export function cleanName(name) {
    if (typeof name !== "string" || /[\\/]/.test(name)) return null;

    const clean = name
        .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, "")
        .replace(/[<>:"|?*]/g, "_")
        // Windows drops trailing dots
        .replace(/^\s+|[.\s]+$/g, "");
    if (!clean || isOwn(clean)) return null;

    let { stem, ext } = splitExtension(clean);
    if (Buffer.byteLength(ext) > 32) {
        stem = clean;
        ext = "";
    }
    const characters = [...stem];
    while (Buffer.byteLength(characters.join("") + ext) > MAX_NAME_BYTES) characters.pop();
    return characters.join("") + ext;
}

/** A name without the characters that RANDOM_NAMES added, as its owner gave it. Nobody gives a name that looks like that. */
export function givenName(name) {
    const { stem, ext } = splitExtension(name);
    return stem.replace(/(?<=.)~[\w-]{12}(?=(\(\d+\))?$)/, "") + ext;
}

/** Turns what a program such as ShareX sends into a name for a file that gets a link right away, or returns null. So it never begins with a dot. */
export const sanitizeFilename = (name) => (typeof name === "string" ? cleanName(name.split(/[\\/]/).pop().replace(/^[.\s\p{C}]+/u, "")) : null);

/** True when a name refers to an entry directly inside the upload directory. */
export function isPlainName(name) {
    return Boolean(name) && name !== "." && name !== ".." && !name.includes("\0") && path.basename(name) === name;
}

export function formatBytes(bytes) {
    if (bytes === 0) return "0 Bytes";
    const sizes = ["Bytes", "KB", "MB", "GB", "TB"];
    const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), sizes.length - 1);
    return `${(bytes / 1024 ** i).toFixed(2)} ${sizes[i]}`;
}

/** What is shown with a new connection link, wherever it is asked for. */
export const howToConnect = (link) => `
  ${styleText("bold", "Connect a computer")}
  1. In the DevDrop app, choose "Your own server".
  2. Paste this whole link:

${link}

  It works for one computer and for one hour.
  ${styleText("yellow", "Do not share it: it gives full access to your files.")}
`;
