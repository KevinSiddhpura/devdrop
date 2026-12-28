import path from "node:path";
import { styleText } from "node:util";

const MAX_NAME_BYTES = 180;

export function splitExtension(name) {
    const ext = path.extname(name);
    return { stem: name.slice(0, name.length - ext.length), ext };
}

/** The name as it can be stored: no control characters, nothing that Windows refuses, and not too long. */
export const cleanName = (name) => (/[\\/]/.test(name) ? null : sanitizeFilename(name));

/** Turns a client-supplied name into one that is safe to store, or returns null. */
export function sanitizeFilename(name) {
    if (typeof name !== "string") return null;

    const clean = name
        .split(/[\\/]/)
        .pop()
        .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, "")
        .replace(/[<>:"|?*]/g, "_")
        .trim()
        // Dotfiles are never served, and Windows drops trailing dots
        .replace(/^[.\s]+|[.\s]+$/g, "");
    if (!clean) return null;

    let { stem, ext } = splitExtension(clean);
    if (Buffer.byteLength(ext) > 32) {
        stem = clean;
        ext = "";
    }
    const characters = [...stem];
    while (Buffer.byteLength(characters.join("") + ext) > MAX_NAME_BYTES) characters.pop();
    return characters.join("") + ext;
}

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
