import { createHash, randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { config } from "../config/index.js";
import { ownCertificate } from "./certificate.js";

// Next to the files, so that a server needs no other place to keep things. Dot directories are never served.
const FILE = path.join(config.UPLOAD_DIR, ".devdrop", "devices.json");
const MAX_DEVICES = 100;
const digest = (token) => createHash("sha256").update(token).digest("hex");
const HOUR = 60 * 60 * 1000;

let devices = [];
try {
    devices = JSON.parse(fs.readFileSync(FILE, "utf8"));
} catch (err) {
    // A damaged file must not silently let nobody in, or be overwritten
    if (err.code !== "ENOENT") throw new Error(`${FILE} cannot be read: ${err.message}`);
}

function save(next) {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFileSync(`${FILE}.new`, JSON.stringify(next, null, 2), { mode: 0o600, flush: true });
    fs.renameSync(`${FILE}.new`, FILE);
    devices = next;
}
const view = ({ id, name, added, used }) => ({ id, name, added, used });

/** Gives a computer a token of its own. Only its fingerprint is kept, so nobody can read the token on the server. */
export function addDevice(name) {
    if (devices.length >= MAX_DEVICES) return null;
    const token = `dd_${randomBytes(32).toString("base64url")}`;
    const clean = String(name ?? "").replace(/[\p{Cc}\p{Cf}]/gu, " ").trim().slice(0, 60) || "Computer";
    const device = { id: randomUUID(), name: clean, added: new Date().toISOString(), used: null, digest: digest(token) };
    save([...devices, device]);
    return { ...view(device), token };
}

export function findDevice(token) {
    const wanted = digest(token);
    const device = devices.find((one) => one.digest === wanted);
    if (!device) return null;
    if (!(Date.now() - Date.parse(device.used) < HOUR)) {
        try {
            save(devices.map((one) => (one === device ? { ...one, used: new Date().toISOString() } : one)));
        } catch (err) {
            console.error("Failed to note that a computer was used:", err.message);
        }
    }
    return view(device);
}

export const listDevices = () => devices.map(view);

export function removeDevice(id) {
    if (!devices.some((one) => one.id === id)) return false;
    save(devices.filter((one) => one.id !== id));
    return true;
}

const INVITE_LASTS = HOUR;
const MAX_INVITES = 20;
let invites = []; // Kept in memory only, so a restart ends them

/** A link that connects one computer, once. The code in it lets that computer in. */
export function invite() {
    const code = `ddc_${randomBytes(24).toString("base64url")}`;
    const expires = Date.now() + INVITE_LASTS;
    invites = [...invites.filter((one) => one.expires > Date.now()), { digest: digest(code), expires }].slice(-MAX_INVITES);
    // Not every server has a certificate that browsers know. The app then needs its fingerprint.
    const certificate = config.HTTPS ? `&cert=${ownCertificate(config.UPLOAD_DIR).fingerprint}` : "";
    return { link: `${config.DOMAIN}/#connect=${code}${certificate}`, expires: new Date(expires).toISOString() };
}
export const isInvite = (code) => invites.some((one) => one.digest === digest(code) && one.expires > Date.now());
export function useUpInvite(code) {
    invites = invites.filter((one) => one.digest !== digest(code));
}
