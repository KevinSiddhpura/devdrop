// Runs the egg in Docker like Pterodactyl's Wings does, then uses the server the way the desktop app does.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createReadStream } from "node:fs";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { connect, list, parseAddress, parseLink, upload } from "../../app/src/connections/own-server.js";

const root = path.join(import.meta.dirname, "../..");
const egg = JSON.parse(fs.readFileSync(path.join(root, "pterodactyl/egg-devdrop.json"), "utf8"));
const { script, container, entrypoint } = egg.scripts.installation;
const work = fs.mkdtempSync(path.join(os.tmpdir(), "devdrop-egg-"));
const files = path.join(work, "server");
fs.mkdirSync(files);
fs.writeFileSync(path.join(work, "install.sh"), script);

// The egg downloads what is on GitHub. Here, it gets this copy.
execFileSync("tar", ["-czf", path.join(work, "devdrop.tar.gz"), "--exclude=node_modules", "--exclude=.git", "--exclude=./app", "--transform=s,^\\.,devdrop-main,", "-C", root, "."]);
const source = http.createServer((_, res) => createReadStream(path.join(work, "devdrop.tar.gz")).pipe(res));
await new Promise((resolve) => source.listen(0, "0.0.0.0", resolve));

const docker = (...args) => new Promise((resolve, reject) => {
    const child = spawn("docker", args, { stdio: ["ignore", "pipe", "inherit"] });
    let out = "";
    child.stdout.setEncoding("utf8").on("data", (text) => (out += text));
    child.on("exit", (code) => (code ? reject(new Error(`docker ${args[0]} ended with ${code}\n${out}`)) : resolve(out)));
});
const PORT = 2031;
const variables = Object.fromEntries(egg.variables.map((one) => [one.env_variable, one.default_value]));
const install = async () => {
    console.log(await docker("run", "--rm", "--network=host", "-e", `DEVDROP_SOURCE=http://127.0.0.1:${source.address().port}/`, "-v", `${work}:/mnt/install:ro`, "-v", `${files}:/mnt/server`, container, entrypoint, "/mnt/install/install.sh"));
    // Wings gives the files to the user that the server runs as
    execFileSync("sudo", ["chown", "-R", "1000:1000", files]);
};
const start = () => {
    // The address of a test machine can't be reached from itself, so this one is filled in
    const env = { ...variables, DOMAIN: `127.0.0.1:${PORT}`, P_SERVER_UUID: "test", SERVER_IP: "172.18.0.1", SERVER_PORT: PORT, SERVER_MEMORY: 512, STARTUP: egg.startup, DEVDROP_SOURCE: `http://host.docker.internal:${source.address().port}/` };
    return docker("run", "-dit", "--name=egg", "--add-host=host.docker.internal:host-gateway", "--user=1000:1000", "--read-only", "--tmpfs=/tmp:rw,exec,nosuid,size=100M", "--cap-drop=ALL", "--security-opt=no-new-privileges", "--memory=512m", "-p", `${PORT}:${PORT}`, "-v", `${files}:/home/container`, ...Object.entries(env).flatMap(([name, value]) => ["-e", `${name}=${value}`]), Object.values(egg.docker_images)[0]);
};
const shows = async (pattern) => {
    for (let tries = 0; tries < 120; tries++) {
        const found = pattern.exec(await docker("logs", "egg"));
        if (found) return found[0];
        await new Promise((resolve) => setTimeout(resolve, 500));
    }
    throw new Error(`${pattern} was never shown:\n${await docker("logs", "egg")}`);
};
/** Types into the console, which is a terminal. */
const type = (text) => {
    const child = spawn("script", ["-qfc", "docker attach --sig-proxy=false egg", "/dev/null"], { stdio: ["pipe", "ignore", "inherit"] });
    child.stdin.write(`${text}\n`);
    return () => child.kill();
};
/** Asks the server to end the way the panel's Stop button does. */
const stop = async () => {
    assert.equal(egg.config.stop, "^C");
    await docker("kill", "--signal=SIGINT", "egg");
    await docker("wait", "egg");
    await shows(/Shutting down/);
    await docker("rm", "egg");
};

await install();
await start();
await shows(new RegExp(JSON.parse(egg.config.startup).done));
const link = parseLink((await shows(/https:\/\/\S+#connect=\S+/)).trim());
const address = parseAddress(link.address);
const { secret, about } = await connect({ address, secret: link.secret }, { name: "Test" });
assert.equal(about.largest, 10 * 1024 ** 3);
const body = Buffer.alloc(5 * 1024 * 1024, "x");
await upload({ address, secret }, { path: "a.bin", body: Readable.from([body]), size: body.length, conflict: "fail" });
await stop();

// Reinstalling is how it is updated. The computer stays connected.
await install();
await start();
await shows(new RegExp(JSON.parse(egg.config.startup).done));
assert.deepEqual((await list({ address, secret }, "")).items.map((item) => item.bytes), [body.length]);

// Or from the console. The container goes on running, or the panel would take it for a crash.
const done = type("upgrade");
await shows(/Installed\. Restarting now[^]*DevDrop is running/);
done();
assert.equal((await docker("inspect", "--format={{.State.Running}} {{.RestartCount}}", "egg")).trim(), "true 0");
assert.deepEqual((await list({ address, secret }, "")).items.map((item) => item.bytes), [body.length]);
await stop();
source.close();
console.log("It works");
