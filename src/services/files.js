import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../config/index.js";
import { cleanName, givenName, isHidden, isOwn, splitExtension } from "../utils/helpers.js";
import { idFor, inside as isInside, key, whatIsWrong } from "./guard.js";
import { followMove, forget, isOff, limit, limitsIn, linkAt, linkOf, remember, unlimit } from "./links.js";
import { locked } from "./lock.js";
import { addShare, changeShare, countReceived, foldersOf, forgetShares, isShared, movingShares, rememberShares, removeShare, shareAt, sharesIn } from "./shares.js";
import { mostOf, takes, whatIsWrongWith } from "./rules.js";
import { FileTooLargeError, PARTIAL_DIR, randomized, receivePartial, removeOldLogs } from "./storage.js";

const ROOT = config.UPLOAD_DIR;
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
    const unsafe = (part) => part === "." || part === ".." || isOwn(part) || /[\\\u0000-\u001f]/.test(part) || (process.platform === "win32" && /[:. ]$|:/.test(part));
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
    // Windows also knows a short name for everything, such as DEVDRO~1. What counts is the real one.
    if (process.platform === "win32") {
        const [root, real] = await Promise.all([ROOT, place].map((one) => fs.realpath(one).catch(() => null)));
        if (real === null || key(path.relative(root, real)) !== key(parts.join(path.sep))) return null;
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
        ...(!isFolder && givenName(parts.at(-1)) !== parts.at(-1) && { saveAs: givenName(parts.at(-1)) }),
        ...(isFolder ? { url: null } : linkOf(parts.join("/")))
    };
};

/** In groups, so that a folder with very many files does not need as many open files at once. */
async function inGroups(all, work) {
    const done = [];
    for (let i = 0; i < all.length; i += 100) done.push(...await Promise.all(all.slice(i, i + 100).map(work)));
    return done;
}
/** What is in a folder, without what DevDrop keeps there itself, and without links. */
const inside = async (place) => (await fs.readdir(place, { withFileTypes: true })).filter((one) => !isOwn(one.name) && (one.isFile() || one.isDirectory()));
/** Goes through all folders. Their files are only looked at by whoever needs more than the name. */
async function* walk(parts = [], place = ROOT) {
    const all = await inside(place).catch(() => []);
    yield { parts, place, all };
    if (parts.length >= MAX_DEPTH) return;
    for (const one of all) if (one.isDirectory()) yield* walk([...parts, one.name], path.join(place, one.name));
}
/** Null when it was removed a moment ago. */
const statsOf = (place) => fs.lstat(place).catch(() => null);
const describeAll = async (parts, place, all) => (await inGroups(all, async ({ name }) => {
    const stats = await statsOf(path.join(place, name));
    return stats && describe([...parts, name], stats);
})).filter(Boolean);

export async function list(value) {
    const parts = parse(value);
    const place = await folder(parts);
    return { path: parts.join("/"), items: await describeAll(parts, place, await inside(place)) };
}

/** Looks through all names, also in folders. */
export async function search(query, most = 200) {
    const wanted = String(query ?? "").trim().toLocaleLowerCase();
    if (!wanted) throw new FileError(400, "bad_query", "There is nothing to look for");
    const items = [];
    for await (const { parts, place, all } of walk()) {
        const found = all.filter(({ name }) => name.toLocaleLowerCase().includes(wanted));
        items.push(...await describeAll(parts, place, found.slice(0, most + 1 - items.length)));
        if (items.length > most) return { items: items.slice(0, most), more: true };
    }
    return { items, more: false };
}

/** The files that were changed last, newest first. */
export async function recent(most = 24) {
    let items = [];
    for await (const { parts, place, all } of walk()) {
        const files = await describeAll(parts, place, all.filter((one) => one.isFile()));
        items = [...items, ...files].sort((a, b) => b.modified - a.modified).slice(0, most);
    }
    return { items };
}

