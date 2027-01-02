// Several files and folders behind one link, for somebody who gets them on a page of their own. While something is shared,
// its usual address does not work, or it would be a way around the password.
// A request is the other way around: `into` is the folder that visitors can put files in, without seeing what is there.
// It can ask for several things, each with a folder of its own and its own rules. Then files only go to those.
import { randomUUID } from "node:crypto";
import { chosenName, ended, idFor, inside, isId, key, markOf, readList, saveList, seal, toTime } from "./guard.js";
import { linkAddress } from "./link-address.js";

const FILE = "shares.json";
const MOST = 500;
// Each has a `key` for its owner, and an `id` in its address that is null while it is off. Items keep their place in the list,
// because the addresses of their files have it. One in the trash has no path.
let shares = [];
let paths = new Set();
const moving = new Set(); // Still at the old place for a moment
function use(next) {
    shares = next;
    paths = new Set(next.flatMap((one) => one.items).filter((path) => path !== null).map(key));
}
use(readList(FILE));

function save(next) {
    saveList(FILE, next);
    use(next);
}

export const hasShares = () => paths.size > 0;
/** Whether something is shared, by itself or with a folder above it. */
export function isShared(value) {
    if (!hasShares() && moving.size === 0) return false;
    for (let at = key(value); ; at = at.slice(0, at.lastIndexOf("/"))) {
        if (paths.has(at) || moving.has(at)) return true;
        if (!at.includes("/")) return false;
    }
}

const forOwner = (one) => ({
    id: one.key,
    name: one.name,
    url: one.id && `${linkAddress()}/s/${one.id}`,
    address: chosenName(one.id),
    items: one.items.filter((path) => path !== null),
    off: one.id === null,
    expires: one.expires,
    ended: ended(one),
    password: one.password !== null,
    passwordMark: markOf(one.password),
    created: one.created,
    opened: one.opened,
    lastOpened: one.lastOpened,
    downloads: one.downloads
});
const isRequest = (one) => one.into !== undefined;
const forAsker = (one) => ({
    ...forOwner(one),
    items: undefined,
    folder: one.into,
    received: one.received,
    receivedBytes: one.receivedBytes,
    lastReceived: one.lastReceived,
    types: one.types ?? null,
    most: one.most ?? null,
    folders: (one.folders ?? []).map(({ key: id, into, note, types, most, needed, received }) => ({ id, path: into, note, types, most, needed, received }))
});
const about = (one) => (isRequest(one) ? forAsker(one) : forOwner(one));
export const listShares = () => shares.filter((one) => !isRequest(one)).map(forOwner).reverse();
export const listRequests = () => shares.filter(isRequest).map(forAsker).reverse();

/** Null when there are too many already. */
export async function addShare({ name, items = [], into, types = null, most = null, folders = [], expires = null, password = null, address }) {
    const sealed = await seal(password);
    if (shares.length >= MOST) return null;
    const share = { key: randomUUID(), id: idFor(address), name, items, expires: toTime(expires), password: sealed, created: new Date().toISOString(), opened: 0, lastOpened: null, downloads: 0, ...(into !== undefined && { into, types, most, folders, received: 0, receivedBytes: 0, lastReceived: null }) };
    save([...shares, share]);
    return about(share);
}
/** What is not mentioned stays. One that was off gets a new address, so the old one never works again. */
export async function changeShare(id, { name, off, expires, password, address, types, most, folders }) {
    const sealed = await seal(password);
    const before = shares.find((one) => one.key === id);
    if (!before) return null;
    const share = {
        ...before,
        id: off ? null : idFor(address, before.id),
        name: name ?? before.name,
        expires: expires === undefined ? before.expires : toTime(expires),
        password: sealed === undefined ? before.password : sealed,
        ...(types !== undefined && { types }),
        ...(most !== undefined && { most }),
        ...(folders !== undefined && { folders })
    };
    save(shares.map((one) => (one === before ? share : one)));
    return about(share);
}
export function removeShare(id) {
    if (!shares.some((one) => one.key === id)) return false;
    save(shares.filter((one) => one.key !== id));
    return true;
}

/** The folders of a request by its owner's id, or null when there is no such request. */
export function foldersOf(id) {
    const one = shares.find((share) => share.key === id);
    return one && isRequest(one) ? { into: one.into, folders: one.folders ?? [] } : null;
}

/** The share behind an address, or null once it has ended. */
export const findShare = (id) => shares.find((one) => isId(one, id) && !ended(one)) ?? null;
/** The owner's id of the share with this address, also after it has ended. */
export const shareAt = (id) => shares.find((one) => isId(one, id))?.key;

// Written down a moment later, so many visitors at once do not keep the disk busy
let later = null;
function countLater() {
    later ??= setTimeout(() => {
        later = null;
        try {
            saveList(FILE, shares);
        } catch (err) {
            console.error("Failed to save how often shares were opened:", err.message);
        }
    }, 1000);
}
export function countVisit(share) {
    share.opened++;
    share.lastOpened = new Date().toISOString();
    countLater();
}
export function countDownload(share) {
    share.downloads++;
    countLater();
}
/** It may have been changed while the file was on its way. */
export function countReceived({ key: its }, bytes, folder) {
    const one = shares.find((share) => share.key === its);
    if (!one) return;
    one.received++;
    one.receivedBytes += bytes;
    one.lastReceived = new Date().toISOString();
    const kept = folder && one.folders?.find((each) => each.key === folder.key);
    if (kept) kept.received++;
    countLater();
}

// ---------- when files are moved or deleted ----------
const INTO = -1; // In the place of the number of an item. The folders of a request have their key there
const change = (work) => {
    let changed = false;
    const follow = (path, one, i) => {
        const now = work(path, one, i);
        if (now !== path) changed = true;
        return now;
    };
    const next = shares.map((one) => ({ ...one, items: one.items.map((path, i) => follow(path, one, i)), ...(isRequest(one) && {
        into: follow(one.into, one, INTO),
        folders: (one.folders ?? []).map((each) => ({ ...each, into: follow(each.into, one, each.key) }))
    }) }));
    if (changed) save(next);
};
const followed = (from, to) => change((path) => (path !== null && inside(path, from) ? to + path.slice(from.length) : path));
/** Does a move, with the shares going along. Meanwhile, neither place can be opened with the usual address. */
export async function movingShares(from, to, work) {
    const shared = isShared(from);
    if (shared) moving.add(key(from));
    followed(from, to);
    try {
        return await work();
    } catch (err) {
        followed(to, from);
        throw err;
    } finally {
        if (shared) moving.delete(key(from));
    }
}
/** What is shared of something that goes to the trash. Another file that gets its name later must not be shared. */
export const sharesIn = (value) => shares.flatMap((one) => [...one.items.entries(), [INTO, one.into ?? null], ...(one.folders ?? []).map((each) => [each.key, each.into])].flatMap(([item, path]) => (path !== null && inside(path, value) ? [{ share: one.key, item, path: path.slice(value.length) }] : [])));
export const forgetShares = (value) => change((path) => (path !== null && inside(path, value) ? null : path));
/** Puts back what `sharesIn` gave, for something that is at `value` now. */
export function rememberShares(value, list = []) {
    change((path, one, i) => {
        const was = path === null && list.find((entry) => entry.share === one.key && entry.item === i);
        return was ? value + was.path : path;
    });
}
