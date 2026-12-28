import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../config/index.js";
import { cleanName, splitExtension } from "../utils/helpers.js";
import { locked } from "./lock.js";
import { fileUrl, PARTIAL_DIR, randomized, receivePartial } from "./storage.js";

const ROOT = config.UPLOAD_DIR;
// Dot directories are never served or listed.
const TRASH = path.join(ROOT, ".trash");
const MAX_DEPTH = 32;
const MAX_PATH_BYTES = 1000;
const DAY = 24 * 60 * 60 * 1000;

/** An answer for the client, with a code that programs can rely on. */
export class FileError extends Error {
    constructor(status, code, message) {
        super(message);
        Object.assign(this, { status, code });
    }
}
const notFound = () => new FileError(404, "not_found", "There is nothing with this name");
const taken = (name) => new FileError(409, "exists", `"${name}" already exists there`);

/** Splits a path such as "photos/summer" and refuses everything that could lead somewhere else. "" is the top folder. */
function parse(value) {
    if (typeof value !== "string") throw new FileError(400, "bad_path", "A path is missing");
    const parts = value.split("/").filter(Boolean);
    const unsafe = (part) => part.startsWith(".") || /[\\\u0000-\u001f]/.test(part) || (process.platform === "win32" && /[:. ]$|:/.test(part));
    if (parts.length > MAX_DEPTH || Buffer.byteLength(value) > MAX_PATH_BYTES || parts.some(unsafe)) {
        throw new FileError(400, "bad_path", "This path cannot be used");
    }
    return parts;
}

/** The place on disk, or null when it does not exist. Links are never followed, because they can lead out of the upload directory. */
async function find(parts) {
    let place = ROOT;
    let stats = await fs.stat(ROOT);
    for (const part of parts) {
        if (!stats.isDirectory()) return null;
        place = path.join(place, part);
        try {
            stats = await fs.lstat(place);
        } catch (err) {
            if (err.code === "ENOENT" || err.code === "ENAMETOOLONG") return null;
            throw err;
        }
        if (!stats.isDirectory() && !stats.isFile()) return null;
    }
    return { place, stats };
}
async function folder(parts) {
    const found = await find(parts);
    if (!found?.stats.isDirectory()) throw new FileError(404, "no_folder", "This folder does not exist");
    return found.place;
}
/** Splits off the last name, and checks that it is one that can be stored as it is. */
function target(value) {
    const parts = parse(value);
    const name = parts.pop();
    if (!name || cleanName(name) !== name) throw new FileError(400, "bad_name", "This name cannot be used");
    return { parent: parts, name };
}

/** Changes whenever the file does. */
const versionOf = (stats) => `${Math.round(stats.mtimeMs * 1000).toString(36)}-${stats.size.toString(36)}-${stats.ino.toString(36)}`;
const describe = (parts, stats) => {
    const isFolder = stats.isDirectory();
    return {
        name: parts.at(-1),
        path: parts.join("/"),
        type: isFolder ? "folder" : "file",
        bytes: isFolder ? null : stats.size,
        modified: stats.mtime,
        version: isFolder ? null : versionOf(stats),
        url: isFolder ? null : fileUrl(parts.join("/"))
    };
};

async function entries(parts, place) {
    const names = (await fs.readdir(place)).filter((name) => !name.startsWith("."));
    const all = [];
    // In groups, so that a folder with very many files does not need as many open files at once
    for (let i = 0; i < names.length; i += 100) {
        all.push(...await Promise.all(names.slice(i, i + 100).map(async (name) => {
            const stats = await fs.lstat(path.join(place, name)).catch(() => null);
            return stats && (stats.isFile() || stats.isDirectory()) ? describe([...parts, name], stats) : null;
        })));
    }
    return all.filter(Boolean);
}
async function* walk(parts = [], place = ROOT) {
    for (const item of await entries(parts, place).catch(() => [])) {
        yield item;
        if (item.type === "folder" && parts.length < MAX_DEPTH) yield* walk([...parts, item.name], path.join(place, item.name));
    }
}