export async function usage() {
    let [files, bytes] = [0, 0];
    for await (const { place, all } of walk()) {
        for (const stats of await inGroups(all.filter((one) => one.isFile()), ({ name }) => statsOf(path.join(place, name)))) {
            if (!stats) continue;
            files++;
            bytes += stats.size;
        }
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

/** Two links can't have the same address. `own` is what may have it already. */
const isFree = (address, own) => [shareAt(address), linkAt(address)].every((one) => one === undefined || one === own);
function checkFree(address, own) {
    if (address && !isFree(address, own)) throw new FileError(409, "address_taken", "Another link has this address already");
}

/** Changes who can open a file with a link. Without `wish`, everybody who knows its usual address can again. */
export function changeLink(value, wish) {
    const problem = wish && whatIsWrong(wish);
    if (problem) throw new FileError(400, "bad_limit", problem);
    return locked(async () => {
        const parts = parse(value);
        const found = parts.length > 0 && await find(parts);
        if (!found || !found.stats.isFile()) throw notFound();
        if (wish) {
            checkFree(wish.address, parts.join("/"));
            await limit(parts.join("/"), wish);
        }
        else if (isShared(parts.join("/"))) throw new FileError(409, "shared", "Its usual link does not work while it is shared");
        else unlimit(parts.join("/"));
        return describe(parts, found.stats);
    });
}

// ---------- shares ----------
const MOST_ITEMS = 200;
const checkShare = (wish) => {
    const problem = whatIsWrong(wish);
    if (problem) throw new FileError(400, "bad_limit", problem);
};
const titleOf = (value) => (typeof value === "string" ? [...value.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, " ").trim()].slice(0, 100).join("") : "");

/** Puts files and folders behind one new link. */
export function share(paths, { name, expires, password, address }) {
    checkShare({ expires, password, address });
    if (!Array.isArray(paths) || paths.length === 0 || paths.length > MOST_ITEMS) throw new FileError(400, "bad_share", `Choose 1 to ${MOST_ITEMS} files or folders`);
    return locked(async () => {
        const all = [];
        for (const value of paths) {
            const parts = parse(value);
            if (parts.length === 0) throw new FileError(400, "bad_path", "The top folder cannot be shared");
            if (!await find(parts)) throw notFound();
            all.push(parts.join("/"));
        }
        checkFree(address);
        // What is in a folder that is shared too comes along with it
        const items = [...new Set(all)].filter((one) => !all.some((other) => other !== one && one.startsWith(`${other}/`)));
        const made = await addShare({ name: titleOf(name) || (items.length === 1 ? givenName(items[0].split("/").at(-1)) : "Files for you"), items, expires, password, address });
        if (!made) throw new FileError(409, "too_many_shares", "There are too many shares. Remove one first");
        return made;
    });
}
export async function editShare(id, { types, most, folders, ...wish }) {
    checkShare(wish);
    checkRules({ types, most });
    const changed = await locked(async () => {
        checkFree(wish.address, id);
        const its = foldersOf(id);
        if (its?.into == null && folders?.length) throw new FileError(404, "no_folder", "The folder of this link does not exist");
        const rules = its && { types, most, ...(folders !== undefined && { folders: its.into === null ? [] : await makeFolders(parse(its.into), folders, its.folders) }) };
        return changeShare(id, { ...wish, ...rules, name: titleOf(wish.name) || undefined });
    });
    if (!changed) throw notFound();
    return changed;
}
export async function unshare(id) {
    if (!await locked(async () => removeShare(id))) throw notFound();
}

function checkRules(rules) {
    const problem = whatIsWrongWith(rules);
    if (problem) throw new FileError(400, "bad_rules", problem);
}
const MOST_FOLDERS = 40;
/** The folders that a link asks for, in the folder `parent`. One that is not there yet is made. Those in `before` are known by their id, and stay where they are. */
async function makeFolders(parent, wishes, before = []) {
    if (!Array.isArray(wishes) || wishes.length > MOST_FOLDERS) throw new FileError(400, "bad_rules", `Ask for up to ${MOST_FOLDERS} folders`);
    const all = wishes.map((wish) => {
        const { id, name, note = "", types = null, most = null, needed = false } = wish ?? {};
        checkRules({ note, types, most, needed });
        const had = before.find((one) => one.key === id);
        const clean = had ? null : cleanName(name);
        if (!had && (!clean || clean !== name)) throw new FileError(400, "bad_name", "This name cannot be used");
        return { key: had?.key ?? randomUUID(), into: had ? had.into : [...parent, name].join("/"), note: note.trim(), types, most, needed, received: had?.received ?? 0 };
    });
    const there = all.filter((one) => one.into !== null).map((one) => key(one.into));
    if (new Set(there).size < there.length) throw new FileError(400, "same_folder", "Two folders have the same name");
    const missing = [];
    for (const { into } of all.filter((one) => !before.some((had) => had.key === one.key))) {
        const found = await find(parse(into));
        if (found?.stats.isFile()) throw taken(into.split("/").at(-1));
        if (!found) missing.push(into);
    }
    for (const into of missing) await fs.mkdir(path.join(ROOT, ...parse(into)));
    return all;
}

/** Asks for files: whoever has the link can put some into a folder, and sees nothing of what is there. */
export function request(value, { name, expires, password, address, types, most, folders = [] }) {
    checkShare({ expires, password, address });
    checkRules({ types, most });
    return locked(async () => {
        const parts = parse(value);
        await folder(parts);
        checkFree(address);
        const made = await addShare({ name: titleOf(name) || "Send me your files", into: parts.join("/"), types, most, folders: await makeFolders(parts, folders), expires, password, address });
        if (!made) throw new FileError(409, "too_many_shares", "There are too many shares. Remove one first");
        return made;
    });
}
// Nobody who gets such a link should be able to fill the whole server
const MOST_RECEIVED = 5000;
const MOST_RECEIVED_BYTES = 20 * 1024 ** 3;
const MOST_ARRIVING = 20; // At the same time. What is not complete yet takes space too
const arriving = new Map();
// Folders that visitors are sending, and what each is called here. All files of one go to the same place, and never into a folder that was there before.
const bundles = new Map();
const MOST_BUNDLES = 2000;
/** The place for a file in a folder that a visitor sends, such as "Photos/2026". Missing folders are made. */
async function bundlePlace(parts, [top, ...rest], known) {
    const its = bundles.get(known);
    const at = [...parts, its ?? top];
    if (!its || !(await find(at))?.stats.isDirectory()) {
        at[at.length - 1] = await freeName(await folder(parts), top, true);
        await fs.mkdir(path.join(ROOT, ...at));
        bundles.set(known, at.at(-1));
        if (bundles.size > MOST_BUNDLES) bundles.delete(bundles.keys().next().value);
    }
    for (const part of rest) {
        at.push(part);
        const there = await find(at);
        if (there?.stats.isFile()) throw new FileError(400, "bad_name", "A file already has the name of this folder");
        if (!there) await fs.mkdir(path.join(ROOT, ...at));
    }
    return folder(at);
}
/** The names of the folders in `within`, as they can be stored. */
function bundleParts(within, batch) {
    if (within === undefined) return [];
    if (typeof within !== "string" || !/^[\w-]{16,64}$/.test(batch)) throw new FileError(400, "bad_name", "This folder cannot be used");
    const parts = within.split("/").map(cleanName);
    if (!parts.every(Boolean)) throw new FileError(400, "bad_name", "This folder cannot be used");
    return parts;
}
/** Stores what a visitor sends. A name that is taken gets a number, so nobody learns what is there or replaces it. What belongs to the same `batch` comes from one visitor. */
export async function receive(one, req, { name: wanted, to, in: within, batch }) {
    const name = typeof wanted === "string" && cleanName(wanted);
    if (!name) throw new FileError(400, "bad_name", "This name cannot be used");
    const inner = bundleParts(within, batch);
    const asked = one.folders?.length ? one.folders.find((each) => each.key === to && each.into !== null) : one;
    if (!asked) throw new FileError(409, "changed", "This folder is not asked for any more");
    if (!takes(asked, name)) throw new FileError(415, "bad_type", "This kind of file is not asked for");
    const most = mostOf(asked);
    const parts = parse(asked.into);
    await folder(parts);
    if (inner.length) parse([...parts, ...inner, name].join("/") + "_".repeat(40)); // With room for a number or random characters
    const full = (bytes) => {
        if (one.received >= MOST_RECEIVED || one.receivedBytes + bytes > MOST_RECEIVED_BYTES) throw new FileError(409, "full", "This link has taken all the files it can");
    };
    const length = Number(req.headers["content-length"]) || 0;
    if (length > most) throw new FileTooLargeError();
    full(length);
    const others = arriving.get(one.key) ?? 0;
    if (others >= MOST_ARRIVING) throw new FileError(429, "busy", "Too many files are arriving at once");
    arriving.set(one.key, others + 1);
    try {
        return await receivePartial(req, (partial) => locked(async () => {
            const { size } = await fs.lstat(partial);
            full(size);
            const place = inner.length ? await bundlePlace(parts, inner, `${one.key} ${asked.key} ${batch} ${key(inner[0])}`) : await folder(parts);
            await fs.rename(partial, path.join(place, await freeName(place, randomized(name))));
            countReceived(one, size, asked);
            return { bytes: size };
        }), most);
    } finally {
        const left = arriving.get(one.key) - 1;
        if (left) arriving.set(one.key, left); else arriving.delete(one.key);
    }
}

/** What is not shared along with the folder it is in: a file that nobody can open, and everything that begins with a dot. Choosing it by itself shares it. */
const isLeftOut = (parts, folder) => isHidden(parts.slice(folder.length).join("/")) || isOff(parts.join("/"));
/** Where something in a share is. `at` begins with the number of its item, so no address tells where the files are kept. */
async function findShared({ items }, at) {
    const [number, ...rest] = parse(at);
    const item = /^\d{1,3}$/.test(number ?? "") ? items[number] : null;
    if (!item) throw notFound();
    const parts = parse([item, ...rest].join("/"));
    if (rest.length > 0 && isLeftOut(parts, parse(item))) throw notFound();
    const found = await find(parts);
    if (!found) throw notFound();
    return { ...found, parts, name: parts.at(-1) };
}
const forVisitor = (at, name, stats) => ({ at, name: givenName(name), type: stats.isDirectory() ? "folder" : "file", bytes: stats.isDirectory() ? null : stats.size, modified: stats.mtime });
const foldersFirst = (a, b) => (a.type === b.type ? a.name.localeCompare(b.name, "en", { numeric: true }) : a.type === "folder" ? -1 : 1);

/** What a visitor sees: everything that is shared, or what is in one of its folders. */
export async function openShared(one, at = "") {
    if (at === "") {
        const all = await Promise.all(one.items.map(async (_, i) => {
            const found = await findShared(one, String(i)).catch(() => null);
            return found && forVisitor(String(i), found.name, found.stats);
        }));
        return { items: all.filter(Boolean).sort(foldersFirst) };
    }
    const { place, parts, name, stats } = await findShared(one, at);
    if (!stats.isDirectory()) return { name: givenName(name), place };
    const all = (await inside(place)).filter((entry) => !isLeftOut([...parts, entry.name], parts));
    const items = await inGroups(all, async (entry) => {
        const about = await statsOf(path.join(place, entry.name));
        return about && forVisitor(`${at}/${entry.name}`, entry.name, about);
    });
    return { name, items: items.filter(Boolean).sort(foldersFirst) };
}

/** Gives out names that are free in their folder. Two things can have the same one without what DevDrop or a disk added to tell them apart. */
function namer() {
    const names = new Set();
    return (wanted, isFolder) => {
        const { stem, ext } = isFolder ? { stem: wanted, ext: "" } : splitExtension(wanted);
        let name = wanted;
        for (let n = 1; names.has(name.toLowerCase()); n++) name = `${stem}(${n})${ext}`;
        names.add(name.toLowerCase());
        return name;
    };
}
/** Everything in a share, or only what is at the addresses in `some`, with the names and folders it has in a ZIP file. */
export async function everythingIn(one, some = one.items.map((_, i) => String(i))) {
    const all = [];
    const nameOf = namer();
    for (const start of new Set(some.map((at) => parse(at).join("/")))) {
        const found = await findShared(one, start).catch(() => null);
        if (!found) continue;
        if (found.stats.isFile()) {
            all.push({ name: nameOf(givenName(found.name)), place: found.place, bytes: found.stats.size, modified: found.stats.mtime });
            continue;
        }
        const name = nameOf(found.name, true);
        for await (const { parts, place, all: here } of walk(found.parts, found.place)) {
            if (isLeftOut(parts, found.parts)) continue;
            const folderName = [name, ...parts.slice(found.parts.length)].join("/");
            all.push({ name: `${folderName}/`, place: null, bytes: 0, modified: (await statsOf(place))?.mtime ?? new Date() });
            const nameHere = namer();
            for (const entry of here) if (entry.isDirectory()) nameHere(entry.name, true);
            const files = here.filter((entry) => entry.isFile() && !isLeftOut([...parts, entry.name], parts)).map((entry) => ({ entry, as: nameHere(givenName(entry.name)) }));
            all.push(...(await inGroups(files, async ({ entry, as }) => {
                const stats = await statsOf(path.join(place, entry.name));
                return stats?.isFile() && { name: `${folderName}/${as}`, place: path.join(place, entry.name), bytes: stats.size, modified: stats.mtime };
            })).filter(Boolean));
        }
    }
    return all;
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

async function freeName(place, wanted, isFolder = false) {
    const { stem, ext } = isFolder ? { stem: wanted, ext: "" } : splitExtension(wanted);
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
        if (there && conflict === "replace") await discard([...parent, wanted], there.stats, { stays: true });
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
        const [was, is] = [source.join("/"), [...parent, name].join("/")];
        await movingShares(was, is, async () => {
            if (there) {
                await fs.rename(found.place, place);
                return followMove(was, is);
            }
            // At both places while it moves, so its usual address never works for a moment
            remember(is, limitsIn(was));
            await fs.rename(found.place, place).catch((err) => {
                forget(is);
                throw err;
            });
            forget(was);
        });
        await versionsFollow(was, is);
        return describe([...parent, name], await fs.lstat(place));
    });
}

