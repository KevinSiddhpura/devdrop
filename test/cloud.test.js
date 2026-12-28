import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { addFile, approve, clouds, drive } from "./fake-clouds.js";
import { ADMIN, UPLOADER, startApp } from "./helpers.js";

const { request, uploads } = await startApp({
    GOOGLE_CLIENT_ID: "google-client",
    GOOGLE_CLIENT_SECRET: "secret",
    MICROSOFT_CLIENT_ID: "microsoft-client",
    MICROSOFT_CLIENT_SECRET: "secret",
    CLOUD_ENCRYPTION_KEY: "ab".repeat(32),
    MAX_FILE_SIZE: "30MB",
    RATE_LIMIT_MAX: "1000",
    AUTH_FAIL_MAX: "1000"
});
const stateFile = path.join(uploads, "../data/cloud-accounts.json");

const call = async (method, url, body) => {
    const res = await request(`/cloud${url}`, {
        method,
        token: ADMIN,
        ...(body !== undefined && { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } })
    });
    return { status: res.status, ...(await res.json()) };
};
const send = async (url, content) => {
    const res = await request(`/cloud${url}`, { method: "PUT", token: ADMIN, body: content });
    return { status: res.status, ...(await res.json()) };
};

async function begin(provider) {
    const res = await request(`/cloud/connect/${provider}`, { method: "POST", token: ADMIN });
    return { ...(await res.json()), setCookie: res.headers.get("set-cookie") };
}
async function finish(provider, query, cookie) {
    const res = await request(`/cloud/callback/${provider}?${new URLSearchParams(query)}`, {
        redirect: "manual",
        headers: cookie ? { Cookie: cookie } : {}
    });
    assert.equal(res.status, 303);
    return new URLSearchParams(res.headers.get("location").replace("/#", ""));
}
async function link(provider, user) {
    const { url, setCookie } = await begin(provider);
    const result = await finish(provider, approve(url, user), setCookie.split(";")[0]);
    assert.ok(result.get("connected"), result.get("connect-error"));
    return result.get("connected");
}

test("cloud endpoints need the full token", async () => {
    for (const [method, url] of [["GET", ""], ["POST", "/connect/google"], ["DELETE", "/accounts/x"], ["GET", "/accounts/x/folders/root"], ["POST", "/accounts/x/items/y/download"]]) {
        assert.equal((await request(`/cloud${url}`, { method })).status, 401, url);
        assert.equal((await request(`/cloud${url}`, { method, token: UPLOADER })).status, 403, url);
    }
});

test("sign-in uses PKCE and asks for the right access", async () => {
    const google = await begin("google");
    const params = new URL(google.url).searchParams;
    assert.equal(params.get("redirect_uri"), "https://files.example.com/cloud/callback/google");
    assert.equal(params.get("code_challenge_method"), "S256");
    assert.equal(params.get("access_type"), "offline");
    assert.match(google.setCookie, /HttpOnly/);
    assert.match(google.setCookie, /Secure/);
    assert.match(google.setCookie, /SameSite=Lax/);
    assert.match(new URL((await begin("onedrive")).url).searchParams.get("scope"), /offline_access.*Files\.ReadWrite/);
    assert.equal((await call("POST", "/connect/constructor")).status, 404);
});

test("only the browser that started a sign-in can finish it, once", async () => {
    const { url, setCookie } = await begin("google");
    const cookie = setCookie.split(";")[0];
    const answer = approve(url, "victim@example.com");

    assert.match((await finish("google", answer)).get("connect-error"), /expired/);
    assert.match((await finish("google", answer, "devdrop-connect=other")).get("connect-error"), /expired/);
    assert.match((await finish("google", { ...answer, state: "made-up" }, cookie)).get("connect-error"), /expired/);
    assert.match((await finish("onedrive", answer, cookie)).get("connect-error"), /expired/);
    assert.equal((await call("GET", "")).accounts.length, 0);

    const { connected } = Object.fromEntries(await finish("google", answer, cookie));
    assert.ok(connected);
    assert.match((await finish("google", answer, cookie)).get("connect-error"), /expired/);
    await call("DELETE", `/accounts/${connected}`);
});

