// What links and shares have in common: they can end or need a password, and are kept in a hidden folder next to the files.
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { config } from "../config/index.js";

const LONGEST = 10 * 366 * 24 * 60 * 60 * 1000;
const MAX_PASSWORD = 200;
const derive = promisify(scrypt);

/** Where capitals make no difference to the disk, they must make none here. */
export const key = (value) => (["win32", "darwin"].includes(process.platform) ? value.normalize("NFC").toLowerCase() : value);
export const inside = (value, folder) => key(value) === key(folder) || key(value).startsWith(`${key(folder)}/`);
export const ended = (one) => one.expires !== null && Date.parse(one.expires) <= Date.now();
// The last part of a link's address is a code, or a name that its owner chose, such as "summer-photos". Those have no capitals,
// so that it doesn't matter how somebody types them.
const CHOSEN = /^(?=.{3,40}$)[a-z\d]+(-[a-z\d]+)*$/;
/** Nobody can guess it, so it can be the only thing that protects a file. It never looks like a chosen name. */
export function newCode() {
    const code = randomBytes(16).toString("base64url");
    return CHOSEN.test(code) ? newCode() : code;
}
export const chosenName = (id) => (id && CHOSEN.test(id) ? id : null);
/** What a link's address ends with from now on: the name in `wish`, a code when that is null, or what it had when nothing is said. */
export const idFor = (wish, had) => wish || (had && (wish === undefined || !chosenName(had)) ? had : newCode());
export const isId = (one, asked) => one.id !== null && (one.id === asked || one.id === asked.toLowerCase());

/** A list in a file. Without it, files with a limit would be open to everybody, so the server does not start when it is broken. */
export function readList(name) {
    const file = path.join(config.UPLOAD_DIR, ".devdrop", name);
    try {
        return JSON.parse(fs.readFileSync(file, "utf8"));
    } catch (err) {
        if (err.code === "ENOENT") return [];
        throw new Error(`${file} cannot be read: ${err.message}`);
    }
}
export function saveList(name, list) {
    const file = path.join(config.UPLOAD_DIR, ".devdrop", name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(`${file}.new`, JSON.stringify(list, null, 2), { mode: 0o600, flush: true });
    fs.renameSync(`${file}.new`, file);
}

/** An answer for the client, or null when everything about the limit is right. */
export function whatIsWrong({ off, expires, password, address } = {}) {
    if (off !== undefined && typeof off !== "boolean") return "off must be true or false";
    if (expires !== undefined && expires !== null) {
        const time = typeof expires === "string" ? Date.parse(expires) : NaN;
        if (!(time > Date.now() && time < Date.now() + LONGEST)) return "expires must be a time in the next ten years";
    }
    if (password !== undefined && password !== null && !(typeof password === "string" && password.length > 0 && password.length <= MAX_PASSWORD)) {
        return `password must have 1 to ${MAX_PASSWORD} characters`;
    }
    if (address !== undefined && address !== null && !(typeof address === "string" && CHOSEN.test(address))) {
        return "address must have 3 to 40 small letters and digits, with single dashes between them";
    }
    return null;
}
export const toTime = (expires) => expires && new Date(expires).toISOString();

/** A password is only kept in a way that it cannot be read from. Null and undefined stay as they are. */
export async function seal(password) {
    if (typeof password !== "string") return password;
    const salt = randomBytes(16).toString("base64url");
    return { salt, hash: (await derive(password, salt, 32)).toString("base64url") };
}
export async function opens({ password: sealed }, password) {
    if (typeof password !== "string" || password.length > MAX_PASSWORD) return false;
    return timingSafeEqual(await derive(password, sealed.salt, 32), Buffer.from(sealed.hash, "base64url"));
}
/** Changes with the password and says nothing about it, so the app can tell if the one it knows is still right. */
export const markOf = (sealed) => sealed && createHash("sha256").update(`mark ${sealed.salt}`).digest("base64url").slice(0, 12);
/** What a browser keeps after the right password. It belongs to this link and this password, so a new password asks everybody again. */
export const passFor = ({ id, password }) => createHash("sha256").update(`pass ${id} ${password?.hash ?? ""}`).digest("base64url");
export function isPass(one, value) {
    const [given, right] = [Buffer.from(String(value ?? "")), Buffer.from(passFor(one))];
    return given.length === right.length && timingSafeEqual(given, right);
}
