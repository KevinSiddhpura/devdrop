import { randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../config/index.js";
import { formatBytes, isPlainName, splitExtension } from "../utils/helpers.js";

// Inside the upload directory, so that a finished file can be renamed into place.
// Dot directories are never served or listed.
const PARTIAL_DIR = path.join(config.UPLOAD_DIR, ".partial");
const STALE_PARTIAL_MS = 24 * 60 * 60 * 1000;

export class FileTooLargeError extends Error {}

export async function ensureDirs() {
    await fs.mkdir(PARTIAL_DIR, { recursive: true });
    await fs.mkdir(config.LOG_DIR, { recursive: true });

    // Left behind only if the server was killed during an upload
    for (const name of await fs.readdir(PARTIAL_DIR)) {
        const file = path.join(PARTIAL_DIR, name);
        const stats = await fs.stat(file);
        if (Date.now() - stats.mtimeMs > STALE_PARTIAL_MS) await fs.rm(file, { force: true });
    }
}

/** Creates an empty file under the first free name, so two uploads never share one. */
async function reserveName(wanted) {
    let { stem, ext } = splitExtension(wanted);
    if (config.RANDOM_NAMES) stem += `-${randomBytes(9).toString("base64url")}`;

    for (let counter = 0; ; counter++) {
        const name = counter === 0 ? stem + ext : `${stem}(${counter})${ext}`;
        try {
            await (await fs.open(path.join(config.UPLOAD_DIR, name), "wx")).close();
            return name;
        } catch (err) {
            if (err.code !== "EEXIST") throw err;
        }
    }
}

/** Streams a request to disk and returns the stored name. Incomplete uploads leave nothing behind. */
export async function saveUpload(req, wantedName) {
    const partial = path.join(PARTIAL_DIR, randomUUID());

    try {
        const file = await fs.open(partial, "wx");
        try {
            let received = 0;
            // Keep the connection open on an early exit, so that the client gets the error
            for await (const chunk of req.iterator({ destroyOnReturn: false })) {
                received += chunk.length;
                if (received > config.MAX_FILE_SIZE) throw new FileTooLargeError();
                await file.appendFile(chunk);
            }
        } finally {
            await file.close();
        }

        const name = await reserveName(wantedName);
        const destination = path.join(config.UPLOAD_DIR, name);
        try {
            await fs.rename(partial, destination);
        } catch (err) {
            await fs.rm(destination, { force: true });
            throw err;
        }
        return name;
    } catch (err) {
        await fs.rm(partial, { force: true });
        throw err;
    }
}

export function fileUrl(name) {
    return `${config.DOMAIN}/files/${encodeURIComponent(name)}`;
}

export async function listFiles() {
    const entries = await fs.readdir(config.UPLOAD_DIR);
    const files = await Promise.all(
        entries.map(async (name) => {
            // A file can be deleted between the two calls
            const stats = await fs.stat(path.join(config.UPLOAD_DIR, name)).catch(() => null);
            if (!stats?.isFile()) return null;
            return {
                name,
                url: fileUrl(name),
                size: formatBytes(stats.size),
                bytes: stats.size,
                created: stats.birthtime
            };
        })
    );
    return files.filter(Boolean).sort((a, b) => b.created - a.created);
}

/** Returns false when there is no such file. */
export async function deleteFile(name) {
    if (!isPlainName(name)) return false;
    const file = path.join(config.UPLOAD_DIR, name);
    try {
        if (!(await fs.lstat(file)).isFile()) return false;
        await fs.unlink(file);
        return true;
    } catch (err) {
        if (err.code === "ENOENT") return false;
        throw err;
    }
}

export async function getStorageStats() {
    const files = await listFiles();
    const totalSize = files.reduce((sum, file) => sum + file.bytes, 0);

    return {
        totalFiles: files.length,
        totalSize,
        totalSizeFormatted: formatBytes(totalSize),
        maxFileSize: config.MAX_FILE_SIZE
    };
}
