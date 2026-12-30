// A domain for the links of a server that does HTTPS itself. It gets its certificate from Pebble, the test server that Let's Encrypt
// makes for this, and the desktop app's own code sets it up. Only Cloudflare and DuckDNS are played here. Started by domain.sh.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createPrivateKey, createPublicKey, X509Certificate } from "node:crypto";
import dns from "node:dns";
import { once } from "node:events";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { after, test } from "node:test";
import tls from "node:tls";
import { address, changeLink, connect, inspect, parseAddress, parseLink, upload, useDomain, usualAddress } from "../../app/src/connections/own-server.js";
import { der, ECDSA_SHA256, publicPart, sequence, signed } from "../../src/utils/der.js";

const PORT = 8443;
const TOKEN = "cloudflare-token-for-tests-0123456789";
const DUCK = "a7c4d0ad-114e-40ef-ba1d-d217904a50f2";
const ducks = [];
const root = path.join(import.meta.dirname, "../..");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "devdrop-domain-"));

// ---------- Cloudflare, with example.com and a name server that Pebble asks ----------
const records = new Map();
const names = (what, body) => fetch(`http://localhost:8055/${what}`, { method: "POST", body: JSON.stringify(body) });
const cloudflare = http.createServer(async (req, res) => {
    const say = (status, result) => res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify({ success: status < 300, result, errors: [] }));
    if (req.url.startsWith("/duckdns/")) {
        const { domains, token, txt, clear } = Object.fromEntries(new URL(req.url, "http://x").searchParams);
        const good = domains === "my-files" && token === DUCK && txt !== undefined;
        if (good) await (clear ? names("clear-txt", { host: "my-files.duckdns.org." }) : names("set-txt", { host: "my-files.duckdns.org.", value: txt }));
        ducks.push(txt);
        return res.end(good ? "OK" : "KO");
    }
    if (req.headers.authorization !== `Bearer ${TOKEN}`) return say(403);
    const url = new URL(req.url, "http://x");
    if (url.pathname === "/zones") return say(200, url.searchParams.get("name") === "example.com" ? [{ id: "z", status: "active", name_servers: ["127.0.0.1"] }] : []);
    const id = url.pathname.split("/")[4];
    const body = await new Response(req).json().catch(() => null);
    if (req.method === "GET") return say(200, [...records.values()].filter((one) => one.name === url.searchParams.get("name")));
    if (req.method === "POST") {
        const one = { id: `r${Math.random()}`, ...body };
        records.set(one.id, one);
        if (one.type === "TXT") await names("set-txt", { host: `${one.name}.`, value: one.content.replaceAll('"', "") });
        return say(200, one);
    }
    if (req.method === "PATCH") return say(200, Object.assign(records.get(id), body));
    if (records.get(id).type === "TXT") await names("clear-txt", { host: `${records.get(id).name}.` });
    records.delete(id);
    say(200, { id });
}).listen(0, "127.0.0.1");
await once(cloudflare, "listening");

// ---------- the server ----------
const settings = {
    ...process.env,
    AUTH_TOKEN: "a".repeat(64), HTTPS: "true", DOMAIN: `https://127.0.0.1:${PORT}`, PORT, UPLOAD_DIR: path.join(dir, "uploads"), LOG_DIR: path.join(dir, "logs"),
    TEST_CLOUDFLARE: `http://127.0.0.1:${cloudflare.address().port}`
};
let child;
let shown = "";
async function start() {
    child = spawn(process.execPath, ["--import", path.join(import.meta.dirname, "domain-hosts.js"), path.join(root, "server.js")], { cwd: dir, env: settings });
    for (const out of [child.stdout, child.stderr]) out.setEncoding("utf8").on("data", (text) => (shown += text));
    for (shown = ""; !shown.includes("DevDrop is running"); ) await new Promise((resolve) => setTimeout(resolve, 50));
}
async function stop() {
    if (child.exitCode !== null || child.signalCode) return;
    child.kill();
    await once(child, "exit");
}
after(async () => {
    await stop();
    cloudflare.close();
    fs.rmSync(dir, { recursive: true, force: true });
});
const lookup = (_, options, done) => (options.all ? done(null, [{ address: "127.0.0.1", family: 4 }]) : done(null, "127.0.0.1", 4));
const visit = (servername) => new Promise((resolve, reject) => {
    const line = tls.connect({ host: "127.0.0.1", port: PORT, servername }, () => { resolve(line.getPeerCertificate()); line.destroy(); }).on("error", reject);
});

