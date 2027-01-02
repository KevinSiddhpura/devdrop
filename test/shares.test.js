import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { ADMIN, UPLOADER, startApp } from "./helpers.js";

const { request, uploads } = await startApp({ RATE_LIMIT_MAX: "60", AUTH_FAIL_MAX: "4" });
const { PARTIAL_DIR } = await import("../src/services/storage.js");
const api = async (method, url, json, token = ADMIN) => {
    const res = await request(`/api/${url}`, { method, token, ...(json && { body: JSON.stringify(json), headers: { "Content-Type": "application/json" } }) });
    return { status: res.status, body: await res.json().catch(() => null) };
};
const send = async (name, body, conflict = "fail") => (await request(`/api/content?path=${encodeURIComponent(name)}&conflict=${conflict}`, { method: "PUT", body, token: ADMIN })).json();
const folder = (name) => api("POST", "folders", { path: name });
const share = async (paths, wish) => (await api("POST", "shares", { paths, ...wish })).body;
const at = (url) => new URL(url).pathname;
const get = (url, cookie, headers) => request(url, { headers: { ...(cookie && { cookie }), ...headers }, redirect: "manual" });
const unlock = async (url, password) => {
    const res = await request(at(url), { method: "POST", body: new URLSearchParams({ password }), redirect: "manual" });
    return { status: res.status, cookie: res.headers.get("set-cookie")?.split(";")[0] };
};

await folder("clients");
await folder("clients/Acme");
await folder("clients/Acme/Photos & more");
await send("clients/Acme/offer.pdf", "the offer");
fs.writeFileSync(path.join(uploads, "clients/Acme/<b>.txt"), "x");
await send("clients/Acme/page.html", "<script>alert(1)</script>");
await send("clients/Acme/Photos & more/été.png", "picture");
await send("clients/Acme/private.txt", "for nobody");
await send("clients/secret.txt", "of another client");
await send("notes.txt", "notes");
await api("PUT", "link", { path: "clients/Acme/private.txt", off: true });

test("only the owner can share, and only what is there", async () => {
    for (const token of [null, UPLOADER]) for (const [method, url] of [["GET", "shares"], ["POST", "shares"], ["PUT", "shares/x"], ["DELETE", "shares/x"]]) assert.ok([401, 403].includes((await api(method, url, method === "GET" ? undefined : {}, token)).status));
    for (const paths of [undefined, "notes.txt", [], [""], ["nothing"], ["../x"], [".devdrop"], ["clients/../notes.txt"], [5], Array(201).fill("notes.txt")]) assert.ok((await api("POST", "shares", { paths })).status >= 400, String(paths));
    for (const wish of [{ expires: "yesterday" }, { password: "" }, { password: 5 }]) assert.equal((await api("POST", "shares", { paths: ["notes.txt"], ...wish })).body.code, "bad_limit");
    assert.deepEqual((await api("GET", "shares")).body.items, []);
    assert.equal((await (await request("/storage", { token: ADMIN })).json()).shares, 1);
});

