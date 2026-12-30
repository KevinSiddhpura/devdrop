import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { ADMIN, UPLOADER, startApp } from "./helpers.js";

const { request, put, uploads } = await startApp({ MAX_FILE_SIZE: "1KB", RATE_LIMIT_MAX: "1000", AUTH_FAIL_MAX: "1000" });
const { purgeOld } = await import("../src/services/files.js");
const { removeOldLogs } = await import("../src/services/storage.js");
const q = (value) => encodeURIComponent(value);
const api = async (method, url, { json, token = ADMIN, ...more } = {}) => {
    const res = await request(`/api/${url}`, { method, token, ...(json && { body: JSON.stringify(json), headers: { "Content-Type": "application/json" } }), ...more });
    return { status: res.status, body: await res.json().catch(() => null) };
};
const send = (name, body, conflict) => api("PUT", `content?path=${q(name)}${conflict ? `&conflict=${conflict}` : ""}`, { body });
const names = async (folder = "") => (await api("GET", `items?path=${q(folder)}`)).body.items.map((item) => item.name).sort();
const read = async (name) => (await request(`/api/content?path=${q(name)}`, { token: ADMIN })).text();

test("every action needs a token with full access", async () => {
    for (const [method, url] of [["GET", "items"], ["DELETE", "items?path=a"], ["GET", "search?q=a"], ["GET", "recent"], ["POST", "folders"], ["POST", "move"], ["GET", "content?path=a"], ["PUT", "content?path=a"], ["GET", "trash"], ["DELETE", "trash"], ["DELETE", "trash/x"], ["POST", "trash/x/restore"], ["GET", "devices"], ["POST", "devices"], ["DELETE", "devices/x"]]) {
        assert.equal((await api(method, url, { token: null })).status, 401, `${method} ${url}`);
        assert.equal((await api(method, url, { token: UPLOADER })).status, 403, `${method} ${url}`);
    }
});

test("folders can be made, filled, renamed and moved, and links follow", async () => {
    assert.equal((await api("POST", "folders", { json: { path: "photos" } })).status, 201);
    assert.equal((await api("POST", "folders", { json: { path: "photos/summer ☀" } })).status, 201);
    assert.equal((await api("POST", "folders", { json: { path: "photos" } })).body.code, "exists");
    assert.equal((await api("POST", "folders", { json: { path: "nowhere/x" } })).body.code, "no_folder");
    const { body } = await send("photos/summer ☀/a #1.txt", "sun");
    assert.deepEqual([body.name, body.path, body.type, body.bytes], ["a #1.txt", "photos/summer ☀/a #1.txt", "file", 3]);
    assert.equal(await (await request(new URL(body.url).pathname)).text(), "sun");
    assert.equal((await api("POST", "move", { json: { from: "photos/summer ☀", to: "summer" } })).body.path, "summer");
    assert.equal((await api("POST", "move", { json: { from: "summer/a #1.txt", to: "photos/b.txt" } })).status, 200);
    assert.equal(await read("photos/b.txt"), "sun");
    assert.deepEqual([await names(), await names("summer")], [["photos", "summer"], []]);
    assert.equal((await request(new URL(body.url).pathname)).status, 404);
});

test("nothing is overwritten unless that was asked for, and even then the old one is in the trash", async () => {
    await send("c.txt", "one");
    assert.equal((await send("c.txt", "two")).body.code, "exists");
    assert.equal((await send("c.txt", "two", "keep")).body.name, "c(1).txt");
    assert.equal((await send("c.txt", "three", "replace")).body.name, "c.txt");
    assert.deepEqual([await read("c.txt"), await read("c(1).txt")], ["three", "two"]);
    assert.equal((await api("POST", "move", { json: { from: "c.txt", to: "c(1).txt" } })).body.code, "exists");
    assert.equal((await send("photos", "x", "replace")).body.code, "folder_exists");
    const [old] = (await api("GET", "trash")).body.items;
    assert.equal((await api("POST", `trash/${old.id}/restore`)).body.name, "c(2).txt");
    assert.equal(await read("c(2).txt"), "one");
    const same = await Promise.all(Array.from({ length: 10 }, (_, i) => send("race.txt", `${i}`)));
    assert.equal(same.filter((one) => one.status === 201).length, 1);
});

