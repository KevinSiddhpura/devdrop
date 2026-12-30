import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanName, sanitizeFilename } from "../src/utils/helpers.js";

process.env.AUTH_TOKEN = "a".repeat(64);
const { loadConfig } = await import("../src/config/index.js");
const load = (settings) => loadConfig({ AUTH_TOKEN: "a".repeat(64), ...settings });

test("missing and example tokens are refused", () => {
    assert.throws(() => load({ AUTH_TOKEN: "" }), /npm run setup/);
    assert.throws(() => load({ AUTH_TOKEN: "your_token_here" }), /example value/);
    assert.throws(() => load({ UPLOAD_TOKEN: "a".repeat(64) }), /different/);
    assert.equal(load({ AUTH_TOKEN: "short" }).WARNINGS.length, 1);
});

test("sizes, durations and addresses are read or explained", () => {
    assert.equal(load({ MAX_FILE_SIZE: "50MB" }).MAX_FILE_SIZE, 52428800);
    assert.equal(load({ MAX_FILE_SIZE: "52428800" }).MAX_FILE_SIZE, 52428800);
    assert.equal(load({ DOMAIN: "files.example.com/" }).DOMAIN, "https://files.example.com");
    assert.equal(load({ PORT: "4000" }).DOMAIN, "http://localhost:4000");
    assert.equal(load({ PORT: "4000", SERVER_PORT: "2031" }).PORT, 2031);
    for (const bad of [{ MAX_FILE_SIZE: "big" }, { RATE_LIMIT_WINDOW: "soon" }, { PORT: "99999" }, { TRUST_PROXY: "yes" }]) {
        assert.throws(() => load(bad), new RegExp(Object.keys(bad)[0]));
    }
});

test("DevDrop does HTTPS itself only when nothing in front does", () => {
    const own = (settings) => { const { HTTPS, TRUST_PROXY } = load({ PORT: "2031", ...settings }); return [HTTPS, TRUST_PROXY]; };
    assert.deepEqual(own({ DOMAIN: "https://files.example.com" }), [false, 0]);
    assert.deepEqual(own({ HTTPS: "true", DOMAIN: "https://203.0.113.5:2031" }), [true, 0]);
    assert.deepEqual(own({ HTTPS: "auto", DOMAIN: "https://203.0.113.5:2031" }), [true, 0]);
    assert.deepEqual(own({ HTTPS: "auto", DOMAIN: "https://files.example.com" }), [false, 1]);
    assert.deepEqual(own({ HTTPS: "auto", DOMAIN: "http://localhost:2031" }), [false, 0]);
    assert.deepEqual(own({ HTTPS: "auto", PORT: "443", DOMAIN: "https://files.example.com" }), [true, 0]);
    assert.throws(() => load({ HTTPS: "true", DOMAIN: "http://files.example.com" }), /https:/);
    assert.throws(() => load({ HTTPS: "maybe" }), /HTTPS/);
});

test("file names are cleaned", () => {
    assert.equal(sanitizeFilename("C:\\Users\\me\\shot.png"), "shot.png");
    assert.equal(sanitizeFilename(".env"), "env");
    assert.deepEqual([".env", " .env", "\u0001.git", "a.", "..", ".trash", ".DevDrop", ".par\u200btial", "x/y"].map(cleanName), [".env", ".env", ".git", "a", null, null, null, null, null]);
    assert.equal(sanitizeFilename("a<b>\u202e:c.txt"), "a_b__c.txt");
    assert.equal(sanitizeFilename("../"), null);
    const long = sanitizeFilename("ગ".repeat(300) + ".png");
    assert.ok(Buffer.byteLength(long) <= 180 && long.endsWith(".png"));
});