test("refusing access, or only part of it, connects nothing", async () => {
    let started = await begin("google");
    const state = new URL(started.url).searchParams.get("state");
    assert.match((await finish("google", { state, error: "access_denied" }, started.setCookie.split(";")[0])).get("connect-error"), /not allowed/);

    started = await begin("google");
    const partial = approve(started.url, "partial@example.com", "openid email");
    assert.match((await finish("google", partial, started.setCookie.split(";")[0])).get("connect-error"), /tick the Drive permission/);
    assert.equal((await call("GET", "")).accounts.length, 0);
});

test("several accounts of each service work side by side, and tokens are encrypted", async () => {
    const ids = [
        await link("google", "one@gmail.com"),
        await link("google", "two@gmail.com"),
        await link("onedrive", "one@outlook.com"),
        await link("onedrive", "two@outlook.com")
    ];
    assert.equal(new Set(ids).size, 4);
    assert.equal(await link("google", "one@gmail.com"), ids[0], "connecting again renews the same entry");

    const { accounts } = await call("GET", "");
    assert.deepEqual(accounts.map(({ label }) => label), ["one@gmail.com", "two@gmail.com", "one@outlook.com", "two@outlook.com"]);
    assert.ok(!JSON.stringify(accounts).includes("oken"));

    addFile("two@gmail.com", { name: "only in two.txt" });
    assert.equal((await call("GET", `/accounts/${ids[0]}/folders/root`)).items.length, 0);
    assert.equal((await call("GET", `/accounts/${ids[1]}/folders/root`)).items[0].name, "only in two.txt");

    const stored = fs.readFileSync(stateFile, "utf8");
    for (const token of clouds.refresh.keys()) assert.ok(!stored.includes(token));
    assert.equal(fs.statSync(stateFile).mode & 0o777, 0o600);
});

