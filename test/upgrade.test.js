import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";

const root = path.join(import.meta.dirname, "..");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "devdrop-upgrade-"));
const home = path.join(dir, "server");
const next = path.join(dir, "devdrop-main");
const [OLD, NEW] = ["1".repeat(40), "2".repeat(40)];
for (const place of [home, next]) {
    fs.mkdirSync(place);
    for (const part of ["server.js", "package.json", "package-lock.json", ".env.example", "README.md", "public", "scripts", "src"]) fs.cpSync(path.join(root, part), path.join(place, part), { recursive: true });
}
fs.symlinkSync(fs.realpathSync(path.join(root, "node_modules")), path.join(home, "node_modules"));
fs.writeFileSync(path.join(home, "src/version.txt"), `${OLD} 2026-01-01\n`);
fs.writeFileSync(path.join(home, "mine.txt"), "mine");

// GitHub, with what it says about newer versions and the download
let files = [];
const github = http.createServer((req, res) => {
    if (req.url === "/download") return res.end(execFileSync("tar", ["-czf", "-", "-C", dir, "devdrop-main"], { maxBuffer: 1e8 }));
    res.end(JSON.stringify({ files: files.map((filename) => ({ filename })), commits: [{ commit: { committer: { date: "2026-02-02T10:00:00Z" } } }] }));
});
await new Promise((resolve) => github.listen(0, "127.0.0.1", resolve));
const at = `http://127.0.0.1:${github.address().port}`;
fs.writeFileSync(path.join(dir, "github.mjs"), `const real = fetch;
globalThis.fetch = (url, options) => real(String(url).replace(/^https:\\/\\/api\\.github\\.com.*/, "${at}/compare").replace(/^https:\\/\\/codeload\\.github\\.com.*/, "${at}/download"), options);`);

let child;
after(() => {
    child?.kill("SIGKILL");
    github.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

test("a server is updated from its console, and a version that doesn't start changes nothing", { timeout: 120_000 }, async (t) => {
    const env = { PATH: process.env.PATH, HOME: dir, P_SERVER_UUID: "test", SERVER_PORT: "0", DOMAIN: "https://files.example.com" };
    for (const [name, value] of Object.entries(process.env)) if (/proxy|_CA_|_CERT/i.test(name)) env[name] = value;
    child = spawn(process.execPath, ["--import", path.join(dir, "github.mjs"), "server.js"], { cwd: home, env });
    let shown = "";
    for (const out of [child.stdout, child.stderr]) out.setEncoding("utf8").on("data", (text) => (shown += text));
    const says = async (pattern) => {
        for (let tries = 0; !pattern.test(shown); tries++) {
            assert.ok(tries < 1200 && child.exitCode === null, `${pattern} was never shown, only: ${shown}`);
            await new Promise((resolve) => setTimeout(resolve, 50));
        }
    };
    const type = (text) => { shown = ""; child.stdin.write(`${text}\n`); };
    await says(/Commands/);

    files = ["app/src/app.js"];
    type("update");
    await says(/This is the newest version, from 2026-01-01/); // Only the desktop app changed
    type("upgrade");
    await says(/This is the newest version/);
    files = ["src/app.js"];
    type("update");
    await says(/There is a newer version, from 2026-02-02\. Type upgrade/);

    const server = path.join(next, "server.js");
    const good = fs.readFileSync(server);
    fs.writeFileSync(server, "throw new Error('broken');");
    type("upgrade");
    type("update");
    await says(/still running/);
    await says(/Nothing was changed\. The new version doesn't start/);
    assert.deepEqual([fs.readFileSync(path.join(home, "server.js")).equals(good), fs.existsSync(path.join(home, ".upgrade"))], [true, false]);

    fs.writeFileSync(server, good);
    fs.writeFileSync(path.join(next, "src/version.txt"), `${NEW} 2026-02-02\n`);
    if (!process.execve) t.diagnostic("This Node.js can't restart in place");
    type("upgrade");
    await says(process.execve ? /Installed the version from 2026-02-02\. Restarting now[^]*DevDrop is running[^]*Commands/ : /Restart the server on the panel/);
    assert.equal(fs.readFileSync(path.join(home, "mine.txt"), "utf8"), "mine");
    assert.ok(fs.readFileSync(path.join(home, "src/version.txt"), "utf8").startsWith(NEW));
    assert.ok(!fs.existsSync(path.join(home, ".upgrade")));
    // The same process, and it still listens to the console
    files = [];
    type("update");
    if (process.execve) await says(/This is the newest version, from 2026-02-02/);
    type("stop");
    assert.equal(await new Promise((resolve) => child.once("exit", resolve)), 0);
});
