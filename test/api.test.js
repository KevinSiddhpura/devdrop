import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { ADMIN, UPLOADER, startApp } from "./helpers.js";

const { request, put, uploads, port } = await startApp({ MAX_FILE_SIZE: "1KB", RATE_LIMIT_MAX: "1000", AUTH_FAIL_MAX: "1000" });
const partials = () => fs.readdirSync(path.join(uploads, ".partial"));

test("the front page is JSON for tools and the dashboard for browsers", async () => {
    assert.deepEqual(await (await request("/")).json(), { status: "OK" });
    const page = await request("/", { headers: { Accept: "text/html,*/*;q=0.8" } });
    assert.match(await page.text(), /<title>DevDrop/);
    assert.match(page.headers.get("content-security-policy"), /script-src 'self'/);
    assert.equal((await request("/assets/dashboard.js")).status, 200);
});

test("private endpoints need the right token", async () => {
    for (const [method, url] of [["GET", "/files"], ["GET", "/storage"], ["GET", "/config"], ["DELETE", "/files/x"]]) {
        assert.equal((await request(url, { method })).status, 401, url);
        assert.equal((await request(url, { method, token: "wrong" })).status, 401, url);
        assert.equal((await request(url, { method, token: UPLOADER })).status, 403, url);
    }
    assert.equal((await put("a.txt", "x", "wrong")).status, 401);
    assert.equal((await put("by-uploader.txt", "x", UPLOADER)).status, 200);
});

test("a file can be uploaded, listed, downloaded and deleted", async () => {
    const posted = await request("/upload", { method: "POST", token: ADMIN, headers: { "x-filename": "hello.txt" }, body: "Hello" });
    assert.deepEqual(await posted.json(), { url: "https://files.example.com/files/hello.txt", name: "hello.txt" });
    assert.equal(await (await request("/files/hello.txt")).text(), "Hello");

    const listed = (await (await request("/files", { token: ADMIN })).json()).find((file) => file.name === "hello.txt");
    assert.equal(listed.bytes, 5);
    assert.equal(listed.size, "5.00 Bytes");

    assert.equal((await request("/files/hello.txt", { method: "DELETE", token: ADMIN })).status, 200);
    assert.equal((await request("/files/hello.txt")).status, 404);
    assert.equal((await request("/files/hello.txt", { method: "DELETE", token: ADMIN })).status, 404);
});

test("a JSON body is stored as it was sent", async () => {
    const res = await request("/upload", {
        method: "POST",
        token: ADMIN,
        headers: { "x-filename": "data.json", "Content-Type": "application/json" },
        body: '{"a": 1}'
    });
    assert.equal(res.status, 200);
    assert.equal(await (await request("/files/data.json")).text(), '{"a": 1}');
});

test("names with spaces, symbols and other alphabets give working links", async () => {
    for (const name of ["my file #1 100%.txt", "ગુજરાતી.txt"]) {
        const { url } = await (await put(name, name)).json();
        assert.equal(await (await request(new URL(url).pathname)).text(), name);
    }
});

test("simultaneous uploads with one name never overwrite each other", async () => {
    const names = await Promise.all(
        Array.from({ length: 10 }, async (_, i) => (await (await put("same.txt", `body ${i}`)).json()).name)
    );
    assert.equal(new Set(names).size, 10);
    const bodies = names.map((name) => fs.readFileSync(path.join(uploads, name), "utf8"));
    assert.equal(new Set(bodies).size, 10);
});

test("names cannot leave the upload directory", async () => {
    const { name } = await (await put("../../escape.txt", "x")).json();
    assert.equal(name, "escape.txt");
    assert.equal((await put("...", "x")).status, 400);

    fs.writeFileSync(path.join(uploads, "../outside.txt"), "secret");
    for (const target of ["..%2Foutside.txt", "%2e%2e%2foutside.txt", ".partial", "%00"]) {
        assert.equal((await request(`/files/${target}`, { method: "DELETE", token: ADMIN })).status, 404, target);
        assert.ok((await request(`/files/${target}`)).status >= 400, target);
    }
    assert.ok(fs.existsSync(path.join(uploads, "../outside.txt")));
    assert.equal((await request("/files/%", { method: "DELETE", token: ADMIN })).status, 400);
});

test("uploads over the limit get a clear answer and leave nothing behind", async () => {
    const declared = await put("big.bin", Buffer.alloc(200_000));
    assert.equal(declared.status, 413);
    assert.match((await declared.json()).error, /1\.00 KB/);

    const chunked = await request("/upload/big.bin", {
        method: "PUT",
        token: ADMIN,
        duplex: "half",
        body: new Blob([Buffer.alloc(200_000)]).stream()
    });
    assert.equal(chunked.status, 413);
    assert.equal(fs.existsSync(path.join(uploads, "big.bin")), false);
    assert.deepEqual(partials(), []);
});

test("an interrupted upload leaves nothing behind", async () => {
    const socket = net.connect(port, "127.0.0.1");
    socket.write(`PUT /upload/cut.txt HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer ${ADMIN}\r\nContent-Length: 500\r\n\r\npartial`);
    for (let i = 0; i < 50 && partials().length === 0; i++) await sleep(20);
    assert.equal(partials().length, 1);
    socket.destroy();
    for (let i = 0; i < 50 && partials().length > 0; i++) await sleep(20);
    assert.deepEqual(partials(), []);
    assert.equal(fs.existsSync(path.join(uploads, "cut.txt")), false);
});

test("uploaded pages cannot run scripts on the dashboard's origin", async () => {
    for (const name of ["page.html", "image.svg", "feed.xml", "UPPER.HTML"]) {
        await put(name, "<script>1</script>");
        const res = await request(`/files/${name}`);
        assert.equal(res.headers.get("content-security-policy"), "sandbox", name);
        assert.equal(res.headers.get("x-content-type-options"), "nosniff", name);
    }
    await put("photo.png", "x");
    const image = await request("/files/photo.png");
    assert.equal(image.headers.get("content-security-policy"), null);
    assert.equal(image.headers.get("content-type"), "image/png");
    assert.equal(image.headers.get("cross-origin-resource-policy"), "cross-origin");
});

test("the ShareX file carries the upload-only token", async () => {
    const res = await request("/config", { token: ADMIN });
    assert.match(res.headers.get("content-disposition"), /devdrop\.sxcu/);
    const sharex = await res.json();
    assert.equal(sharex.Headers.Authorization, `Bearer ${UPLOADER}`);
    assert.equal(sharex.RequestURL, "https://files.example.com/upload/{filename}");
});