// ---------- trash ----------
// Each item has its own folder: .trash/<id>/item is the file or folder, and info.json says where it was.
const isId = (id) => /^[0-9a-f-]{36}$/.test(id ?? "");

const gone = (at) => {
    forget(at);
    forgetShares(at);
};
/** With `stays`, something else takes its place and keeps its link. */
async function discard(parts, stats, { stays = false } = {}) {
    const place = path.join(ROOT, ...parts);
    const at = parts.join("/");
    if (config.TRASH_DAYS === 0) {
        await fs.rm(place, { recursive: true, force: true });
        if (!stays) gone(at);
        return;
    }
    const box = path.join(TRASH, randomUUID());
    await fs.mkdir(box, { recursive: true });
    try {
        await fs.writeFile(path.join(box, "info.json"), JSON.stringify({ path: at, limits: limitsIn(at), shares: stays ? [] : sharesIn(at), ...(stays && { replaced: true }), type: stats.isDirectory() ? "folder" : "file", bytes: stats.isDirectory() ? null : stats.size, deleted: new Date() }));
        await fs.rename(place, path.join(box, "item"));
        if (!stays) gone(at);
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
    return { days: config.TRASH_DAYS, items: items.map((item) => ({ ...item, limits: undefined, shares: undefined, replaced: undefined })).sort((a, b) => b.deleted.localeCompare(a.deleted)) };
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
        // Before the file is there, so its usual address never works for a moment
        // Another link can have its address by now
        remember([...parts, name].join("/"), box.limits?.map((one) => (one.id && !isFree(one.id) ? { ...one, id: idFor(null) } : one)));
        rememberShares([...parts, name].join("/"), box.shares);
        await fs.rename(path.join(TRASH, id, "item"), path.join(place, name));
        await fs.rm(path.join(TRASH, id), { recursive: true, force: true });
        return describe([...parts, name], await fs.lstat(path.join(place, name)));
    });
}

