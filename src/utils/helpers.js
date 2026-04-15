import path from "path";

export function sanitizeFilename(name) {
    if (!name || typeof name !== "string") return null;

    let clean = path.basename(name).trim();

    if (!clean || clean === "." || clean === ".." || clean.includes("..")) {
        return null;
    }

    clean = clean.replace(/\0/g, "");

    return clean || null;
}

export function formatBytes(bytes) {
    if (bytes === 0) return "0 Bytes";
    const sizes = ["Bytes", "KB", "MB", "GB"];
    const i = Math.floor(Math.log(bytes) / Math.log(1024));
    return (bytes / Math.pow(1024, i)).toFixed(2) + " " + sizes[i];
}