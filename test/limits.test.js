import assert from "node:assert/strict";
import { test } from "node:test";
import { givenName } from "../src/utils/helpers.js";
import { ADMIN, startApp } from "./helpers.js";

const { request, put } = await startApp({
    RATE_LIMIT_MAX: "8",
    AUTH_FAIL_MAX: "3",
    UPLOAD_LIMIT_MAX: "2",
    RANDOM_NAMES: "true",
    TRUST_PROXY: "1"
});
const from = (ip, token) => request("/storage", { token, headers: { "X-Forwarded-For": ip } });

test("random names keep the original name and extension", async () => {
    const { name } = await (await put("shot.png", "x")).json();
    assert.match(name, /^shot~[\w-]{12}\.png$/);
});

test("the app's uploads get random names too, but replacing keeps the link", async () => {
    const send = async (name, conflict) => (await (await request(`/api/content?path=${encodeURIComponent(name)}&conflict=${conflict}`, { method: "PUT", token: ADMIN, body: "x" })).json()).name;
    const name = await send("app.png", "fail");
    assert.match(name, /^app~[\w-]{12}\.png$/);
    assert.equal(await send(name, "replace"), name);
});

test("a download has the name that the file was given", async () => {
    const owner = (method, url, body) => request(`/api/${url}`, { method, token: ADMIN, body: JSON.stringify(body), headers: { "Content-Type": "application/json" } });
    await owner("POST", "folders", { path: "Names" });
    for (let i = 0; i < 2; i++) await request("/api/content?path=Names%2Fplan.v2.pdf&conflict=fail", { method: "PUT", token: ADMIN, body: "x" });
    const { items } = await (await request("/api/items?path=Names", { token: ADMIN })).json();
    assert.deepEqual(items.map((one) => one.saveAs), ["plan.v2.pdf", "plan.v2.pdf"]);
    const { url } = await (await owner("POST", "shares", { paths: ["Names"] })).json();
    const zip = Buffer.from(await (await request(`${new URL(url).pathname}/zip`, { headers: { "X-Forwarded-For": "192.0.2.9" } })).arrayBuffer()).toString("latin1");
    assert.ok(zip.includes("Names/plan.v2.pdf") && zip.includes("Names/plan.v2(1).pdf") && !zip.includes("~"));
    for (const name of ["a~b.txt", "~wRD0001.tmp", "report~final-draft-2.pdf"]) assert.equal(givenName(name), name);
});

test("uploads are limited", async () => {
    assert.equal((await put("b.txt", "x")).status, 200);
    assert.equal((await put("c.txt", "x")).status, 429);
});

test("visitors are limited, but the owner is not", async () => {
    const visits = [];
    for (let i = 0; i < 9; i++) visits.push((await from("192.0.2.1")).status);
    assert.deepEqual(visits, [...Array(8).fill(401), 429]);
    assert.equal((await from("192.0.2.1", ADMIN)).status, 200);
});

test("guessing tokens blocks the address, even for the right token", async () => {
    for (let i = 0; i < 3; i++) assert.equal((await from("192.0.2.2", `guess ${i}`)).status, 401);
    assert.equal((await from("192.0.2.2", "guess 4")).status, 429);
    assert.equal((await from("192.0.2.2", ADMIN)).status, 429);
    assert.equal((await from("192.0.2.3", ADMIN)).status, 200);
});