for (const [provider, user] of [["google", "crud@gmail.com"], ["onedrive", "crud@outlook.com"]]) {
    test(`${provider}: create, read, update and delete`, async () => {
        const account = `/accounts/${await link(provider, user)}`;
        const names = async (folder) => (await call("GET", `${account}/folders/${folder}`)).items.map(({ name }) => name);

        const folder = await call("POST", `${account}/folders/root/folders`, { name: "Reports" });
        assert.equal(folder.type, "folder");

        const file = await send(`${account}/folders/${folder.id}/files/${encodeURIComponent("Q1 50% #1.txt")}`, "first");
        assert.equal(file.name, "Q1 50% #1.txt");
        assert.equal(file.bytes, 5);
        assert.deepEqual(await names(folder.id), ["Q1 50% #1.txt"]);

        const read = async () => (await request(`/cloud${account}/items/${file.id}/content`, { token: ADMIN })).text();
        assert.equal(await read(), "first");
        assert.equal((await send(`${account}/items/${file.id}/content`, "second version")).bytes, 14);
        assert.equal(await read(), "second version");
        assert.equal((await send(`${account}/items/${file.id}/content`, "")).bytes, 0);
        assert.equal(await read(), "");

        assert.equal((await call("PATCH", `${account}/items/${file.id}`, { name: "renamed.txt" })).name, "renamed.txt");
        assert.equal((await call("PATCH", `${account}/items/${file.id}`, { parent: "root" })).status, 200);
        assert.deepEqual(await names(folder.id), []);
        assert.deepEqual((await names("root")).sort(), ["Reports", "renamed.txt"]);

        assert.equal((await send(`${account}/folders/root/files/empty.txt`, "")).bytes, 0);
        const jsonFile = await request(`/cloud${account}/folders/root/files/a.json`, {
            method: "PUT", token: ADMIN, body: '{"a":1}', headers: { "Content-Type": "application/json" }
        });
        assert.equal((await jsonFile.json()).bytes, 7);

        assert.equal((await call("DELETE", `${account}/items/${file.id}`)).status, 200);
        assert.equal((await call("GET", `${account}/items/${file.id}`)).status, 404);
        assert.equal((await call("DELETE", `${account}/items/root`)).status, 400);
    });

    test(`${provider}: long folders come in pages, and search copes with quotes`, async () => {
        const who = `pages-${user}`;
        const account = `/accounts/${await link(provider, who)}`;
        for (let i = 0; i < 7; i++) addFile(who, { name: `Kevin's file ${i}` });
        const seen = [];
        let cursor = "";
        do {
            const page = await call("GET", `${account}/folders/root${cursor && `?cursor=${encodeURIComponent(cursor)}`}`);
            seen.push(...page.items);
            cursor = page.cursor;
        } while (cursor);
        assert.equal(seen.length, 7);
        assert.equal((await call("GET", `${account}/search?q=${encodeURIComponent("Kevin's file 1")}`)).items.length, 1);
        assert.equal((await call("GET", `${account}/search?q=${encodeURIComponent("\\' or name contains '")}`)).items.length, 0);
    });

    test(`${provider}: a large upload survives errors and partly accepted chunks`, async () => {
        const account = `/accounts/${await link(provider, user)}`;
        const content = randomBytes(21 * 1024 * 1024 + 123);
        clouds.failNext.push({ match: /^PUT https:\/\/upload\.example/, status: 503 });
        const sending = send(`${account}/folders/root/files/large.bin`, content);
        while (clouds.sessions.size === 0) await new Promise((resolve) => setTimeout(resolve, 5));
        for (const session of clouds.sessions.values()) session.acceptOnly = 5 * 1024 * 1024;
        const { id, bytes } = await sending;
        assert.equal(bytes, content.length);
        assert.ok(drive(user).get(id).content.equals(content));
    });
}

test("files over the limit are refused before anything is sent", async () => {
    const id = await link("google", "limit@gmail.com");
    assert.equal((await send(`/accounts/${id}/folders/root/files/big.bin`, Buffer.alloc(31 * 1024 * 1024))).status, 413);
    assert.equal(drive("limit@gmail.com").size, 1);
});

test("ids and names cannot change which address is called", async () => {
    const google = await link("google", "ids@gmail.com");
    const microsoft = await link("onedrive", "ids@outlook.com");
    clouds.calls.length = 0;
    for (const account of [google, microsoft]) {
        for (const id of ["%2e%2e", "..%2Fabout", "a%3Fb", "a%27b", "a%2Fb", "a:b"]) {
            for (const url of [`/accounts/${account}/items/${id}`, `/accounts/${account}/folders/${id}`]) {
                assert.ok([400, 404].includes((await call("GET", url)).status), url);
            }
        }
        for (const name of ["..", "a/b", "a\\b", "", "x".repeat(256), 5]) {
            assert.equal((await call("POST", `/accounts/${account}/folders/root/folders`, { name })).status, 400, String(name));
        }
        assert.equal((await call("PATCH", `/accounts/${account}/items/abc`, { parent: "../x" })).status, 400);
        assert.equal((await call("PATCH", `/accounts/${account}/items/abc`, {})).status, 400);
    }
    assert.equal(clouds.calls.length, 0);
});

