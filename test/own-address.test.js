import assert from "node:assert/strict";
import { test } from "node:test";
import { ADMIN, startApp } from "./helpers.js";

const { request } = await startApp();
const api = async (method, url, json) => {
    const res = await request(`/api/${url}`, { method, token: ADMIN, ...(json && { body: JSON.stringify(json), headers: { "Content-Type": "application/json" } }) });
    return { status: res.status, body: await res.json().catch(() => null) };
};
const send = (name, body) => request(`/api/content?path=${name}&conflict=fail`, { method: "PUT", body, token: ADMIN });
const share = async (paths, wish) => (await api("POST", "shares", { paths, ...wish })).body;
const at = (url) => new URL(url).pathname;
const get = (url, cookie) => request(url, { headers: cookie ? { cookie } : {}, redirect: "manual" });
const unlock = async (url, password) => (await request(at(url), { method: "POST", body: new URLSearchParams({ password }), redirect: "manual" })).headers.get("set-cookie").split(";")[0];

test("a link can have an address of its owner's choice, which no other link can have", async () => {
    await send("plan.txt", "the plan");
    await send("notes.txt", "notes");
    await api("POST", "folders", { path: "clients" });
    const wrong = ["ab", "a".repeat(41), "Summer", "-plan", "plan-", "a--b", "a/b", "../x", "été", "", 5];
    for (const address of wrong) assert.equal((await api("POST", "shares", { paths: ["plan.txt"], address })).body.code, "bad_limit", String(address));
    const made = await share(["plan.txt"], { address: "our-plan", password: "sesame" });
    assert.deepEqual([at(made.url), made.address], ["/s/our-plan", "our-plan"]);
    // However it is typed, and a pass is for the real one
    const typed = await get("/s/Our-Plan");
    assert.deepEqual([typed.status, typed.headers.get("location")], [302, "/s/our-plan"]);
    const cookie = await unlock(made.url, "sesame");
    assert.equal((await get("/s/our-plan", cookie)).status, 200);
    assert.equal(await (await get("/s/our-plan/get/0", cookie)).text(), "the plan");

    for (const [method, url, body] of [["POST", "shares", { paths: ["notes.txt"] }], ["POST", "requests", { path: "clients" }], ["PUT", "link", { path: "notes.txt" }]]) {
        assert.deepEqual(Object.values(await api(method, url, { ...body, address: "our-plan" })).map((one) => one.code ?? one), [409, "address_taken"], url);
    }
    // What is not mentioned stays, null makes a code again, and the one before is free then
    assert.equal((await api("PUT", `shares/${made.id}`, { name: "Plan" })).body.url, made.url);
    assert.equal((await api("PUT", `shares/${made.id}`, { address: "our-plan" })).status, 200);
    const coded = (await api("PUT", `shares/${made.id}`, { address: null })).body;
    assert.match(at(coded.url), /^\/s\/[\w-]{22}$/);
    assert.equal(coded.address, null);
    assert.equal((await api("PUT", `shares/${made.id}`, { address: null })).body.url, coded.url);
    assert.equal((await get("/s/our-plan")).status, 404);

    // A file with its own link gives it back in the trash. Somebody else can have it by the time it returns
    await send("menu.txt", "soup");
    const file = (await api("PUT", "link", { path: "menu.txt", address: "our-plan" })).body;
    assert.deepEqual([at(file.url), file.limit.address], ["/s/our-plan", "our-plan"]);
    assert.equal(await (await get("/s/our-plan")).text(), "soup");
    await api("DELETE", "items?path=menu.txt");
    const other = await share(["plan.txt"], { address: "our-plan" });
    const [{ id }] = (await api("GET", "trash")).body.items.filter((one) => one.name === "menu.txt");
    const back = (await api("POST", `trash/${id}/restore`)).body;
    assert.match(at(back.url), /^\/s\/[\w-]{22}$/);
    for (const one of [made, other]) await api("DELETE", `shares/${one.id}`);
});