test("a file that somebody else changed meanwhile isn't replaced", async () => {
    const { version } = (await send("notes.md", "one")).body;
    const save = (body, from) => api("PUT", `content?path=notes.md&conflict=replace&version=${q(from)}`, { body });
    const second = await save("two", version);
    assert.equal(second.status, 201);
    assert.equal((await save("other", version)).body.code, "changed");
    assert.equal(await read("notes.md"), "two");
    const res = await request("/api/content?path=notes.md", { token: ADMIN });
    assert.equal(res.headers.get("x-version"), second.body.version);
    await api("DELETE", "items?path=notes.md");
    assert.equal((await save("three", second.body.version)).body.code, "changed");
});

test("deleted things go to the trash, out of reach, and come back whole", async () => {
    await api("POST", "folders", { json: { path: "box" } });
    await api("POST", "folders", { json: { path: "box/in" } });
    const { url } = (await send("box/in/d.txt", "deep")).body;
    assert.equal((await api("DELETE", `items?path=${q("box/in")}`)).status, 200);
    assert.equal((await api("DELETE", "items?path=box")).status, 200);
    assert.equal((await request(new URL(url).pathname)).status, 404);
    const { items, days } = (await api("GET", "trash")).body;
    assert.deepEqual([days, items.slice(0, 2).map((item) => item.path)], [30, ["box", "box/in"]]);
    for (const target of [`/files/.trash/${items[1].id}/item/d.txt`, `/files/%2etrash/${items[1].id}/info.json`]) assert.equal((await request(target)).status, 404);
    // Its folder is gone, so that is made again
    assert.equal((await api("POST", `trash/${items[1].id}/restore`)).body.path, "box/in");
    assert.equal(await read("box/in/d.txt"), "deep");
    assert.equal((await api("DELETE", `trash/${items[0].id}`)).status, 200);
    assert.equal((await api("DELETE", `trash/${items[0].id}`)).status, 404);
    assert.equal((await api("DELETE", "trash/..%2f..")).status, 404);

    // The dashboard's delete button does the same
    await put("e.txt", "x");
    await request("/files/e.txt", { method: "DELETE", token: ADMIN });
    assert.equal((await request("/files/box", { method: "DELETE", token: ADMIN })).status, 404, "but not for folders");
    const [last] = (await api("GET", "trash")).body.items;
    assert.equal(last.path, "e.txt");
    const info = path.join(uploads, ".trash", last.id, "info.json");
    fs.writeFileSync(info, JSON.stringify({ ...JSON.parse(fs.readFileSync(info)), deleted: new Date(Date.now() - 31 * 86400000) }));
    await purgeOld();
    assert.equal(fs.existsSync(path.dirname(info)), false);
    await api("DELETE", "trash");
    await api("DELETE", "trash");
    assert.deepEqual((await api("GET", "trash")).body.items, []);
    assert.deepEqual(fs.readdirSync(path.join(uploads, ".partial")), []);
});

test("no path leads out of the upload directory or into its own folders", async () => {
    const outside = path.join(uploads, "../secret");
    fs.mkdirSync(outside);
    fs.writeFileSync(path.join(outside, "s.txt"), "secret");
    fs.symlinkSync(outside, path.join(uploads, "link"), "junction");
    await send("mine.txt", "x");
    assert.ok(!(await names()).includes("link"));
    for (const bad of ["..", "../secret/s.txt", "photos/../../secret/s.txt", ".trash", ".devdrop/devices.json", "a\\..\\b", "a\0b", "link/s.txt", "link", `${"x/".repeat(40)}y`]) {
        const statuses = [
            (await api("GET", `content?path=${q(bad)}`)).status, (await api("DELETE", `items?path=${q(bad)}`)).status, (await send(bad, "x")).status,
            (await api("POST", "move", { json: { from: bad, to: "stolen" } })).status, (await api("POST", "move", { json: { from: "mine.txt", to: bad === "link" ? "link/x" : bad } })).status,
            (await api("POST", "folders", { json: { path: bad === "link" ? "link/x" : bad } })).status
        ];
        assert.ok(statuses.every((status) => [400, 404, 409].includes(status) || (bad === "link" && status === 201)), `${bad}: ${statuses}`);
    }
    assert.deepEqual(fs.readdirSync(outside), ["s.txt"]);
    assert.equal(await read("mine.txt"), "x");
    for (const from of ["", "/", undefined, 5, ["a"]]) assert.ok((await api("POST", "move", { json: { from, to: "x" } })).status >= 400);
    assert.equal((await api("DELETE", "items?path=")).status, 400);
    assert.equal((await api("DELETE", "items")).status, 400);
    assert.equal((await api("POST", "move", { json: { from: "photos", to: "photos/in" } })).body.code, "into_itself");
    for (const name of [" a", "a.", "a:b", "a?", "x".repeat(200)]) assert.equal((await send(name, "x")).body.code, "bad_name", name);
});