test("a download link works once and always downloads", async () => {
    const id = await link("google", "download@gmail.com");
    const page = addFile("download@gmail.com", { name: "page.html", content: "<script>1</script>", type: "text/html" });
    const { url } = await call("POST", `/accounts/${id}/items/${page.id}/download`);
    const first = await request(url);
    assert.match(first.headers.get("content-disposition"), /^attachment; filename="?page\.html/);
    assert.equal(first.headers.get("content-type"), "application/octet-stream");
    assert.equal(await first.text(), "<script>1</script>");
    assert.equal((await request(url)).status, 404);
});

test("Google documents download as Office files", async () => {
    const id = await link("google", "docs@gmail.com");
    const doc = addFile("docs@gmail.com", { name: "Plan", type: "application/vnd.google-apps.document" });
    const form = addFile("docs@gmail.com", { name: "Form", type: "application/vnd.google-apps.form" });
    const res = await request(`/cloud/accounts/${id}/items/${doc.id}/content`, { token: ADMIN });
    assert.match(res.headers.get("content-disposition"), /Plan\.docx/);
    assert.equal((await call("GET", `/accounts/${id}/items/${form.id}/content`)).status, 400);
    assert.equal((await send(`/accounts/${id}/items/${doc.id}/content`, "x")).status, 400);
});

test("expired access is renewed once for simultaneous requests", async () => {
    for (const [provider, user] of [["google", "renew@gmail.com"], ["onedrive", "renew@outlook.com"]]) {
        const id = await link(provider, user);
        for (const [token, owner] of clouds.access) if (owner === user) clouds.access.delete(token);
        clouds.calls.length = 0;
        const pages = await Promise.all(Array.from({ length: 5 }, () => call("GET", `/accounts/${id}/folders/root`)));
        assert.deepEqual(pages.map(({ status }) => status), [200, 200, 200, 200, 200]);
        assert.equal(clouds.calls.filter(({ url }) => url.pathname.endsWith("/token")).length, 1);

        // The replaced refresh token was saved, so a later renewal works too
        for (const [token, owner] of clouds.access) if (owner === user) clouds.access.delete(token);
        assert.equal((await call("GET", `/accounts/${id}/folders/root`)).status, 200);
    }
});

test("an account whose access was withdrawn asks to be connected again", async () => {
    const id = await link("onedrive", "gone@outlook.com");
    for (const map of [clouds.access, clouds.refresh]) {
        for (const [token, owner] of map) if (owner === "gone@outlook.com") map.delete(token);
    }
    const answer = await call("GET", `/accounts/${id}/folders/root`);
    assert.equal(answer.status, 409);
    assert.equal(answer.needsReconnect, true);
    assert.equal((await call("GET", "")).accounts.find((account) => account.id === id).needsReconnect, true);

    await link("onedrive", "gone@outlook.com");
    assert.equal((await call("GET", "")).accounts.find((account) => account.id === id).needsReconnect, false);
    assert.equal((await call("GET", `/accounts/${id}/folders/root`)).status, 200);
});

test("rate limits are waited out", async () => {
    const id = await link("google", "busy@gmail.com");
    clouds.failNext.push({ match: /GET .*\/files\?/, status: 429, headers: { "Retry-After": "0.01" } });
    assert.equal((await call("GET", `/accounts/${id}/folders/root`)).status, 200);
});

test("disconnecting forgets the account and ends Google's access", async () => {
    const id = await link("google", "leave@gmail.com");
    const [token] = [...clouds.refresh].find(([, owner]) => owner === "leave@gmail.com");
    assert.equal((await call("DELETE", `/accounts/${id}`)).revoked, true);
    assert.ok(clouds.revoked.includes(token));
    assert.equal((await call("GET", `/accounts/${id}/folders/root`)).status, 404);
    assert.ok(!fs.readFileSync(stateFile, "utf8").includes(id));
});

test("codes and download links stay out of the logs", async () => {
    await link("google", "logs@gmail.com");
    await new Promise((resolve) => setTimeout(resolve, 100));
    const dir = path.join(uploads, "../logs");
    const logs = fs.readdirSync(dir).map((name) => fs.readFileSync(path.join(dir, name), "utf8")).join("");
    assert.match(logs, /\/cloud\/callback\/\.\.\./);
    assert.doesNotMatch(logs, /code=|state=/);
});
