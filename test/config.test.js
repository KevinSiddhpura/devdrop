import assert from "node:assert/strict";
import { test } from "node:test";
import { sanitizeFilename } from "../src/utils/helpers.js";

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

test("cloud settings must be complete", () => {
    const google = { GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "secret" };
    assert.equal(load({ ...google, CLOUD_ENCRYPTION_KEY: "ab".repeat(32) }).GOOGLE_CLIENT_ID, "id");
    assert.throws(() => load({ GOOGLE_CLIENT_SECRET: "secret" }), /GOOGLE_CLIENT_ID is not/);
    assert.throws(() => load(google), /need a CLOUD_ENCRYPTION_KEY/);
    assert.throws(() => load({ CLOUD_ENCRYPTION_KEY: "short" }), /64 hexadecimal/);
    assert.throws(() => load({ GOOGLE_DRIVE_ACCESS: "some" }), /full or app-files/);
    assert.throws(() => load({ MICROSOFT_TENANT: "a/b" }), /MICROSOFT_TENANT/);
});

test("file names are cleaned", () => {
    assert.equal(sanitizeFilename("C:\\Users\\me\\shot.png"), "shot.png");
    assert.equal(sanitizeFilename(".env"), "env");
    assert.equal(sanitizeFilename("a<b>\u202e:c.txt"), "a_b__c.txt");
    assert.equal(sanitizeFilename("../"), null);
    const long = sanitizeFilename("ગ".repeat(300) + ".png");
    assert.ok(Buffer.byteLength(long) <= 180 && long.endsWith(".png"));
});