export async function list(value) {
    const parts = parse(value);
    return { path: parts.join("/"), items: await entries(parts, await folder(parts)) };
}

/** Looks through all names, also in folders. */
export async function search(query, most = 200) {
    const wanted = String(query ?? "").trim().toLocaleLowerCase();
    if (!wanted) throw new FileError(400, "bad_query", "There is nothing to look for");
    const items = [];
    for await (const item of walk()) {
        if (!item.name.toLocaleLowerCase().includes(wanted)) continue;
        if (items.length === most) return { items, more: true };
        items.push(item);
    }
    return { items, more: false };
}

export async function usage() {
    let [files, bytes] = [0, 0];
    for await (const item of walk()) {
        if (item.type !== "file") continue;
        files++;
        bytes += item.bytes;
    }
    return { files, bytes };
}

/** The place of a file that somebody wants to download. */
export async function openFile(value) {
    const parts = parse(value);
    const found = parts.length > 0 && await find(parts);
    if (!found || !found.stats.isFile()) throw notFound();
    return { place: found.place, name: parts.at(-1), version: versionOf(found.stats) };
}

export function createFolder(value) {
    const { parent, name } = target(value);
    return locked(async () => {
        const place = path.join(await folder(parent), name);
        try {
            await fs.mkdir(place);
        } catch (err) {
            throw err.code === "EEXIST" ? taken(name) : err;
        }
        return describe([...parent, name], await fs.lstat(place));
    });
}

async function freeName(place, wanted) {
    const { stem, ext } = splitExtension(wanted);
    for (let counter = 0; ; counter++) {
        const name = counter === 0 ? wanted : `${stem}(${counter})${ext}`;
        if (!(await exists(path.join(place, name)))) return name;
    }
}
const exists = (place) => fs.lstat(place).then(() => true, (err) => {
    if (err.code === "ENOENT") return false;
    throw err;
});

/**
 * Stores a request as a file. `conflict` says what happens when the name is taken:
 * "fail" refuses, "keep" stores it next to the other one under a free name, and "replace" moves the other one to the trash.
 * With `version`, a file is only replaced while it is still that one, so nobody's changes get lost.
 */
export async function upload(req, value, conflict = "fail", version) {
    if (!["fail", "keep", "replace"].includes(conflict)) throw new FileError(400, "bad_conflict", "conflict must be fail, keep or replace");
    const { parent, name: wanted } = target(value);
    const check = async () => {
        const place = await folder(parent);
        const there = await find([...parent, wanted]);
        if (there?.stats.isDirectory() && conflict !== "keep") throw new FileError(409, "folder_exists", `A folder named "${wanted}" already exists there`);
        if (there && conflict === "fail") throw taken(wanted);
        if (version !== undefined && !(there && versionOf(there.stats) === version)) throw new FileError(409, "changed", "This file was changed or removed meanwhile");
        // With random names, a link must not be easy to guess. A file that is replaced keeps the name and the link it has.
        const name = there && conflict === "replace" ? wanted : randomized(wanted);
        return { place, name: there && conflict === "replace" ? name : await freeName(place, name), there };
    };
    await check(); // Before the transfer, so that nobody waits for an upload that is refused in the end

    return receivePartial(req, (partial) => locked(async () => {
        const { place, name, there } = await check();
        if (there && conflict === "replace") await discard([...parent, wanted], there.stats);
        await fs.rename(partial, path.join(place, name));
        return describe([...parent, name], await fs.lstat(path.join(place, name)));
    }));
}

/** Renames something, moves it to another folder, or both. */
export function move(from, to) {
    const source = parse(from);
    const { parent, name } = target(to);
    return locked(async () => {
        const found = source.length > 0 && await find(source);
        if (!found) throw notFound();
        if (found.stats.isDirectory() && source.every((part, i) => part === parent[i])) {
            throw new FileError(400, "into_itself", "A folder cannot be moved into itself");
        }
        const place = path.join(await folder(parent), name);
        const there = await fs.lstat(place).catch(() => null);
        // Where capitals make no difference, the new name can be the same file
        if (there && !(there.ino === found.stats.ino && there.dev === found.stats.dev)) throw taken(name);
        await fs.rename(found.place, place);
        return describe([...parent, name], await fs.lstat(place));
    });
}