const NONE = { ways: ["cloudflare", "duckdns"], way: null, host: null, until: null, busy: false, problem: null };

/** What a browser gets, which knows nothing but the link. */
const open = (url, { method = "GET", headers, body } = {}) => new Promise((resolve, reject) => {
    https.request(url, { method, headers, lookup, agent: false }, async (res) => {
        resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(await res.toArray()) });
    }).on("error", reject).end(body);
});

/** A certificate that began 60 days ago and ends in an hour. */
function endingToday(pem) {
    const date = (time) => der(0x17, Buffer.from(new Date(time).toISOString().replace(/[-:T]|\.\d+/g, "").slice(2)));
    const dates = sequence(date(Date.now() - 60 * 86_400_000), date(Date.now() + 3_600_000));
    const name = sequence();
    return new X509Certificate(signed(sequence(der(0x02, Buffer.from([1])), ECDSA_SHA256, name, dates, name, publicPart(createPublicKey(pem))), createPrivateKey(pem))).toString();
}

test("a server with its own certificate gets one that browsers know for a domain", { timeout: 240_000 }, async () => {
    const authority = await (await fetch("https://localhost:15000/roots/0")).text();
    tls.setDefaultCACertificates([...tls.getCACertificates("default"), authority]);

    await start();
    const link = parseLink(execFileSync(process.execPath, [path.join(root, "scripts/connect.js")], { cwd: dir, env: settings, encoding: "utf8" }).match(/https:\S+/)[0]);
    const at = parseAddress(link.address);
    const { secret } = await connect({ address: at, secret: link.secret }, { name: "Test" });
    const to = { address: at, secret };
    const use = (domain, token = TOKEN) => useDomain(to, domain, { lookup, token, pause: 200, patience: 5000 });
    assert.deepEqual((await address(to)).certificate, NONE);

    await assert.rejects(use("files.example.com", "short"), { title: /doesn't accept this token/ });
    await assert.rejects(use("files.example.com", "x".repeat(40)), { title: /doesn't accept this token/ });
    await assert.rejects(use("files.example.org"), { title: /doesn't know files\.example\.org/ });
    records.set("other", { id: "other", type: "A", name: "files.example.com", content: "192.0.2.1" });
    await assert.rejects(use("files.example.com"), { title: /used for something else/, message: /192\.0\.2\.1|used for something else/ });
    records.clear();

    const now = await use("files.example.com");
    assert.deepEqual([now.url, now.trusted, now.certificate.host], [`https://files.example.com:${PORT}`, true, "files.example.com"]);
    assert.deepEqual([...records.values()].map(({ type, name, content, proxied }) => ({ type, name, content, proxied })), [{ type: "A", name: "files.example.com", content: "127.0.0.1", proxied: false }], "the proof is gone, and the record stays");
    assert.equal((await visit("files.example.com")).subjectaltname, "DNS:files.example.com");
    await assert.rejects(visit("other.example.com"), "by other names, it's DevDrop's own");
    assert.equal((await inspect(to)).files, 0, "computers that know DevDrop's own certificate stay connected");
    assert.equal(fs.statSync(path.join(dir, "uploads/.devdrop/domain.json")).mode & 0o777, 0o600);

    // A computer that was connected by the very name that has another certificate now
    const { lookup: usual } = dns;
    dns.lookup = (name, options, done) => (name === "files.example.com" ? lookup(name, options, done) : usual(name, options, done));
    assert.equal((await inspect({ address: now.url, secret })).files, 0);
    dns.lookup = usual;

    await stop(); await start();
    assert.ok(await visit("files.example.com"), "it's there after a restart");

    // Near its end, it is renewed when the server starts
    const file = path.join(dir, "uploads/.devdrop/domain.json");
    const kept = JSON.parse(fs.readFileSync(file, "utf8"));
    await stop();
    const cert = endingToday(kept.key);
    fs.writeFileSync(file, JSON.stringify({ ...kept, cert }));
    await start();
    for (let tries = 0; !shown.includes("Got a certificate") && tries < 300; tries++) await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal((await visit("files.example.com")).subjectaltname, "DNS:files.example.com");

    // A document behind a password, by the domain
    const word = fs.readFileSync(path.join(root, "app/test/screens/files/letter.doc"));
    await upload(to, { path: "Offer.doc", body: Readable.from([word]), size: word.length, conflict: "fail" });
    const { url } = await changeLink(to, "Offer.doc", { password: "sesame" });
    assert.ok(url.startsWith(`https://files.example.com:${PORT}/s/`), url);
    const before = await open(url);
    assert.equal(before.status, 401);
    assert.doesNotMatch(before.body.toString(), /Offer/);
    assert.equal((await open(`${url}/get/0`)).status, 401);
    const form = { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: new URL(url).origin }, body: "password=sesame" };
    const cookie = (await open(url, form)).headers["set-cookie"][0];
    assert.match(cookie, /; Secure/);
    const pass = { headers: { Cookie: cookie.split(";")[0] } };
    assert.match((await open(url, pass)).body.toString(), /Offer\.doc[^]*Download/);
    const got = await open(`${url}/get/0`, pass);
    assert.match(got.headers["content-disposition"], /^attachment/);
    assert.ok(got.body.equals(word));

    // And the usual address again
    assert.deepEqual((await usualAddress(to)).certificate, NONE);
    await assert.rejects(visit("files.example.com"));
    assert.ok(!fs.existsSync(file));

    // A domain that stays at another provider. Its owner makes two records, and one of them leads to a name at DuckDNS.
    const elsewhere = (duck, token = DUCK) => useDomain(to, "files.example.net", { lookup, token, duck, pause: 200, patience: 5000 });
    await assert.rejects(elsewhere("my files"), { title: /isn't a name at DuckDNS/ });
    await assert.rejects(elsewhere("my-files"), { title: /second record isn't there/ });
    await names("set-cname", { host: "_acme-challenge.files.example.net", target: "other.duckdns.org" });
    await assert.rejects(elsewhere("my-files"), (err) => /second record isn't there/.test(err.title) && /other\.duckdns\.org/.test(err.detail));
    assert.deepEqual(ducks, [], "nothing is sent there before the record is right");
    await names("set-cname", { host: "_acme-challenge.files.example.net", target: "my-files.duckdns.org" });
    await assert.rejects(elsewhere("my-files", "b".repeat(36)), { title: /DuckDNS doesn't accept/ });
    const other = await elsewhere("https://My-Files.duckdns.org/");
    assert.deepEqual([other.url, other.trusted, other.certificate.host, other.certificate.way], [`https://files.example.net:${PORT}`, true, "files.example.net", "duckdns"]);
    assert.equal(ducks.at(-1), "", "the proof is gone");

    // It is renewed the same way
    const held = JSON.parse(fs.readFileSync(file, "utf8"));
    await stop();
    fs.writeFileSync(file, JSON.stringify({ ...held, cert: endingToday(held.key) }));
    await start();
    for (let tries = 0; !shown.includes("Got a certificate") && tries < 300; tries++) await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal((await visit("files.example.net")).subjectaltname, "DNS:files.example.net");
});
