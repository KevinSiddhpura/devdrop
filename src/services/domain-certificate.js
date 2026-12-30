// The certificate for a domain of somebody's own, for a server that does HTTPS itself. Everybody who comes by that domain gets it.
// By any other name, the server shows DevDrop's own certificate, because the connected computers know that one.
import { X509Certificate } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import tls from "node:tls";
import { config } from "../config/index.js";
import { getCertificate, newKey } from "./acme.js";
import * as cloudflare from "./cloudflare.js";
import * as duckdns from "./duckdns.js";
import { DomainError } from "./names.js";

const FILE = path.join(config.UPLOAD_DIR, ".devdrop", "domain.json");
const HALF_DAY = 12 * 60 * 60 * 1000;

let kept = null; // host, token, duck, account, key, cert. With a name at DuckDNS in `duck`, the token is for that, and otherwise for Cloudflare
let context = null;
let work = null; // What is being done now: host, and later code and detail if it failed

function hold(next) {
    context = next && tls.createSecureContext({ key: next.key, cert: next.cert });
    kept = next;
}
try {
    hold(JSON.parse(fs.readFileSync(FILE, "utf8")));
} catch (err) {
    // Without it, visitors see a warning, but nothing is lost
    if (err.code !== "ENOENT") console.error(`${FILE} cannot be read: ${err.message}`);
}

/** For the `SNICallback` of the server. */
export const certificateFor = (name, done) => done(null, name.toLowerCase() === kept?.host ? context : null);

/** What the app shows. The token never leaves the server again. */
export function certificateState() {
    if (!config.HTTPS) return null; // The web server in front takes care of it
    return {
        ways: ["cloudflare", "duckdns"],
        way: kept ? (kept.duck ? "duckdns" : "cloudflare") : null,
        host: kept?.host ?? null,
        until: kept ? new Date(new X509Certificate(kept.cert).validTo).toISOString() : null,
        busy: Boolean(work && !work.code),
        problem: work?.code ? { host: work.host, duck: work.duck, code: work.code, detail: work.detail } : null
    };
}

async function obtain({ host, token, duck, target }) {
    const now = { host, duck };
    work = now;
    try {
        const domain = duck ? duckdns.records(token, host, duck) : await cloudflare.records(token, host);
        if (target && !duck) await domain.lead(target);
        const account = kept?.account ?? newKey();
        const key = newKey();
        const cert = await getCertificate({ host, account, key, prove: domain.prove });
        if (work !== now) return; // Given up meanwhile
        const next = { host, token, duck, account, key, cert };
        hold(next);
        work = null;
        fs.mkdirSync(path.dirname(FILE), { recursive: true });
        fs.writeFileSync(`${FILE}.new`, JSON.stringify(next), { mode: 0o600, flush: true });
        fs.renameSync(`${FILE}.new`, FILE);
        console.log(`  Got a certificate for ${host}`);
    } catch (err) {
        const detail = String(err instanceof DomainError ? err.detail : (err.cause?.message ?? err.message)).replace(/\p{Cc}/gu, " ").slice(0, 300);
        if (work === now || work === null) work = { host, duck, code: err instanceof DomainError ? err.code : "certificate_failed", detail };
        console.error(`  No new certificate for ${host}: ${detail || err.code}`);
    }
}

/** Begins to get a certificate, which takes about a minute. The one before stays until then. False when it can't begin. */
export function startCertificate({ host, token, duck, target }) {
    if (!config.HTTPS || (work && !work.code)) return false;
    void obtain({ host, token, duck, target });
    return true;
}

export function forgetCertificate() {
    fs.rmSync(FILE, { force: true });
    hold(null);
    work = null;
}

/** Renews it when a third of its time is left. After a failure it tries again half a day later. */
export function keepCertificate() {
    const look = () => {
        if (!kept || (work && !work.code)) return;
        const { validFrom, validTo } = new X509Certificate(kept.cert);
        const [from, to] = [Date.parse(validFrom), Date.parse(validTo)];
        if (Date.now() > to - (to - from) / 3) void obtain(kept);
    };
    look();
    setInterval(look, HALF_DAY).unref();
}