test("the files that were changed last come first, wherever they are", async () => {
    await api("POST", "folders", { json: { path: "one" } });
    await api("POST", "folders", { json: { path: "one/two" } });
    await send("one/two/newest.txt", "x");
    await send("older.txt", "x");
    fs.utimesSync(path.join(uploads, "one/two/newest.txt"), new Date(), new Date(Date.now() + 60_000));
    fs.mkdirSync(path.join(uploads, ".hidden"), { recursive: true });
    fs.writeFileSync(path.join(uploads, ".hidden", "secret.txt"), "x");
    const { items } = (await api("GET", "recent")).body;
    assert.equal(items[0].path, "one/two/newest.txt");
    assert.ok(items.length <= 24 && items.some((item) => item.path === "older.txt"));
    assert.ok(items.every((item) => item.type === "file" && !item.path.includes("hidden")));
    assert.equal((await api("GET", "recent", { token: UPLOADER })).status, 403);
});

test("search looks in every folder", async () => {
    await send("photos/Holiday.TXT", "x");
    const found = (await api("GET", "search?q=holiday")).body;
    assert.deepEqual([found.items.map((item) => item.path), found.more], [["photos/Holiday.TXT"], false]);
    assert.equal((await api("GET", "search?q=")).status, 400);
    const storage = await (await request("/storage", { token: ADMIN })).json();
    assert.equal(storage.api, 1);
    assert.ok(storage.totalFiles >= 5);
});

test("a download is never shown as a page, and can go on where it stopped", async () => {
    await send("page.html", "<script>1</script>");
    const res = await request("/api/content?path=page.html", { token: ADMIN, headers: { Range: "bytes=8-" } });
    assert.equal(res.status, 206);
    assert.match(res.headers.get("content-disposition"), /^attachment/);
    assert.equal(res.headers.get("content-type"), "application/octet-stream");
    assert.equal(await res.text(), "1</script>");
    assert.equal((await api("GET", "content?path=photos")).status, 404);
});

test("files are read in large pieces, so that a slow disk doesn't hold up a fast line", async (t) => {
    const size = 3 * 1024 * 1024;
    fs.writeFileSync(path.join(uploads, "large.bin"), Buffer.alloc(size, 1));
    const reads = t.mock.method(fs, "read");
    for (const address of ["/api/content?path=large.bin", "/files/large.bin"]) {
        reads.mock.resetCalls();
        const res = await request(address, { token: ADMIN });
        assert.equal((await res.arrayBuffer()).byteLength, size);
        assert.ok(reads.mock.callCount() > 0 && reads.mock.callCount() <= 4, `${address}: ${reads.mock.callCount()} reads`);
    }
});

test("files over the limit are refused and replace nothing", async () => {
    await send("small.txt", "x");
    assert.deepEqual((await send("small.txt", Buffer.alloc(200_000), "replace")).body.code, "too_large");
    const chunked = await api("PUT", "content?path=small.txt&conflict=replace", { duplex: "half", body: new Blob([Buffer.alloc(200_000)]).stream() });
    assert.equal(chunked.status, 413);
    assert.equal(await read("small.txt"), "x");
});

test("each computer has its own token, which can be taken away", async () => {
    const { status, body: device } = await api("POST", "devices", { json: { name: "Laptop\n" } });
    assert.equal(status, 201);
    const as = { token: device.token };
    assert.equal((await api("GET", "items", as)).status, 200);
    assert.equal((await request("/storage", as)).status, 200);
    assert.equal((await request("/config", as)).status, 403, "it can't get at the other tokens");
    assert.equal((await api("POST", "devices", { ...as, json: { name: "Thief" } })).status, 403, "or let others in");
    const list = (await api("GET", "devices", as)).body;
    assert.deepEqual([list.current, list.items.map((one) => one.name)], [device.id, ["Laptop"]]);
    assert.ok(list.items[0].used);
    const kept = fs.readFileSync(path.join(uploads, ".devdrop/devices.json"), "utf8");
    assert.ok(!kept.includes(device.token) && !JSON.stringify(list).includes("digest"));
    assert.equal((await request("/files/.devdrop/devices.json")).status, 404);
    assert.equal((await api("DELETE", "devices/current", as)).status, 200);
    assert.equal((await api("GET", "items", as)).status, 401);
    assert.equal((await api("DELETE", "devices/current")).status, 404);
});

