// Uses a server that install.sh has set up, the way the desktop app does. Needs root, for "devdrop connect".
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { Readable } from "node:stream";
import { connect, list, parseAddress, parseLink, upload } from "../../app/src/connections/own-server.js";

const again = process.argv[2] === "again";
const port = process.argv[3]; // Of a DevDrop that does HTTPS itself
const link = parseLink(/https:\/\/\S+/.exec(execFileSync("/usr/local/bin/devdrop", ["connect"], { encoding: "utf8" }))[0]);
link.address = parseAddress(link.address);
assert.equal(link.address, `https://127.0.0.1${port ? `:${port}` : ""}`);
const { secret, about } = await connect(link, { name: "Test" });
assert.ok(about.manage);
const to = { address: link.address, secret };
await assert.rejects(connect(link, { name: "Twice" }), { title: /doesn't work any more/ });

const body = Buffer.alloc(60 * 1024 * 1024, "x"); // More than web servers let through by default
if (!again) await upload(to, { path: "big.bin", body: Readable.from([body]), size: body.length, conflict: "fail" });
const { items } = await list(to, "");
assert.deepEqual(items.map((item) => item.bytes), [body.length], "the file is there, also after an update");

// Neither program can be reached around HTTPS, and the settings are only for root
assert.equal(fs.statSync("/etc/devdrop/devdrop.env").mode & 0o777, 0o600);
if (port) await assert.rejects(fetch("http://127.0.0.1/"), "the web server of before is gone");
else {
    const plain = await fetch("http://127.0.0.1/", { redirect: "manual" });
    assert.ok([301, 308].includes(plain.status) && plain.headers.get("location").startsWith("https://"), "plain HTTP leads to HTTPS");
}

// Anybody with the server at hand can shut a computer out
const devdrop = (...args) => execFileSync("/usr/local/bin/devdrop", args, { encoding: "utf8" });
const [, number] = /^ +(\d+) {3}Test .* In the last hour$/m.exec(devdrop("connections"));
assert.match(devdrop("unlink", number), /Unlinked Test\./);
await assert.rejects(list(to, ""));
console.log("It works");
