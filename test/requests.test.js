import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { ADMIN, startApp } from "./helpers.js";

const { request, uploads } = await startApp({ MAX_FILE_SIZE: "1KB", RATE_LIMIT_MAX: "1000", AUTH_FAIL_MAX: "1000" });
const api = async (method, url, json) => {
    const res = await request(`/api/${url}`, { method, token: ADMIN, ...(json && { body: JSON.stringify(json), headers: { "Content-Type": "application/json" } }) });
    return { status: res.status, body: await res.json().catch(() => null) };
};
const at = (url) => new URL(url).pathname;
const visit = async (url) => {
    const res = await request(at(url));
    const cookie = res.headers.get("set-cookie")?.split(";")[0];
    const put = async (name, body, to) => {
        const sent = await request(`${at(url)}/put?name=${encodeURIComponent(name)}${to ? `&to=${to}` : ""}`, { method: "PUT", body, headers: { cookie } });
        return [sent.status, (await sent.json()).code];
    };
    return { status: res.status, page: await res.text(), put };
};
const has = (name) => fs.existsSync(path.join(uploads, name));
await api("POST", "folders", { path: "Acme" });
await api("POST", "folders", { path: "Acme/Photos" });
await request("/api/content?path=Acme%2FPhotos%2Fsecret.jpg", { method: "PUT", body: "ours", token: ADMIN });

test("a link can take only some kinds of files, up to a size", async () => {
    const { body: one } = await api("POST", "requests", { path: "Acme", types: ["photos", ".psd"], most: 5 });
    assert.deepEqual([one.types, one.most, one.folders], [["photos", ".psd"], 5, []]);
    const { page, put } = await visit(one.url);
    assert.match(page, /Photos and \.psd files/i);
    assert.deepEqual(await put("a.JPG", "12345"), [201, undefined]);
    assert.deepEqual(await put("b.psd", "1"), [201, undefined]);
    for (const name of ["c.pdf", "jpg", ".jpg", "c.jpg.exe"]) assert.deepEqual(await put(name, "1"), [415, "bad_type"], name);
    assert.deepEqual(await put("large.jpg", "123456"), [413, "too_large"]);
    const unsaid = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode("123456")); c.close(); } });
    const res = await request(`${at(one.url)}/put?name=large.jpg`, { method: "PUT", body: unsaid, duplex: "half", headers: { cookie: (await request(at(one.url))).headers.get("set-cookie").split(";")[0] } });
    assert.equal(res.status, 413, "also when it doesn't say how large it is");
    assert.ok(!has("Acme/large.jpg"));
    const { body: now } = await api("PUT", `shares/${one.id}`, { types: null, most: null });
    assert.deepEqual([now.types, now.most], [null, null]);
    assert.deepEqual(await put("c.pdf", "123456"), [201, undefined]);
    assert.deepEqual(await put("huge.pdf", "x".repeat(1025)), [413, "too_large"], "the server's own limit stays");
});

test("rules and folders that make no sense are refused, and nothing is made", async () => {
    for (const wish of [{ types: [] }, { types: ["everything"] }, { types: ["constructor"] }, { types: [".a/b"] }, { types: "photos" }, { most: 0 }, { most: "5" }, { folders: {} }, { folders: Array(41).fill({ name: "x" }) }, { folders: [{ name: "New", note: "x".repeat(301) }] }, { folders: [{ name: "New", needed: "yes" }] }]) {
        assert.equal((await api("POST", "requests", { path: "Acme", ...wish })).body.code, "bad_rules", JSON.stringify(wish).slice(0, 60));
    }
    for (const name of ["", "../out", "a/b", "..", undefined, 5]) assert.equal((await api("POST", "requests", { path: "Acme", folders: [{ name: "New" }, { name }] })).body.code, "bad_name", String(name));
    assert.ok((await api("POST", "requests", { path: "", folders: [{ name: ".devdrop" }] })).status >= 400);
    assert.equal((await api("POST", "requests", { path: "Acme", folders: [{ name: "New" }, { name: "New" }] })).body.code, "same_folder");
    assert.equal((await api("POST", "requests", { path: "Acme", folders: [{ name: "New" }, { name: "c.pdf" }] })).body.code, "exists");
    assert.ok(!has("Acme/New"));
});

