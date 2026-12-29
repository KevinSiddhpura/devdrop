// Newer versions, for a server that is run from a console. A new version has to start once before it takes the place of this one.
import { execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";

const run = promisify(execFile);
const HOME = path.join(import.meta.dirname, "../..");
const SOURCE = process.env.DEVDROP_SOURCE || "https://codeload.github.com/KevinSiddhpura/devdrop/tar.gz/refs/heads/main";
const COMPARE = "https://api.github.com/repos/KevinSiddhpura/devdrop/compare";
// The same as in the egg. Everything else in the folder belongs to the owner.
const PARTS = ["server.js", "package.json", "package-lock.json", ".env.example", "README.md", "public", "scripts", "src", "node_modules"];
const isPart = (file) => PARTS.includes(file.split("/")[0]);

/** The commit and date of the version in a folder, or null for a copy that wasn't downloaded from GitHub. */
async function versionIn(folder) {
    const [, commit, date] = /^([0-9a-f]{40}) (\S+)/.exec(await fs.readFile(path.join(folder, "src/version.txt"), "utf8").catch(() => "")) ?? [];
    return commit ? { commit, date } : null;
}
export const version = await versionIn(HOME);

/** Asks GitHub. `newer` is null when there's no way to tell. */
export async function lookForUpdate() {
    if (!version || process.env.DEVDROP_SOURCE) return { newer: null };
    const res = await fetch(`${COMPARE}/${version.commit}...main`, { headers: { Accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(20_000) });
    if (res.status === 404) return { newer: null }; // That commit isn't there any more
    if (!res.ok) throw new Error(`GitHub answered with ${res.status}`);
    const { files = [], commits = [] } = await res.json();
    // Much of the project is the desktop app, which has updates of its own
    return { newer: files.some((file) => isPart(file.filename)), date: commits.at(-1)?.commit.committer.date.slice(0, 10) };
}

/** Starts a version for a moment, with nothing of the owner's. */
async function tryOut(folder, place) {
    await fs.mkdir(place);
    const env = { PATH: process.env.PATH, HOME: place, AUTH_TOKEN: randomBytes(32).toString("hex"), HOST: "127.0.0.1", PORT: "0" };
    const child = spawn(process.execPath, [path.join(folder, "server.js")], { cwd: place, env, stdio: ["ignore", "pipe", "pipe"], timeout: 30_000 });
    let shown = "";
    try {
        await new Promise((resolve, reject) => {
            for (const out of [child.stdout, child.stderr]) out.setEncoding("utf8").on("data", (text) => { if ((shown += text).includes("DevDrop is running")) resolve(); });
            child.on("error", reject).on("exit", () => reject(new Error(`The new version doesn't start: ${shown.trim().split("\n").at(-1) || "it says nothing"}`)));
        });
    } finally {
        child.removeAllListeners("exit");
        const gone = new Promise((resolve) => child.once("exit", resolve));
        if (child.exitCode === null && !child.signalCode && child.kill("SIGKILL")) await gone;
    }
}

/** Puts the new parts in place. If that stops halfway, the old ones come back. */
async function swap(from, old) {
    await fs.mkdir(old);
    const done = [];
    const move = (part, a, b) => fs.rename(path.join(a, part), path.join(b, part)).catch((err) => { if (err.code !== "ENOENT") throw err; });
    try {
        for (const part of PARTS) {
            done.push(part);
            await move(part, HOME, old);
            await fs.rename(path.join(from, part), path.join(HOME, part));
        }
    } catch (err) {
        for (const part of done) {
            // Only where the old one was taken away already
            if (!(await fs.stat(path.join(old, part)).catch(() => null))) continue;
            await fs.rm(path.join(HOME, part), { recursive: true, force: true });
            await move(part, old, HOME);
        }
        throw err;
    }
}

/** Downloads the newest version and puts it in place. It is used from the next start on. Files and settings aren't touched. */
export async function upgrade() {
    if (await fs.stat(path.join(HOME, ".git")).catch(() => null)) throw new Error("This copy was made with Git. Update it with Git, or turn on Auto Update on the Startup page, then restart.");
    // In the same folder, because parts can only be moved on the same disk, and /tmp is small on a panel
    const work = path.join(HOME, ".upgrade");
    const inside = (name) => path.join(work, name);
    await fs.rm(work, { recursive: true, force: true }); // From one that was cut off
    await fs.mkdir(inside("new"), { recursive: true });
    try {
        const res = await fetch(SOURCE, { signal: AbortSignal.timeout(5 * 60_000) });
        if (!res.ok) throw new Error(`The download answered with ${res.status}`);
        await pipeline(Readable.fromWeb(res.body), createWriteStream(inside("devdrop.tar.gz")));
        await run("tar", ["-xzf", inside("devdrop.tar.gz"), "-C", inside("new"), "--strip-components=1", "--no-same-owner"]);
        await run("npm", ["ci", "--omit=dev", "--no-audit", "--no-fund", "--loglevel=error"], { cwd: inside("new"), timeout: 5 * 60_000 });
        await tryOut(inside("new"), inside("trial"));
        await swap(inside("new"), inside("old"));
        return await versionIn(HOME);
    } finally {
        await fs.rm(work, { recursive: true, force: true });
    }
}
