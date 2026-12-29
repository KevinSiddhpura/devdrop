// The address that links begin with. Usually that is DOMAIN. The owner can give links a domain of their own in the desktop app,
// and everything that was given away with DOMAIN keeps working, because both lead to this server.
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { config } from "../config/index.js";

const FILE = path.join(config.UPLOAD_DIR, ".devdrop", "address.json");
const TRYING = 10 * 60 * 1000;
const NAME = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])$/;

let own = null;
try {
    own = JSON.parse(fs.readFileSync(FILE, "utf8")).url;
} catch (err) {
    if (err.code !== "ENOENT") throw new Error(`${FILE} cannot be read: ${err.message}`);
}
let trying = null; // The domain that is being tried out now, and what only this server says there

/** What links begin with, without a slash at the end. */
export const linkAddress = () => own ?? config.DOMAIN;
export const ownAddress = () => own;

/** The parts of an address that can be used, or null. It has to be a domain with HTTPS and nothing behind it. */
function parse(value) {
    if (typeof value !== "string" || !URL.canParse(value)) return null;
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash || !NAME.test(url.hostname)) return null;
    return { host: url.hostname, url: url.origin };
}

export const domainOf = (value) => parse(value)?.host ?? null;

/** Begins to try a domain. Whoever asks for it at its address then gets the answer that is returned here, if it leads to this server. */
export function tryAddress(value) {
    const found = parse(value);
    if (!found) return null;
    trying = { host: found.host, proof: randomBytes(24).toString("base64url"), until: Date.now() + TRYING };
    return { proof: trying.proof };
}
const current = () => (trying && trying.until > Date.now() ? trying : null);
export const proof = () => current()?.proof ?? null;

/** Uses a domain that was tried out before, or DOMAIN again with null. False when it was not tried. */
export function useAddress(value) {
    const found = value === null ? null : parse(value);
    if (value !== null && (!found || current()?.host !== found.host)) return false;
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    if (found) {
        fs.writeFileSync(`${FILE}.new`, JSON.stringify({ url: found.url }), { mode: 0o600, flush: true });
        fs.renameSync(`${FILE}.new`, FILE);
    } else fs.rmSync(FILE, { force: true });
    own = found?.url ?? null;
    return true;
}
/** Whether the web server in front may get a certificate for a domain. Others could point theirs here, and use up what one server may ask for. */
export const isOurs = (host) => host === current()?.host || (own !== null && host === new URL(own).hostname);
