// Several files and folders behind one link, for somebody who gets them on a page of their own. While something is shared,
// its usual address does not work, or it would be a way around the password.
import { randomUUID } from "node:crypto";
import { ended, inside, key, newCode, readList, saveList, seal, toTime } from "./guard.js";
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
    items: one.items.filter((path) => path !== null),
    off: one.id === null,
    expires: one.expires,
    ended: ended(one),
    password: one.password !== null,
    created: one.created,
    opened: one.opened,
    lastOpened: one.lastOpened,
    downloads: one.downloads
});
export const listShares = () => shares.map(forOwner).reverse();

/** Null when there are too many already. */
export async function addShare({ name, items, expires = null, password = null }) {
    const sealed = await seal(password);
    if (shares.length >= MOST) return null;
    const share = { key: randomUUID(), id: newCode(), name, items, expires: toTime(expires), password: sealed, created: new Date().toISOString(), opened: 0, lastOpened: null, downloads: 0 };
    save([...shares, share]);
    return forOwner(share);
}
/** What is not mentioned stays. One that was off gets a new address, so the old one never works again. */
export async function changeShare(id, { name, off, expires, password }) {
    const sealed = await seal(password);
    const before = shares.find((one) => one.key === id);
    if (!before) return null;
    const share = {
        ...before,
        id: off ? null : before.id ?? newCode(),
        name: name ?? before.name,
        expires: expires === undefined ? before.expires : toTime(expires),
        password: sealed === undefined ? before.password : sealed
    };
    save(shares.map((one) => (one === before ? share : one)));
    return forOwner(share);
}
export function removeShare(id) {
    if (!shares.some((one) => one.key === id)) return false;
    save(shares.filter((one) => one.key !== id));
    return true;
}

/** The share behind an address, or null once it has ended. */
export const findShare = (id) => shares.find((one) => one.id !== null && one.id === id && !ended(one)) ?? null;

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
/** The link of a single file has no `key`, and nothing is counted for it. */
export function countVisit(share) {
    if (!share.key) return;
    share.opened++;
    share.lastOpened = new Date().toISOString();
    countLater();
}
export function countDownload(share) {
    if (!share.key) return;
    share.downloads++;
    countLater();
}

// ---------- when files are moved or deleted ----------
const change = (work) => {
    let changed = false;
    const next = shares.map((one) => ({ ...one, items: one.items.map((path, i) => {
        const now = work(path, one, i);
        if (now !== path) changed = true;
        return now;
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
export const sharesIn = (value) => shares.flatMap((one) => one.items.flatMap((path, item) => (path !== null && inside(path, value) ? [{ share: one.key, item, path: path.slice(value.length) }] : [])));
export const forgetShares = (value) => change((path) => (path !== null && inside(path, value) ? null : path));
/** Puts back what `sharesIn` gave, for something that is at `value` now. */
export function rememberShares(value, list = []) {
    change((path, one, i) => {
        const was = path === null && list.find((entry) => entry.share === one.key && entry.item === i);
        return was ? value + was.path : path;
    });
}
