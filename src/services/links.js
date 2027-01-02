// Who can open a file with a link. Usually that is everybody who knows its address. A file can also have a link that ends or
// needs a password, or none at all. Its usual address does not work then, or it would be a way around the limit.
import { chosenName, ended, idFor, inside, isId, key, markOf, readList, saveList, seal, toTime } from "./guard.js";
import { isHidden } from "../utils/helpers.js";
import { linkAddress } from "./link-address.js";
import { hasShares, isShared } from "./shares.js";
import { fileUrl } from "./storage.js";

const FILE = "links.json";
let links = [];
let byPath = new Map(); // The same ones, because every file in a list is looked up
function use(next) {
    links = next;
    byPath = new Map(next.map((one) => [key(one.path), one]));
}
use(readList(FILE));

function save(next) {
    saveList(FILE, next);
    use(next);
}
const of = (value) => byPath.get(key(value));

/** The link of a file as its owner sees it: `url` is what can be given away, and `limit` is null for the usual one. */
export function linkOf(value) {
    const hidden = isHidden(value) && { hidden: true }; // It has no usual link
    const link = of(value);
    if (link) {
        return {
            url: link.id && `${linkAddress()}/s/${link.id}`,
            limit: { off: !link.id, expires: link.expires, ended: ended(link), password: link.password !== null, passwordMark: markOf(link.password), address: chosenName(link.id), ...hidden }
        };
    }
    if (isShared(value)) return { url: null, limit: { off: true, expires: null, ended: false, password: false, shared: true } };
    if (hidden) return { url: null, limit: { off: true, expires: null, ended: false, password: false, ...hidden } };
    return { url: fileUrl(value), limit: null };
}

/** Every file with a link that ends or needs a password. */
export const listLinks = () => links.filter((one) => one.id).map(({ path, opened = 0, lastOpened = null, downloads = 0 }) => ({ path, ...linkOf(path), opened, lastOpened, downloads }));

/** Whether the usual address of a file must not work. */
export const isLimited = (value) => of(value) !== undefined || isShared(value);
export const hasLimits = () => links.length > 0 || hasShares();
/** Whether its owner said that nobody else can open it. */
export const isOff = (value) => of(value)?.id === null;

/**
 * Limits the link of a file, or turns it off. A link that is limited already keeps its address and what is not mentioned.
 * One that was off gets a new address, so an old one never works again.
 */
export async function limit(value, { off = false, expires, password, address }) {
    const secret = await seal(password);
    const before = of(value);
    const kept = before?.id ? before : null;
    const link = off
        ? { path: value, id: null, expires: null, password: null }
        : {
            path: value,
            id: idFor(address, kept?.id),
            expires: expires === undefined ? kept?.expires ?? null : toTime(expires),
            password: secret === undefined ? kept?.password ?? null : secret,
            opened: kept?.opened ?? 0,
            lastOpened: kept?.lastOpened ?? null,
            downloads: kept?.downloads ?? 0
        };
    save([...links.filter((one) => one !== of(value)), link]);
}
/** Everybody who knows the usual address can open the file again. */
export function unlimit(value) {
    if (of(value)) save(links.filter((one) => key(one.path) !== key(value)));
}

/** For a new way of writing the same name. */
export function followMove(from, to) {
    if (links.some((one) => inside(one.path, from))) save(links.map((one) => (inside(one.path, from) ? { ...one, path: to + one.path.slice(from.length) } : one)));
}
/** Takes the limits of something that goes to the trash, as they are kept there. */
export const limitsIn = (value) => links.filter((one) => inside(one.path, value)).map((one) => ({ ...one, path: one.path.slice(value.length) }));
export function forget(value) {
    if (links.some((one) => inside(one.path, value))) save(links.filter((one) => !inside(one.path, value)));
}
/** Puts back what `limitsIn` gave, for something that is at `value` now. */
export function remember(value, limits) {
    if (limits?.length) save([...links.filter((one) => !inside(one.path, value)), ...limits.map((one) => ({ ...one, path: value + one.path }))]);
}

/** The link behind an address, or null once it has ended. */
export const findLink = (id) => links.find((one) => isId(one, id) && !ended(one)) ?? null;
/** The file whose link has this address, also after it has ended. */
export const linkAt = (id) => links.find((one) => isId(one, id))?.path;

// Written down a moment later, so many visitors at once do not keep the disk busy
let later = null;
/** Somebody opened a link, or downloaded its file. */
export function countLink(id, what = "opened") {
    const link = links.find((one) => one.id === id);
    if (!link) return;
    link[what] = (link[what] ?? 0) + 1;
    if (what === "opened") link.lastOpened = new Date().toISOString();
    later ??= setTimeout(() => {
        later = null;
        try {
            saveList(FILE, links);
        } catch (err) {
            console.error("Failed to save how often links were opened:", err.message);
        }
    }, 1000);
}