test("a link can ask for several folders, each with its own rules", async () => {
    const { status, body: one } = await api("POST", "requests", { path: "Acme", folders: [{ name: "Photos", types: ["photos"], note: "Of <the> flat", needed: true }, { name: "Passport", types: ["pdf"], most: 5 }] });
    assert.equal(status, 201);
    assert.ok(has("Acme/Passport"), "a new folder is made");
    const [photos, passport] = one.folders;
    assert.deepEqual([photos.path, photos.needed, photos.received, passport.most], ["Acme/Photos", true, 0, 5]);
    const { page, put } = await visit(one.url);
    assert.match(page, /Of &#60;the&#62; flat/);
    assert.ok(!/Acme|secret/.test(page), "neither where it is, nor what is there");
    assert.deepEqual(await put("a.jpg", "1", photos.id), [201, undefined]);
    assert.deepEqual(await put("a.pdf", "1", photos.id), [415, "bad_type"]);
    assert.deepEqual(await put("a.pdf", "123456", passport.id), [413, "too_large"]);
    for (const to of [undefined, "nothing", "__proto__"]) assert.deepEqual(await put("a.pdf", "1", to), [409, "changed"], "never next to the folders");
    assert.ok(has("Acme/Photos/a.jpg") && !has("Acme/a.pdf"));

    // Changing: one that stays keeps its place and its count, and one that's left out keeps its files
    await api("POST", "move", { from: "Acme/Photos", to: "Acme/Pictures" });
    const { body: now } = await api("PUT", `shares/${one.id}`, { folders: [{ id: photos.id, name: "../elsewhere", types: null }, { name: "Invoices" }] });
    assert.deepEqual(now.folders.map((f) => [f.path, f.received, f.types]), [["Acme/Pictures", 1, null], ["Acme/Invoices", 0, null]]);
    assert.ok(has("Acme/Passport"));
    assert.deepEqual(await put("b.pdf", "1", passport.id), [409, "changed"]);
    assert.deepEqual(await put("b.pdf", "1", photos.id), [201, undefined]);
    assert.equal((await api("PUT", `shares/${one.id}`, { name: "Only the title" })).body.folders.length, 2);

    // One folder can go without the others, and comes back with its place
    await api("DELETE", "items?path=Acme%2FPictures");
    assert.deepEqual(await put("c.pdf", "1", photos.id), [409, "changed"]);
    const left = await visit(one.url);
    assert.ok(left.status === 200 && !left.page.includes(photos.id));
    const [{ id }] = (await api("GET", "trash")).body.items;
    await api("POST", `trash/${id}/restore`);
    assert.deepEqual(await put("c.pdf", "1", photos.id), [201, undefined]);
    for (const gone of ["Pictures", "Invoices"]) await api("DELETE", `items?path=Acme%2F${gone}`);
    assert.equal((await visit(one.url)).status, 404, "nothing is left to ask for");
    assert.deepEqual((await api("PUT", `shares/${one.id}`, { folders: [] })).body.folders, []);
    assert.deepEqual(await put("d.txt", "1"), [201, undefined], "back to one folder");
});

test("only links that ask for files can have folders", async () => {
    const { body: one } = await api("POST", "shares", { paths: ["Acme"] });
    assert.equal((await api("PUT", `shares/${one.id}`, { folders: [{ name: "New" }] })).body.code, "no_folder");
    assert.equal((await api("PUT", `shares/${one.id}`, { types: ["pdf"] })).body.types, undefined);
    assert.equal((await api("PUT", "shares/nothing", { types: ["pdf"] })).status, 404);
});

test("a folder arrives as it was, and never in one that was there already", async () => {
    await api("POST", "folders", { path: "Sent" });
    await api("POST", "folders", { path: "Sent/Flat 1.5" });
    const { body: one } = await api("POST", "requests", { path: "Sent", types: ["photos"] });
    const cookie = (await request(at(one.url))).headers.get("set-cookie").split(";")[0];
    const batch = "a".repeat(32);
    const put = async (name, within, by = batch) => (await request(`${at(one.url)}/put?${new URLSearchParams({ name, in: within, batch: by })}`, { method: "PUT", body: "1", headers: { cookie } })).status;
    assert.deepEqual(await Promise.all([put("a.jpg", "Flat 1.5"), put("b.jpg", "Flat 1.5/Bath: old/2026"), put("a.jpg", "Flat 1.5/Bath: old")]), [201, 201, 201]);
    const files = fs.readdirSync(path.join(uploads, "Sent"), { recursive: true }).map((name) => name.split(path.sep).join("/")).sort();
    assert.deepEqual(files, ["Flat 1.5", "Flat 1.5(1)", "Flat 1.5(1)/Bath_ old", "Flat 1.5(1)/Bath_ old/2026", "Flat 1.5(1)/Bath_ old/2026/b.jpg", "Flat 1.5(1)/Bath_ old/a.jpg", "Flat 1.5(1)/a.jpg"]);
    assert.equal(await put("a.jpg", "Flat 1.5", "b".repeat(32)), 201);
    assert.ok(has("Sent/Flat 1.5(2)/a.jpg"), "somebody else's folder is another one");
    assert.equal(await put("c.pdf", "Flat 1.5"), 415, "the rules count in folders too");
    for (const within of ["..", "a/../../b", "/a", "a//b", ".trash", "a\\b", "", Array(40).fill("a").join("/"), "x".repeat(150).concat("/").repeat(8).slice(0, -1)]) assert.equal(await put("a.jpg", within), 400, within.slice(0, 20));
    assert.equal(await put("a.jpg", "New", "short"), 400);
    assert.ok(!has("Sent/New") && !has("Sent/a"));
});
