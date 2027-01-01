import { randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../config/index.js";
import { formatBytes, splitExtension } from "../utils/helpers.js";
import { linkAddress } from "./link-address.js";
import { locked } from "./lock.js";

// Inside the upload directory, so that a finished file can be renamed into place.
export const PARTIAL_DIR = path.join(config.UPLOAD_DIR, ".partial");
const LOG_DAYS = 30;
const STALE_PARTIAL_MS = 24 * 60 * 60 * 1000;

export class FileTooLargeError extends Error {}

/** Request logs have addresses of visitors in them, so they are not kept forever. */
export async function removeOldLogs(now = Date.now()) {
    const oldest = new Date(now - LOG_DAYS * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    for (const name of await fs.readdir(config.LOG_DIR)) {
        if (/^\d{4}-\d{2}-\d{2}\.log$/.test(name) && name.slice(0, 10) < oldest) await fs.rm(path.join(config.LOG_DIR, name), { force: true });
    }
}

export async function ensureDirs() {
    await fs.mkdir(PARTIAL_DIR, { recursive: true });
    await fs.mkdir(config.LOG_DIR, { recursive: true });

    // Left behind only if the server was killed during an upload, or while it emptied the trash
    for (const name of await fs.readdir(PARTIAL_DIR)) {
        const file = path.join(PARTIAL_DIR, name);
        const stats = await fs.stat(file);
        if (Date.now() - stats.mtimeMs > STALE_PARTIAL_MS) await fs.rm(file, { recursive: true, force: true });
    }
}

/** With RANDOM_NAMES, adds characters that nobody can guess. `givenName` takes them away again for a download. */
export function randomized(name) {
    if (!config.RANDOM_NAMES) return name;
    const { stem, ext } = splitExtension(name);
    return `${stem}~${randomBytes(9).toString("base64url")}${ext}`;
}

/** Creates an empty file under the first free name, so two uploads never share one. */
async function reserveName(wanted) {
    const { stem, ext } = splitExtension(randomized(wanted));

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

/** Streams a request to disk, then lets `finish` put the file in its place. Incomplete uploads leave nothing behind. */
export async function receivePartial(req, finish, most = config.MAX_FILE_SIZE) {
    const partial = path.join(PARTIAL_DIR, randomUUID());

    try {
        const file = await fs.open(partial, "wx");
        try {
            let received = 0;
            // Keep the connection open on an early exit, so that the client gets the error
            for await (const chunk of req.iterator({ destroyOnReturn: false })) {
                received += chunk.length;
                if (received > most) throw new FileTooLargeError();
                await file.appendFile(chunk);
            }
        } finally {
            await file.close();
        }

        return await finish(partial);
    } catch (err) {
        await fs.rm(partial, { force: true });
        throw err;
    }
}

/** Stores an upload directly in the upload directory and returns its name. */
export const saveUpload = (req, wantedName) => receivePartial(req, (partial) => locked(async () => {
    const name = await reserveName(wantedName);
    const destination = path.join(config.UPLOAD_DIR, name);
    try {
        await fs.rename(partial, destination);
    } catch (err) {
        await fs.rm(destination, { force: true });
        throw err;
    }
    return name;
}));

/** The public link of a file, which can be in a folder. */
export function fileUrl(name) {
    return `${linkAddress()}/files/${name.split("/").map(encodeURIComponent).join("/")}`;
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
