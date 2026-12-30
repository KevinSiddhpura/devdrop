import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { X509Certificate } from "node:crypto";
import fs from "node:fs";
import https from "node:https";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { isPublic } from "../src/address.js";

process.env.AUTH_TOKEN ??= "a".repeat(64);
const { ownCertificate } = await import("../src/services/certificate.js");

const root = path.join(import.meta.dirname, "..");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "devdrop-panel-"));
const running = new Set();
after(async () => {
    for (const child of running) child.kill("SIGKILL");
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

/** Below the ports that systems hand out by themselves, or one of the tests next to this could be given it before DevDrop starts. */
const freePort = async () => {
    for (;;) {
        const port = 10_000 + Math.floor(Math.random() * 20_000);
        const server = net.createServer();
        const free = await new Promise((resolve) => server.once("error", () => resolve(false)).listen(port, "0.0.0.0", () => resolve(true)));
        if (!free) continue;
        await new Promise((resolve) => server.close(resolve));
        return port;
    }
};

/** Starts DevDrop the way a panel does: with its variables, a console, and nobody to run the setup. */
async function start(settings) {
    const port = await freePort();
    const env = { PATH: process.env.PATH, P_SERVER_UUID: "test", SERVER_IP: "172.18.0.1", SERVER_PORT: String(port), ...settings(port) };
    const child = spawn(process.execPath, [path.join(root, "server.js")], { cwd: dir, env });
    running.add(child);
    const ended = new Promise((resolve) => child.once("exit", (code) => { running.delete(child); resolve(code); }));
    let shown = "";
    for (const out of [child.stdout, child.stderr]) out.setEncoding("utf8").on("data", (text) => (shown += text));
    const waitFor = async (pattern, from = 0) => {
        for (let tries = 0; tries < 200; tries++) {
            const found = pattern.exec(shown.slice(from));
            if (found) return found;
            await new Promise((resolve) => setTimeout(resolve, 50));
        }
        throw new Error(`${pattern} was never shown, only: ${shown}`);
    };
    const type = (text) => { const from = shown.length; child.stdin.write(`${text}\n`); return (pattern) => waitFor(pattern, from); };
    return { port, env, waitFor, type, ended };
}
const LINK = /https:\/\/\S+#connect=ddc_[\w-]+&cert=([\w-]{43})\s/;

test("on a panel, the first start sets DevDrop up and shows a connection link", { timeout: 60_000 }, async () => {
    const own = (port) => ({ DOMAIN: `https://127.0.0.1:${port}` });
    const first = await start(own);
    await first.waitFor(/DevDrop is running/);
    const [link, fingerprint] = await first.waitFor(LINK);
    assert.ok(link.startsWith(`https://127.0.0.1:${first.port}/#connect=`));

    const pem = fs.readFileSync(path.join(dir, "uploads/.devdrop/certificate.pem"), "utf8");
    const certificate = new X509Certificate(pem);
    assert.ok(certificate.verify(certificate.publicKey));
    const status = await new Promise((resolve, reject) => {
        https.get({ host: "127.0.0.1", port: first.port, ca: pem, checkServerIdentity: () => undefined }, (res) => resolve(res.resume().statusCode)).on("error", reject);
    });
    assert.equal(status, 200);

    // The script for a terminal finds the same server
    const connect = spawn(process.execPath, [path.join(root, "scripts/connect.js")], { cwd: dir, env: first.env });
    let printed = "";
    for await (const text of connect.stdout) printed += text;
    assert.equal(LINK.exec(printed)[1], fingerprint);

    const [another] = await first.type("connect")(LINK);
    assert.notEqual(another, link);
    first.type("stop");
    assert.equal(await first.ended, 0);

    const settings = fs.readFileSync(path.join(dir, ".env"), "utf8");
    if (process.platform !== "win32") assert.equal(fs.statSync(path.join(dir, ".env")).mode & 0o777, 0o600);
    const second = await start(own);
    assert.equal((await second.waitFor(LINK))[1], fingerprint, "the app would refuse another certificate");
    assert.equal(fs.readFileSync(path.join(dir, ".env"), "utf8"), settings);
    second.type("stop");
    await second.ended;
});

/** Every length in the certificate has to be written in as few bytes as possible, or the desktop app refuses it. */
function checkLengths(bytes) {
    for (let at = 0; at < bytes.length; ) {
        const tag = bytes[at];
        let length = bytes[at + 1];
        let start = at + 2;
        if (length & 0x80) {
            const count = length & 0x7f;
            length = bytes.readUIntBE(start, count);
            start += count;
            assert.equal(count, length < 128 ? 0 : length < 256 ? 1 : 2, `the length at ${at}`);
        }
        if (tag & 0x20) checkLengths(bytes.subarray(start, start + length));
        at = start + length;
    }
}
test("the certificate is written strictly, and one that the app can't read is replaced", () => {
    const home = path.join(dir, "damaged");
    const good = ownCertificate(home);
    const { raw } = new X509Certificate(good.cert);
    checkLengths(raw);
    assert.equal(ownCertificate(home).fingerprint, good.fingerprint);

    // How it was written at first: the second length takes a byte more than it needs
    assert.deepEqual([...raw.subarray(4, 6)], [0x30, 0x81]);
    const damaged = Buffer.concat([raw.subarray(0, 4), Buffer.from([0x30, 0x82, 0x00]), raw.subarray(6)]);
    damaged.writeUInt16BE(raw.readUInt16BE(2) + 1, 2);
    const key = good.key.slice(0, good.key.indexOf("-----BEGIN CERTIFICATE"));
    fs.writeFileSync(path.join(home, ".devdrop/certificate.pem"), key + new X509Certificate(damaged));
    const next = ownCertificate(home);
    assert.notEqual(next.fingerprint, good.fingerprint);
    checkLengths(new X509Certificate(next.cert).raw);
    assert.equal(ownCertificate(home).fingerprint, next.fingerprint);
});

test("the console says in words what happened, and leaves the rest to the log file", { timeout: 60_000 }, async () => {
    const server = await start(() => ({ DOMAIN: "https://files.example.com", AUTH_TOKEN: "b".repeat(64), RANDOM_NAMES: "false" }));
    await server.waitFor(/DevDrop is running/);
    const call = (method, target, { token = "b".repeat(64), ...options } = {}) =>
        fetch(`http://127.0.0.1:${server.port}${target}`, { method, ...options, headers: { Authorization: `Bearer ${token}`, ...options.headers } });

    await call("GET", "/api/items?path=");
    await call("GET", "/api/items?path=", { token: "wrong" });
    await call("PUT", `/api/content?path=${encodeURIComponent("a\u001b[31mb.txt")}&conflict=fail`, { body: "hello" });
    await call("POST", "/upload", { body: "hello", headers: { "x-filename": Buffer.from("résumé.txt").toString("latin1") } });
    await call("POST", "/api/folders", { body: '{"path":"Holiday"}', headers: { "Content-Type": "application/json" } });
    await call("DELETE", "/api/items?path=Holiday");

    await server.waitFor(/✓ Moved Holiday to the trash/);
    const shown = await server.waitFor(/! Refused a wrong[^]*trash/);
    assert.match(shown[0], /^! Refused a wrong or expired sign-in from 127\.0\.0\.1\n/);
    assert.match(shown[0], /✓ Saved résumé\.txt \(5 Bytes\)\n/);
    assert.match(shown[0], /✓ Made the folder Holiday\n/);
    assert.ok(!shown[0].includes("\u001b[31mb"));
    assert.ok(!shown[0].includes("GET"));
    server.type("stop");
    await server.ended;
});

test("connected computers can be seen and unlinked from the console and a terminal", { timeout: 60_000 }, async () => {
    const token = "c".repeat(64);
    const server = await start(() => ({ DOMAIN: "https://files.example.com", AUTH_TOKEN: token }));
    await server.waitFor(/DevDrop is running/);
    const call = (method, target, as, body) => fetch(`http://127.0.0.1:${server.port}${target}`, { method, body, headers: { Authorization: `Bearer ${as}`, "Content-Type": "application/json" } });
    const add = async (name) => (await (await call("POST", "/api/devices", token, JSON.stringify({ name }))).json()).token;
    const look = async (as) => (await call("GET", "/api/items?path=", as)).status;
    const script = async (...args) => {
        const child = spawn(process.execPath, [path.join(root, "scripts/connections.js"), ...args], { cwd: dir, env: server.env });
        let printed = "";
        for (const out of [child.stdout, child.stderr]) out.setEncoding("utf8").on("data", (text) => (printed += text));
        return [await new Promise((resolve) => child.once("close", resolve)), printed];
    };

    await server.type("connections")(/No computer is connected/);
    await server.type("unlink 1")(/There is nothing to unlink/);
    const [pc, laptop, old] = [await add("Kevin's PC"), await add("Laptop"), await add("laptop")];
    assert.equal(await look(pc), 200);
    await server.type("connections")(/3 connected computers\n\n +Name +Connected +Last used\n +1 {3}Kevin's PC {3}\d+ \w+ \d{4} +In the last hour\n +2 {3}Laptop .* Not yet\n +3 {3}laptop .* Not yet\n/);
    await server.type("unlink")(/Add the number/);
    await server.type("unlink laptop")(/More than one computer has that name/);
    await server.type("unlink 4")(/No connected computer has the number or name "4"/);
    assert.deepEqual([await look(pc), await look(laptop), await look(old)], [200, 200, 200]);

    await server.type("Unlink 2")(/Unlinked Laptop\.[^]*2 connected computers/);
    assert.deepEqual([await look(pc), await look(laptop), await look(old)], [200, 401, 200]);
    await server.type("unlink kevin's pc")(/Unlinked Kevin's PC\.[^]*1 connected computer\n/);
    assert.equal(await look(pc), 401);

    assert.deepEqual((await script("unlink", "7"))[0], 1);
    assert.match((await script())[1], /1 connected computer\n[^]*1 {3}laptop/);
    const [code, printed] = await script("unlink", "1");
    assert.equal(code, 0, printed);
    assert.match(printed, /Unlinked laptop\.[^]*No computer is connected/);
    assert.equal(await look(old), 401);
    server.type("stop");
    await server.ended;
});

test("on a panel behind a web server, DevDrop leaves HTTPS to that", { timeout: 60_000 }, async () => {
    const server = await start(() => ({ DOMAIN: "https://files.example.com" }));
    await server.waitFor(/https:\/\/files\.example\.com\/#connect=ddc_[\w-]+\s/);
    assert.equal((await fetch(`http://127.0.0.1:${server.port}/`)).status, 200);
    server.type("stop");
    await server.ended;
});

test("addresses that only work inside a network aren't taken for public ones", () => {
    for (const address of ["0.0.0.0", "127.0.0.1", "10.1.2.3", "172.18.0.1", "192.168.1.5", "100.64.0.1", "169.254.1.1", "::1", "", undefined]) assert.ok(!isPublic(address), address);
    for (const address of ["8.8.8.8", "172.15.0.1", "172.32.0.1", "100.128.0.1", "192.169.0.1"]) assert.ok(isPublic(address), address);
});
