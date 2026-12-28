// Who can open a file with a link. Usually that is everybody who knows its address. A file can also have a link that ends or
// needs a password, or none at all. Its usual address does not work then, or it would be a way around the limit.
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { config } from "../config/index.js";
import { linkAddress } from "./link-address.js";
import { fileUrl } from "./storage.js";

const FILE = path.join(config.UPLOAD_DIR, ".devdrop", "links.json");
const LONGEST = 10 * 366 * 24 * 60 * 60 * 1000;
const MAX_PASSWORD = 200;
const derive = promisify(scrypt);

/** Where capitals make no difference to the disk, they must make none here. */
const key = (value) => (["win32", "darwin"].includes(process.platform) ? value.normalize("NFC").toLowerCase() : value);

let links = [];
let byPath = new Map(); // The same ones, because every file in a list is looked up
function use(next) {
    links = next;
    byPath = new Map(next.map((one) => [key(one.path), one]));
}
try {
    use(JSON.parse(fs.readFileSync(FILE, "utf8")));
} catch (err) {
    // Without this list, files with a limit would be open to everybody
    if (err.code !== "ENOENT") throw new Error(`${FILE} cannot be read: ${err.message}`);
}

function save(next) {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFileSync(`${FILE}.new`, JSON.stringify(next, null, 2), { mode: 0o600, flush: true });
    fs.renameSync(`${FILE}.new`, FILE);
    use(next);
}

const of = (value) => byPath.get(key(value));
const ended = (link) => link.expires !== null && Date.parse(link.expires) <= Date.now();

/** The link of a file as its owner sees it: `url` is what can be given away, and `limit` is null for the usual one. */
export function linkOf(value) {
    const link = of(value);
    if (!link) return { url: fileUrl(value), limit: null };
    return {
        url: link.id && `${linkAddress()}/s/${link.id}`,
        limit: { off: !link.id, expires: link.expires, ended: ended(link), password: link.password !== null }
    };
}

/** Whether the usual address of a file must not work. */
export const isLimited = (value) => of(value) !== undefined;
export const hasLimits = () => links.length > 0;

/** An answer for the client, or null when everything about the limit is right. */
export function whatIsWrong({ off, expires, password } = {}) {
    if (off !== undefined && typeof off !== "boolean") return "off must be true or false";
    if (expires !== undefined && expires !== null) {
        const time = typeof expires === "string" ? Date.parse(expires) : NaN;
        if (!(time > Date.now() && time < Date.now() + LONGEST)) return "expires must be a time in the next ten years";
    }
    if (password !== undefined && password !== null && !(typeof password === "string" && password.length > 0 && password.length <= MAX_PASSWORD)) {
        return `password must have 1 to ${MAX_PASSWORD} characters`;
    }
    return null;
}

/**
 * Limits the link of a file, or turns it off. A link that is limited already keeps its address and what is not mentioned.
 * One that was off gets a new address, so an old one never works again.
 */
export async function limit(value, { off = false, expires, password }) {
    const secret = typeof password === "string" ? await seal(password) : password;
    const before = of(value);
    const kept = before?.id ? before : null;
    const link = off
        ? { path: value, id: null, expires: null, password: null }
        : {
            path: value,
            id: kept?.id ?? randomBytes(16).toString("base64url"),
            expires: expires === undefined ? kept?.expires ?? null : expires && new Date(expires).toISOString(),
            password: secret === undefined ? kept?.password ?? null : secret
        };
    save([...links.filter((one) => one !== of(value)), link]);
}
/** Everybody who knows the usual address can open the file again. */
export function unlimit(value) {
    if (isLimited(value)) save(links.filter((one) => key(one.path) !== key(value)));
}

const inside = (value, folder) => key(value) === key(folder) || key(value).startsWith(`${key(folder)}/`);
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
export const findLink = (id) => links.find((one) => one.id !== null && one.id === id && !ended(one)) ?? null;

async function seal(password) {
    const salt = randomBytes(16).toString("base64url");
    return { salt, hash: (await derive(password, salt, 32)).toString("base64url") };
}
export async function opens(link, password) {
    if (typeof password !== "string" || password.length > MAX_PASSWORD) return false;
    return timingSafeEqual(await derive(password, link.password.salt, 32), Buffer.from(link.password.hash, "base64url"));
}
/** What a browser keeps after the right password. It belongs to this link and this password, so a new password asks everybody again. */
export const passFor = (link) => createHash("sha256").update(`pass ${link.id} ${link.password.hash}`).digest("base64url");
export function isPass(link, value) {
    const [given, right] = [Buffer.from(String(value ?? "")), Buffer.from(passFor(link))];
    return given.length === right.length && timingSafeEqual(given, right);
}