test("a connection link lets one computer in, once, and nothing else", async () => {
    for (const token of [null, UPLOADER]) assert.ok([401, 403].includes((await api("POST", "invites", { token })).status));
    const { status, body } = await api("POST", "invites");
    assert.equal(status, 201);
    const [, address, code] = /^(.+)\/#connect=(ddc_[\w-]+)$/.exec(body.link);
    assert.equal(address, "https://files.example.com");
    for (const [method, url] of [["GET", "items"], ["GET", "devices"], ["POST", "invites"], ["DELETE", "trash"]]) assert.equal((await api(method, url, { token: code })).status, 403, `${method} ${url}`);
    assert.equal((await put("x.txt", "x", code)).status, 403);
    assert.equal((await request("/storage", { token: code })).status, 403);
    const made = await api("POST", "devices", { token: code, json: { name: "Laptop" } });
    assert.equal(made.status, 201);
    assert.equal((await api("GET", "items", { token: made.body.token })).status, 200);
    assert.equal((await api("POST", "invites", { token: made.body.token })).status, 403, "a computer can't let others in");
    assert.equal((await api("POST", "devices", { token: code, json: { name: "Thief" } })).status, 401);
});

test("a connection link stops working after an hour", async (t) => {
    const { invite, isInvite } = await import("../src/services/devices.js");
    t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
    const code = invite().link.split("#connect=")[1];
    t.mock.timers.tick(59 * 60 * 1000);
    assert.ok(isInvite(code));
    t.mock.timers.tick(60 * 1000);
    assert.ok(!isInvite(code));
});

test("request logs older than 30 days are deleted, and nothing else in their folder", async () => {
    const logs = process.env.LOG_DIR;
    const day = (ago) => `${new Date(Date.now() - ago * 86400000).toISOString().slice(0, 10)}.log`;
    for (const name of [day(31), day(29), "2020-01-01.txt", "mine.log"]) fs.writeFileSync(path.join(logs, name), "x");
    await removeOldLogs();
    assert.equal(fs.existsSync(path.join(logs, day(31))), false);
    for (const name of [day(29), "2020-01-01.txt", "mine.log"]) assert.ok(fs.existsSync(path.join(logs, name)), name);
});

test("older versions of a file can be read and put back, and go along when it's renamed", async () => {
    const of = async (name) => (await api("GET", `versions?path=${encodeURIComponent(name)}`)).body.items;
    const save = (text) => request("/api/content?path=letter.txt&conflict=replace", { method: "PUT", body: text, token: ADMIN });
    await save("one");
    assert.deepEqual(await of("letter.txt"), []);
    await save("two two");
    await save("three");
    const [second, first] = await of("letter.txt");
    assert.deepEqual([second.bytes, first.bytes], [7, 3]);
    assert.equal(await (await request(`/api/versions/${first.id}/content`, { token: ADMIN })).text(), "one");
    assert.ok([401, 403].includes((await request(`/api/versions/${first.id}/content`)).status));
    for (const id of ["x", "..%2F..", "00000000-0000-0000-0000-000000000000"]) assert.equal((await request(`/api/versions/${id}/content`, { token: ADMIN })).status, 404);

    await api("POST", "move", { json: { from: "letter.txt", to: "post.txt" } });
    assert.deepEqual([(await of("letter.txt")).length, (await of("post.txt")).length], [0, 2]);
    assert.equal((await api("POST", `versions/${first.id}/use`)).body.path, "post.txt");
    assert.equal(fs.readFileSync(path.join(uploads, "post.txt"), "utf8"), "one");
    assert.deepEqual((await of("post.txt")).map((v) => v.bytes).sort(), [5, 7], "the one before is kept");
    await api("DELETE", "items?path=post.txt");
    assert.equal((await api("POST", `versions/${second.id}/use`)).status, 404, "there is nothing to replace");
});
