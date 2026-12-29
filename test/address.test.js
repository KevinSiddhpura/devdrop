import assert from "node:assert/strict";
import { test } from "node:test";
import { ADMIN, UPLOADER, startApp } from "./helpers.js";

const { request } = await startApp({ RATE_LIMIT_MAX: "20" });
const api = async (method, url, json, token = ADMIN) => {
    const res = await request(`/api/${url}`, { method, token, ...(json && { body: JSON.stringify(json), headers: { "Content-Type": "application/json" } }) });
    return { status: res.status, body: await res.json().catch(() => null) };
};
const asks = (domain, headers) => request(`/.well-known/devdrop-domain?domain=${domain}`, { headers }).then((res) => res.status);

test("a domain is only used after it was tried, and certificates are only for that one", async () => {
    for (const token of [null, UPLOADER]) for (const [method, url] of [["GET", "address"], ["POST", "address/try"], ["POST", "address/certificate"], ["PUT", "address"], ["DELETE", "address"]]) assert.ok([401, 403].includes((await api(method, url, method === "GET" ? undefined : {}, token)).status), `${method} ${url}`);
    assert.equal((await request("/.well-known/devdrop")).status, 404);
    assert.equal(await asks("my.example.org"), 404);
    for (const url of [undefined, 7, "my.example.org", "http://my.example.org", "https://my.example.org/x", "https://u@my.example.org", "https://1.2.3.4", "https://localhost", "https://my.example.org?a"]) assert.equal((await api("POST", "address/try", { url })).body.code, "bad_address", String(url));
    assert.equal((await api("PUT", "address", { url: "https://my.example.org" })).body.code, "bad_address", "not tried yet");

    const { proof } = (await api("POST", "address/try", { url: "https://My.example.org" })).body;
    assert.equal(await (await request("/.well-known/devdrop")).text(), proof);
    assert.deepEqual([await asks("my.example.org"), await asks("other.example.org"), await asks("my.example.org", { "X-Forwarded-For": "1.2.3.4" })], [200, 404, 404]);
    assert.equal((await api("PUT", "address", { url: "https://other.example.org" })).body.code, "bad_address");
    assert.deepEqual((await api("PUT", "address", { url: "https://my.example.org" })).body, { url: "https://my.example.org", own: true, usual: "https://files.example.com", certificate: null });
    const made = await (await request("/upload/a.txt", { method: "PUT", body: "hi", token: UPLOADER })).json();
    assert.equal(made.url, "https://my.example.org/files/a.txt");
    assert.equal((await api("DELETE", "address")).body.url, "https://files.example.com");
    // The web server in front takes care of certificates, so this server doesn't
    const wish = { url: "https://my.example.org", token: "x".repeat(40), target: { type: "A", value: "192.0.2.1" } };
    assert.equal((await api("POST", "address/certificate", wish)).body.code, "certificate_busy");
    for (const wrong of [{ url: "https://localhost" }, { token: "x y".repeat(20) }, { token: undefined }, { target: { type: "MX", value: "a" } }, { target: undefined }]) assert.equal((await api("POST", "address/certificate", { ...wish, ...wrong })).status, 400);
    // The web server may ask as often as it has to
    for (let n = 0; n < 40; n++) assert.equal(await asks(`x${n}.example.org`), 404);
});
