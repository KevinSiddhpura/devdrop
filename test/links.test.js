import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { ADMIN, UPLOADER, startApp } from "./helpers.js";

const { request, uploads } = await startApp({ RATE_LIMIT_MAX: "1000", AUTH_FAIL_MAX: "6" });
const q = (value) => encodeURIComponent(value);
const api = async (method, url, json, token = ADMIN) => {
    const res = await request(`/api/${url}`, { method, token, ...(json && { body: JSON.stringify(json), headers: { "Content-Type": "application/json" } }) });
    return { status: res.status, body: await res.json().catch(() => null) };
};
const send = async (name, body, conflict = "fail") => (await request(`/api/content?path=${q(name)}&conflict=${conflict}`, { method: "PUT", body, token: ADMIN })).json();
const limit = async (path, wish) => (await api("PUT", "link", { path, ...wish })).body;
const at = (url) => new URL(url).pathname;
const get = (url, headers) => request(at(url), { headers, redirect: "manual" });
const tryPassword = (url, password) => request(at(url), { method: "POST", body: new URLSearchParams({ password }), redirect: "manual" });
const soon = (more) => new Date(Date.now() + more).toISOString();

test("only the owner can change links, and only of files", async () => {
    await send("a.txt", "hello");
    assert.equal((await api("PUT", "link", { path: "a.txt" }, null)).status, 401);
    assert.equal((await api("PUT", "link", { path: "a.txt" }, UPLOADER)).status, 403);
    await api("POST", "folders", { path: "box" });
    for (const path of ["box", "", "nothing", "../x", ".devdrop/links.json"]) assert.ok((await api("PUT", "link", { path })).status >= 400, path);
    for (const wish of [{ expires: "yesterday" }, { expires: soon(-1000) }, { expires: "3000-01-01" }, { expires: 5 }, { password: "" }, { password: "x".repeat(201) }, { password: 7 }, { off: "yes" }]) {
        assert.equal((await api("PUT", "link", { path: "a.txt", ...wish })).body.code, "bad_limit", JSON.stringify(wish));
    }
    assert.equal((await get("http://x/files/a.txt")).status, 200);
});

test("a link that ends stops working, and the usual address does not work meanwhile or after", async () => {
    const usual = (await send("plan.txt", "secret plan")).url;
    const { url, limit: about } = await limit("plan.txt", { expires: soon(700) });
    assert.match(url, /^https:\/\/files\.example\.com\/s\/[\w-]{22}$/);
    assert.deepEqual([about.off, about.ended, about.password], [false, false, false]);
    const res = await get(url);
    assert.deepEqual([res.status, await res.text(), res.headers.get("cache-control"), res.headers.get("content-type")], [200, "secret plan", "no-store", "text/plain; charset=utf-8"]);
    assert.match(res.headers.get("content-disposition"), /^inline; filename\*=UTF-8''plan\.txt$/);
    // However the address is written
    for (const odd of [at(usual), "/files/./plan.txt", "/files//plan.txt", "/files/%70lan.txt", "/files/box/..%2Fplan.txt", "/files/box/%2e%2e/plan.txt"]) assert.notEqual((await request(odd)).status, 200, odd);
    await new Promise((r) => setTimeout(r, 800));
    const gone = await get(url);
    assert.equal(gone.status, 404);
    assert.match(await gone.text(), /doesn’t work any more/);
    assert.equal((await get(usual)).status, 404);
    const [item] = (await api("GET", "search?q=plan")).body.items;
    assert.equal(item.limit.ended, true);
    // The owner can still read it, make the same link last longer, and open the usual one again
    assert.equal((await request("/api/content?path=plan.txt", { token: ADMIN })).status, 200);
    assert.equal((await limit("plan.txt", { expires: null })).url, url);
    assert.equal((await get(url)).status, 200);
    assert.equal((await api("DELETE", "link?path=plan.txt")).body.url, usual);
    assert.deepEqual([(await get(usual)).status, (await get(url)).status], [200, 404]);
});