// ---------- trash ----------
// Each item has its own folder: .trash/<id>/item is the file or folder, and info.json says where it was.
const isId = (id) => /^[0-9a-f-]{36}$/.test(id ?? "");

async function discard(parts, stats) {
    const place = path.join(ROOT, ...parts);
    if (config.TRASH_DAYS === 0) return fs.rm(place, { recursive: true, force: true });
    const box = path.join(TRASH, randomUUID());
    await fs.mkdir(box, { recursive: true });
    try {
        await fs.writeFile(path.join(box, "info.json"), JSON.stringify({ path: parts.join("/"), type: stats.isDirectory() ? "folder" : "file", bytes: stats.isDirectory() ? null : stats.size, deleted: new Date() }));
        await fs.rename(place, path.join(box, "item"));
    } catch (err) {
        await fs.rm(box, { recursive: true, force: true });
        throw err;
    }
}

/** Moves something to the trash. Links to it stop working right away. */
export function remove(value, { only } = {}) {
    const parts = parse(value);
    if (parts.length === 0) throw new FileError(400, "bad_path", "The top folder cannot be deleted");
    return locked(async () => {
        const found = await find(parts);
        if (!found || (only === "file" && !found.stats.isFile())) throw notFound();
        await discard(parts, found.stats);
    });
}

async function boxes() {
    const ids = (await fs.readdir(TRASH).catch(() => [])).filter(isId);
    return (await Promise.all(ids.map(async (id) => {
        try {
            const info = JSON.parse(await fs.readFile(path.join(TRASH, id, "info.json"), "utf8"));
            return { id, name: info.path.split("/").at(-1), ...info };
        } catch {
            return null; // Being made or removed right now
        }
    }))).filter(Boolean);
}
export async function listTrash() {
    const items = await boxes();
    return { days: config.TRASH_DAYS, items: items.sort((a, b) => b.deleted.localeCompare(a.deleted)) };
}

/** Puts something back where it was, under a free name if that one is taken by now. */
export function restore(id) {
    return locked(async () => {
        const box = (await boxes()).find((item) => item.id === id);
        if (!box) throw notFound();
        const parts = parse(box.path);
        const wanted = parts.pop();
        const made = [];
        for (const part of parts) {
            made.push(part);
            const there = await find(made);
            if (there?.stats.isFile()) throw new FileError(409, "exists", `"${made.join("/")}" is a file now, so its folder cannot be made again`);
            if (!there) await fs.mkdir(path.join(ROOT, ...made));
        }
        const place = await folder(parts);
        const name = await freeName(place, wanted);
        await fs.rename(path.join(TRASH, id, "item"), path.join(place, name));
        await fs.rm(path.join(TRASH, id), { recursive: true, force: true });
        return describe([...parts, name], await fs.lstat(path.join(place, name)));
    });
}

/** Removes one item from the trash for good, or everything when no id is given. */
export async function purge(id) {
    const place = id === undefined ? TRASH : path.join(TRASH, isId(id) ? id : "none");
    const gone = path.join(PARTIAL_DIR, randomUUID());
    const found = await locked(async () => {
        if (!(await exists(place))) return false;
        await fs.rename(place, gone);
        return true;
    });
    if (!found && id !== undefined) throw notFound();
    // Out of the way already, so a large folder does not hold up anything else
    await fs.rm(gone, { recursive: true, force: true });
}

/** Removes what has been in the trash for longer than TRASH_DAYS. */
export async function purgeOld() {
    const limit = Date.now() - config.TRASH_DAYS * DAY;
    for (const item of await boxes()) if (Date.parse(item.deleted) < limit) await purge(item.id).catch(() => {});
}
export function watchTrash() {
    const clean = () => purgeOld().catch((err) => console.error("Failed to clean the trash:", err.message));
    clean();
    setInterval(clean, DAY / 4).unref();
}
