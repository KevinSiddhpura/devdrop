import assert from "node:assert/strict";
import { test } from "node:test";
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
    assert.match(name, /^shot-[\w-]{12}\.png$/);
});

test("the app's uploads get random names too, but replacing keeps the link", async () => {
    const send = async (name, conflict) => (await (await request(`/api/content?path=${encodeURIComponent(name)}&conflict=${conflict}`, { method: "PUT", token: ADMIN, body: "x" })).json()).name;
    const name = await send("app.png", "fail");
    assert.match(name, /^app-[\w-]{12}\.png$/);
    assert.equal(await send(name, "replace"), name);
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