test("a folder with a password: nothing is given away before, and nothing outside of it ever", async () => {
    const usual = "/files/clients/Acme/offer.pdf";
    assert.equal((await get(usual)).status, 200);
    const made = await share(["clients/Acme"], { password: "sesame" });
    assert.match(made.url, /^https:\/\/files\.example\.com\/s\/[\w-]{22}$/);
    assert.deepEqual([made.name, made.password, made.opened, made.off], ["Acme", true, 0, false]);
    assert.ok(!fs.readFileSync(path.join(uploads, ".devdrop/shares.json"), "utf8").includes("sesame"));
    const base = at(made.url);

    // Its usual address, and those of everything in it, would be a way around the password
    for (const odd of [usual, "/files/clients/./Acme/offer.pdf", "/files/clients/Acme/Photos%20%26%20more/%C3%A9t%C3%A9.png"]) assert.equal((await get(odd)).status, 404, odd);
    const [item] = (await api("GET", "search?q=offer")).body.items;
    assert.deepEqual([item.url, item.limit.shared], [null, true]);
    assert.equal((await api("DELETE", "link?path=clients/Acme/offer.pdf")).body.code, "shared");

    for (const url of ["", "/in/0", "/view/0/offer.pdf", "/get/0/offer.pdf", "/zip", "/zip/0"]) {
        const res = await get(base + url);
        const text = await res.text();
        assert.equal(res.status, 401, url);
        assert.match(text, /These files need a password/);
        assert.ok(!/Acme|offer/.test(text), "no names");
    }
    assert.equal((await unlock(made.url, "wrong")).status, 403);
    const { status, cookie } = await unlock(made.url, "sesame");
    assert.equal(status, 303);

    const res = await get(base, cookie);
    assert.match(res.headers.get("content-security-policy"), /default-src 'none'; script-src 'self'/);
    assert.match(res.headers.get("x-robots-tag"), /noindex/);
    assert.match(await res.text(), /<h1[^>]*>Acme<\/h1>.*4 files, /s);
    const list = await (await get(`${base}/in/0`, cookie)).text();
    assert.match(list, /&#60;b&#62;\.txt/);
    assert.ok(!list.includes("<b>.txt") && !list.includes("private") && !list.includes("clients"));
    assert.match(await (await get(`${base}/in/0/Photos%20%26%20more`, cookie)).text(), /view\/0\/Photos%20%26%20more\/%C3%A9t%C3%A9\.png/);

    // Everything can be looked at first. What the browser can't show by itself is only opened by the script, or downloaded
    assert.match(list, /href="[^"]+\/view\/0\/offer\.pdf" data-look="pdf" data-name="offer\.pdf" data-bytes="9" data-about="PDF document, 9 bytes"/);
    assert.match(list, /href="[^"]+\/get\/0\/page\.html" data-look="text"/);
    assert.match(list, /data-view="list" aria-pressed="true".*data-view="grid" aria-pressed="false"/);

    const file = await get(`${base}/get/0/offer.pdf`, cookie);
    assert.deepEqual([await file.text(), file.headers.get("content-disposition"), file.headers.get("content-type")], ["the offer", "attachment; filename*=UTF-8''offer.pdf", "application/octet-stream"]);
    const page = await get(`${base}/view/0/page.html`, cookie);
    assert.deepEqual([page.headers.get("content-security-policy"), page.headers.get("content-disposition").slice(0, 10)], ["sandbox", "attachment"]);
    assert.match((await get(`${base}/view/0/offer.pdf`, cookie)).headers.get("content-disposition"), /^inline/);

    for (const way of ["1", "-1", "0/../secret.txt", "0/%2e%2e/secret.txt", "0/..%2Fsecret.txt", "0/%2e%2e%2f%2e%2e%2fnotes.txt", "0/private.txt", "0/.hidden", "constructor", "00000", "0/offer.pdf/x", "%00"]) {
        for (const kind of ["in", "view", "get"]) assert.ok([400, 404].includes((await get(`${base}/${kind}/${way}`, cookie)).status), `${kind}/${way}`);
    }
    fs.symlinkSync(path.join(uploads, "notes.txt"), path.join(uploads, "clients/Acme/link.txt"));
    assert.equal((await get(`${base}/get/0/link.txt`, cookie)).status, 404);

    // The pass is for this share only, and a new password ends it
    const other = await share(["notes.txt"], { password: "sesame" });
    assert.equal((await get(at(other.url), cookie)).status, 401);
    const [about] = (await api("GET", "shares")).body.items.filter((one) => one.id === made.id);
    assert.deepEqual([about.opened, about.downloads], [1, 1]);
    assert.equal((await api("PUT", `shares/${made.id}`, { password: "new" })).body.url, made.url);
    assert.equal((await get(base, cookie)).status, 401);
    await api("DELETE", `shares/${other.id}`);
    await api("DELETE", `shares/${made.id}`);
    assert.equal((await get(base, cookie)).status, 404);
    assert.equal((await get(usual)).status, 200);
});

test("what shows documents in the browser is there, and is the same version as in the app", async () => {
    for (const [name, type] of [["look.js", /javascript/], ["pdf.min.mjs", /javascript/], ["pdf.worker.min.mjs", /javascript/], ["docx-preview.min.js", /javascript/], ["jszip.min.js", /javascript/]]) {
        const res = await get(`/assets/look/${name}`);
        assert.equal(res.status, 200, name);
        assert.match(res.headers.get("content-type"), type);
    }
    const version = /pdfjsVersion = ([\d.]+)/.exec(fs.readFileSync("public/look/pdf.min.mjs", "utf8"))[1];
    assert.equal(version, JSON.parse(fs.readFileSync("app/ui/package-lock.json", "utf8")).packages["node_modules/pdfjs-dist"].version, "copy the new one from app/ui/node_modules/pdfjs-dist, as public/look/README.md says");
});

test("everything comes as a ZIP file that is as long as announced", async () => {
    fs.writeFileSync(path.join(uploads, "clients/Acme/large.bin"), Buffer.alloc(3_000_000, "DevDrop"));
    fs.writeFileSync(path.join(uploads, "clients/Acme/empty.txt"), "");
    await folder("box");
    await send("box/notes.txt", "other notes");
    const { url } = await share(["clients/Acme", "notes.txt", "box/notes.txt"], { name: "For: you" });
    const base = at(url);
    const res = await get(`${base}/zip`);
    assert.match(res.headers.get("content-disposition"), /For_%20you\.zip$/);
    const data = Buffer.from(await res.arrayBuffer());
    assert.equal(data.length, Number(res.headers.get("content-length")));
    const dir = fs.mkdtempSync(path.join(uploads, "../zip-"));
    fs.writeFileSync(path.join(dir, "a.zip"), data);
    execFileSync("python3", ["-I", "-c", "import sys, zipfile\nz = zipfile.ZipFile(sys.argv[1])\nassert z.testzip() is None\nz.extractall(sys.argv[2])", path.join(dir, "a.zip"), dir]);
    const read = (name) => fs.readFileSync(path.join(dir, name), "utf8");
    assert.deepEqual([read("Acme/offer.pdf"), read("Acme/Photos & more/été.png"), read("notes.txt"), read("notes(1).txt"), read("Acme/empty.txt")], ["the offer", "picture", "notes", "other notes", ""]);
    assert.ok(fs.readFileSync(path.join(dir, "Acme/large.bin")).equals(Buffer.alloc(3_000_000, "DevDrop")));
    assert.deepEqual([fs.existsSync(path.join(dir, "Acme/private.txt")), fs.existsSync(path.join(dir, "Acme/link.txt"))], [false, false]);
    const one = await get(`${base}/zip/0/${encodeURIComponent("Photos & more")}`);
    assert.match(one.headers.get("content-disposition"), /Photos%20%26%20more\.zip$/);
    assert.equal((await one.arrayBuffer()).byteLength, Number(one.headers.get("content-length")));
});

test("only what was ticked comes, with its folders", async () => {
    await folder("pick");
    await folder("pick/Plans");
    await folder("pick/Plans/old");
    for (const name of ["a.txt", "b.txt", "Plans/c.txt", "Plans/old/d.txt"]) await send(`pick/${name}`, name);
    await send("pick/hidden.txt", "x");
    await api("PUT", "link", { path: "pick/hidden.txt", off: true });
    const { url } = await share(["pick"], { password: "sesame" });
    const { cookie } = await unlock(url, "sesame");
    const pick = (some, pass = cookie) => request(`${at(url)}/zip`, { method: "POST", body: new URLSearchParams(some.map((one) => ["at", one])), headers: { ...(pass && { cookie: pass }) } });
    const res = await pick(["0/a.txt", "0/Plans", "0/Plans", "0/hidden.txt"]);
    assert.match(res.headers.get("content-disposition"), /pick\.zip$/);
    const place = path.join(uploads, "../pick.zip");
    fs.writeFileSync(place, Buffer.from(await res.arrayBuffer()));
    const names = execFileSync("python3", ["-I", "-c", "import sys, zipfile\nprint('\\n'.join(sorted(zipfile.ZipFile(sys.argv[1]).namelist())))", place], { encoding: "utf8" }).trim().split(/\r?\n/);
    assert.deepEqual(names, ["Plans/", "Plans/c.txt", "Plans/old/", "Plans/old/d.txt", "a.txt"]);
    assert.equal((await pick(["0/a.txt"], null)).status, 401);
    for (const wrong of [[], ["0/../notes.txt"], ["../notes.txt"]]) assert.equal((await pick(wrong)).status, 404, String(wrong));
});

test("a share follows its files, and a new file with an old name is not shared", async () => {
    await folder("move");
    await send("move/a.txt", "one");
    const made = await share(["move/a.txt"]);
    const read = async () => { const r = await get(`${at(made.url)}/get/0`); return r.status === 200 ? r.text() : r.status; };
    assert.equal(await read(), "one");
    await api("POST", "move", { from: "move", to: "moved" });
    assert.equal(await read(), "one");
    assert.equal((await get("/files/moved/a.txt")).status, 404);
    await send("moved/a.txt", "two", "replace");
    assert.equal(await read(), "two");
    await api("DELETE", "items?path=moved");
    assert.equal(await read(), 404);
    assert.match(await (await get(at(made.url))).text(), /aren’t here any more/);
    await folder("moved");
    await send("moved/a.txt", "private");
    assert.equal(await read(), 404);
    const { items } = (await api("GET", "trash")).body;
    assert.ok(items.every((one) => !("shares" in one)));
    await api("POST", `trash/${items.find((one) => one.path === "moved").id}/restore`);
    assert.equal(await read(), "two");
    assert.equal((await get("/files/moved(1)/a.txt")).status, 404);
    await send("taken.txt", "x");
    assert.equal((await api("POST", "move", { from: "moved(1)/a.txt", to: "taken.txt" })).status, 409);
    assert.equal(await read(), "two");
});

test("a share ends, can be turned off, and an old address never comes back", async () => {
    await send("plan.txt", "x");
    const made = await share(["plan.txt"], { expires: new Date(Date.now() + 500).toISOString() });
    assert.equal((await get(at(made.url))).status, 200);
    await new Promise((r) => setTimeout(r, 600));
    assert.equal((await get(at(made.url))).status, 404);
    assert.equal((await get("/files/plan.txt")).status, 404);
    assert.equal((await api("PUT", `shares/${made.id}`, { expires: null })).body.url, made.url);
    assert.equal((await get(`${at(made.url)}/get/0`)).status, 200);
    const off = (await api("PUT", `shares/${made.id}`, { off: true })).body;
    assert.deepEqual([off.off, off.url], [true, null]);
    assert.equal((await get(`${at(made.url)}/get/0`)).status, 404);
    const on = (await api("PUT", `shares/${made.id}`, { off: false })).body;
    assert.notEqual(on.url, made.url);
    assert.equal((await get(at(made.url))).status, 404);
    assert.equal((await get(at(on.url))).status, 200);
    assert.equal((await api("DELETE", "shares/nothing")).status, 404);
});

test("previews of chat programs do not count as visits, and a visitor counts once", async () => {
    const { url, id } = await share(["notes.txt"]);
    await get(at(url), null, { "User-Agent": "WhatsApp/2.23" });
    const first = await get(at(url), null, { "User-Agent": "Mozilla/5.0" });
    await get(at(url), first.headers.get("set-cookie").split(";")[0], { "User-Agent": "Mozilla/5.0" });
    assert.equal((await api("GET", "shares")).body.items.find((one) => one.id === id).opened, 1);
    // Somebody who may see the files gets further than somebody who only tries
    const pass = first.headers.get("set-cookie").split(";")[0];
    for (let i = 0; i < 80; i++) assert.equal((await get(`${at(url)}/view/0`, pass)).status, 200);
});

test("a link that asks for files takes them, and shows nothing of what is there", async () => {
    await folder("inbox");
    await send("inbox/plan.txt", "ours");
    for (const token of [null, UPLOADER]) assert.ok([401, 403].includes((await api("POST", "requests", { path: "inbox" }, token)).status));
    assert.equal((await api("POST", "requests", { path: "nowhere" })).body.code, "no_folder");
    const { status, body: one } = await api("POST", "requests", { path: "inbox", name: "Photos for <Acme>", password: "open sesame" });
    assert.equal(status, 201);
    assert.deepEqual([one.folder, one.received, one.password], ["inbox", 0, true]);
    const to = at(one.url);
    const put = (name, body, cookie) => request(`${to}/put?name=${encodeURIComponent(name)}`, { method: "PUT", body, headers: { ...(cookie && { cookie }) } });

    const locked = await (await get(to)).text();
    assert.ok(!/Acme|inbox|plan/.test(locked), "nothing before the password");
    assert.equal((await put("a.txt", "a")).status, 401);
    const { cookie } = await unlock(one.url, "open sesame");
    const page = await (await get(to, cookie)).text();
    assert.match(page, /Photos for &#60;Acme&#62;/);
    assert.ok(!/inbox|plan/.test(page), "nothing of the folder");

    const added = await put("plan.txt", "theirs", cookie);
    assert.deepEqual([added.status, await added.json()], [201, { bytes: 6 }], "not even that the name was taken");
    assert.deepEqual([fs.readFileSync(path.join(uploads, "inbox/plan.txt"), "utf8"), fs.readFileSync(path.join(uploads, "inbox/plan(1).txt"), "utf8")], ["ours", "theirs"]);
    for (const name of ["../out.txt", "a/b.txt", "", "..", "."]) assert.equal((await put(name, "x", cookie)).status, 400, name);
    assert.equal((await put(".htaccess", "x", cookie)).status, 201);
    assert.ok(fs.existsSync(path.join(uploads, "inbox/.htaccess")), "the name stays as it is");
    assert.equal((await request("/files/inbox/.htaccess")).status, 404, "but it has no usual link");
    assert.equal((await put(".trash", "x", cookie)).status, 400);
    for (const way of ["in/0", "view/0", "get/0", "zip"]) assert.equal((await get(`${to}/${way}`, cookie)).status, 404, way);
    assert.equal((await request("/files/inbox/plan.txt")).status, 200, "asking for files doesn't share the folder");

    const { requests, items } = (await api("GET", "shares")).body;
    assert.deepEqual([requests[0].received, requests[0].receivedBytes, requests[0].opened], [2, 7, 1]);
    assert.ok(!items.some((s) => s.id === one.id), "an older app doesn't take it for something shared");

    await api("POST", "move", { from: "inbox", to: "clients/inbox" });
    assert.equal((await put("b.txt", "b", cookie)).status, 201);
    assert.ok(fs.existsSync(path.join(uploads, "clients/inbox/b.txt")), "it follows its folder");
    await api("DELETE", "items?path=clients%2Finbox");
    await folder("clients/inbox");
    assert.equal((await put("c.txt", "c", cookie)).status, 404, "and not another one with the same name");
    assert.equal((await get(to, cookie)).status, 404);
    const [{ id }] = (await api("GET", "trash")).body.items;
    await api("DELETE", "items?path=clients%2Finbox");
    assert.equal((await api("POST", `trash/${id}/restore`)).status, 200);
    assert.equal((await put("c.txt", "c", cookie)).status, 201);
    assert.equal((await api("PUT", `shares/${one.id}`, { off: true })).body.url, null);
    assert.equal((await put("d.txt", "d", cookie)).status, 404);
    assert.equal((await api("DELETE", `shares/${one.id}`)).status, 200);
});

test("only so many files can arrive with one link at the same time", async () => {
    await folder("busy");
    const { body: one } = await api("POST", "requests", { path: "busy" });
    const to = at(one.url);
    const cookie = (await get(to)).headers.get("set-cookie").split(";")[0];
    const put = (name, body) => request(`${to}/put?name=${name}`, { method: "PUT", body, headers: { cookie }, duplex: "half" });
    const ends = [];
    const slow = Array.from({ length: 20 }, (_, i) => put(`${i}.txt`, new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode("x")); ends.push(() => c.close()); } })));
    // Only once all of them have begun, or the next one takes the place of one of them
    const arriving = () => fs.readdirSync(PARTIAL_DIR).length;
    for (let i = 0; i < 100 && arriving() < 20; i++) await new Promise((done) => setTimeout(done, 50));
    const last = await put("more.txt", "x");
    assert.deepEqual([last.status, (await last.json()).code], [429, "busy"]);
    for (const end of ends) end();
    assert.ok((await Promise.all(slow)).every((res) => res.status === 201));
    assert.equal((await put("after.txt", "x")).status, 201, "there is room again");
});

test("the link of a single file counts how often it was opened", async () => {
    await send("counted.txt", "hello");
    const { url } = (await api("PUT", "link", { path: "counted.txt", expires: new Date(Date.now() + 1e7).toISOString() })).body;
    const first = await get(at(url));
    assert.equal(await first.text(), "hello");
    await get(at(url), first.headers.get("set-cookie").split(";")[0]);
    await get(at(url), undefined, { "User-Agent": "WhatsApp/2" });
    const of = async () => (await api("GET", "shares")).body.links.find((l) => l.path === "counted.txt");
    assert.equal((await of()).opened, 1, "once for each visitor, and never for a preview in a chat");
    assert.ok((await of()).lastOpened);
    await api("PUT", "link", { path: "counted.txt", password: "1234 5678" });
    assert.equal((await of()).opened, 1, "a change keeps it");
});

test("guessing a password is slowed down", async () => {
    const { url } = await share(["notes.txt"], { password: "right" });
    for (let i = 0; i < 4; i++) await unlock(url, "guess");
    assert.equal((await unlock(url, "right")).status, 429);
});