// ---------- older versions ----------
// A file that was replaced is in the trash, with the path it had. So that is where its older versions are.
/** The newest one first, without the file as it is now. */
export async function versions(value) {
    const at = parse(value).join("/");
    const all = (await boxes()).filter((box) => box.type === "file" && key(box.path) === key(at));
    const items = await inGroups(all, async ({ id, bytes, deleted }) => {
        const stats = await statsOf(path.join(TRASH, id, "item"));
        return stats && { id, bytes, modified: stats.mtime, replaced: deleted };
    });
    return { days: config.TRASH_DAYS, items: items.filter(Boolean).sort((a, b) => b.modified - a.modified || b.replaced.localeCompare(a.replaced)) };
}
/** Something in the trash that somebody wants to look at. */
export async function openTrashed(id) {
    const box = (await boxes()).find((item) => item.id === id && item.type === "file");
    if (!box) throw notFound();
    const place = path.join(TRASH, id, "item");
    return { place, name: box.name, version: versionOf(await fs.lstat(place)) };
}
/** Puts an older version in the place of the file, which becomes an older version itself. Its link stays. */
export function useVersion(id) {
    return locked(async () => {
        const box = (await boxes()).find((item) => item.id === id && item.type === "file");
        if (!box) throw notFound();
        const parts = parse(box.path);
        const there = await find(parts);
        if (!there?.stats.isFile()) throw notFound();
        const item = path.join(TRASH, id, "item");
        const now = new Date();
        await fs.utimes(item, now, now); // It is changed now, and whoever has the file open notices
        await discard(parts, there.stats, { stays: true });
        await fs.rename(item, there.place);
        await fs.rm(path.join(TRASH, id), { recursive: true, force: true });
        return describe(parts, await fs.lstat(there.place));
    });
}
/** The older versions of what was moved or renamed go along. What was deleted stays under its old name. */
async function versionsFollow(from, to) {
    for (const { id, name: _, ...info } of await boxes()) {
        if (!info.replaced || !isInside(info.path, from)) continue;
        await fs.writeFile(path.join(TRASH, id, "info.json"), JSON.stringify({ ...info, path: to + info.path.slice(from.length) })).catch(() => {});
    }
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
/** Removes what is too old, now and every few hours. */
export function cleanUp() {
    const clean = () => Promise.all([purgeOld(), removeOldLogs()]).catch((err) => console.error("Failed to remove old files:", err.message));
    clean();
    setInterval(clean, DAY / 4).unref();
}