test("a password is asked for, and guessing is slowed down", async () => {
    await send("photo.svg", "<svg/>");
    const { url } = await limit("photo.svg", { password: "sesame ☀" });
    const asked = await get(url);
    assert.equal(asked.status, 401);
    const html = await asked.text();
    assert.match(html, /needs a password/);
    assert.ok(!html.includes("photo"), "the name is not given away");
    assert.ok(!fs.readFileSync(path.join(uploads, ".devdrop/links.json"), "utf8").includes("sesame"));
    assert.equal((await tryPassword(url, "wrong")).status, 403);
    const right = await tryPassword(url, "sesame ☀");
    assert.equal(right.status, 303);
    const cookie = right.headers.get("set-cookie");
    assert.match(cookie, /HttpOnly; Secure; SameSite=Lax/);
    const pass = cookie.split(";")[0];
    // After it, there is a page that says what the file is, and only its button downloads something
    const page = await get(url, { cookie: pass });
    assert.match(page.headers.get("content-type"), /^text\/html/);
    assert.match(await page.text(), /\/get\/0"[^>]*>.*?Download<.*<h1[^>]*>photo\.svg<\/h1>.*Picture, 6 bytes</s);
    const res = await get(`${url}/get/0`, { cookie: pass });
    assert.deepEqual([res.status, await res.text(), res.headers.get("content-disposition")], [200, "<svg/>", "attachment; filename*=UTF-8''photo.svg"]);
    assert.equal((await get(`${url}/view/0`, { cookie: pass })).headers.get("content-security-policy"), "sandbox");
    for (const part of ["/get/0", "/view/0", "/zip", "/get/1"]) assert.equal((await get(url + part)).status, 401, part);
    assert.equal((await get(`${url}/get/1`, { cookie: pass })).status, 404);
    // It belongs to this link only, and a new password ends it
    await send("other.txt", "x");
    assert.equal((await get((await limit("other.txt", { password: "sesame ☀" })).url, { cookie: pass })).status, 401);
    assert.equal((await limit("photo.svg", { password: "new" })).url, url);
    assert.equal((await get(url, { cookie: pass })).status, 401);
    for (let i = 0; i < 5; i++) await tryPassword(url, "guess");
    assert.equal((await tryPassword(url, "new")).status, 429, "even the right one");
});

test("a limit goes along when its file is moved, saved again, deleted and restored", async () => {
    await api("POST", "folders", { path: "work" });
    await send("work/report.txt", "one");
    const { url } = await limit("work/report.txt", { expires: soon(3_600_000) });
    const read = async () => { const r = await get(url); return r.status === 200 ? r.text() : r.status; };
    await api("POST", "move", { from: "work", to: "done" });
    assert.equal(await read(), "one");
    assert.equal((await request("/files/done/report.txt")).status, 404);
    await send("done/report.txt", "two", "replace");
    assert.equal(await read(), "two");
    await api("DELETE", `items?path=done`);
    assert.equal(await read(), 404);
    // Another file with the same name is not behind the old link
    await api("POST", "folders", { path: "done" });
    await send("done/report.txt", "somebody else's");
    assert.equal(await read(), 404);
    assert.equal((await request("/files/done/report.txt")).status, 200);
    const { items } = (await api("GET", "trash")).body;
    assert.ok(items.every((one) => !("limits" in one)));
    await api("POST", `trash/${items.find((one) => one.path === "done").id}/restore`);
    assert.equal(await read(), "two");
    assert.equal((await request("/files/done(1)/report.txt")).status, 404);
});

test("a link can be turned off, and an old one never comes back", async () => {
    await send("draft.txt", "x");
    const { url: first } = await limit("draft.txt", { password: "a" });
    const off = await limit("draft.txt", { off: true });
    assert.deepEqual([off.url, off.limit.off], [null, true]);
    assert.equal((await get(first)).status, 404);
    assert.equal((await request("/files/draft.txt")).status, 404);
    assert.equal((await (await request("/files", { token: ADMIN })).json()).find((one) => one.name === "draft.txt").url, null);
    const { url: second, limit: about } = await limit("draft.txt", { expires: soon(60_000) });
    assert.notEqual(second, first);
    assert.equal(about.password, false);
    assert.equal((await get(first)).status, 404);
    for (const odd of ["/s/", "/s/null", "/s/undefined", "/s/..%2Ffiles"]) assert.equal((await request(odd)).status, 404, odd);
});

test("what begins with a dot is stored like everything else, but nobody else sees it unless it was shared by itself", async () => {
    for (const path of ["site", "site/.github"]) await api("POST", "folders", { path });
    const share = async (path) => at((await api("POST", "shares", { paths: [path] })).body.url);
    for (const name of ["site/.env", "site/.env.local", "site/.github/ci.yml", "site/index.txt", ".gitignore"]) assert.equal((await send(name, "SECRET")).path, name);
    assert.deepEqual((await api("GET", "items?path=site")).body.items.map((i) => i.name).sort(), [".env", ".env.local", ".github", "index.txt"]);
    assert.deepEqual((await api("POST", "move", { from: "site/.env.local", to: "site/.env.old" })).body.name, ".env.old");
    const [item] = (await api("GET", "search?q=ci.yml")).body.items;
    assert.deepEqual([item.url, item.limit.off, item.limit.hidden], [null, true, true]);
    for (const usual of ["/files/site/.env", "/files/site/.github/ci.yml", "/files/site/%2eenv"]) assert.equal((await request(usual)).status, 404, usual);

    const base = await share("site");
    const page = await (await request(`${base}/in/0`)).text();
    assert.ok(page.includes("index.txt") && !/\.env|\.github/.test(page));
    for (const way of ["get/0/.env", "view/0/.env", "in/0/.github", "get/0/.github/ci.yml", "zip/0/.github"]) assert.equal((await request(`${base}/${way}`)).status, 404, way);
    const zip = Buffer.from(await (await request(`${base}/zip`)).arrayBuffer()).toString("latin1");
    assert.ok(zip.includes("site/index.txt") && !/\.env|\.github/.test(zip));

    const own = await share("site/.env");
    assert.equal(await (await request(`${own}/get/0`)).text(), "SECRET");
    const limited = (await api("PUT", "link", { path: ".gitignore", password: "sesame" })).body;
    assert.match(limited.url, /\/s\//);
    assert.equal((await api("DELETE", "link?path=.gitignore")).body.url, null);
});
