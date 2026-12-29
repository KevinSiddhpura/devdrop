import { givenEnv, onPanel } from "./src/env.js";
import http from "node:http";
import https from "node:https";
import { styleText } from "node:util";

// Loaded after env.js, so that a bad setting can be explained without a stack trace
const { config, app, usage, formatBytes, cleanUp, ownCertificate, certificateFor, keepCertificate, takeCommands, listDevices } = await load();

const server = config.HTTPS ? https.createServer({ ...ownCertificate(config.UPLOAD_DIR), SNICallback: certificateFor }, app) : http.createServer(app);
// Node ends a request after five minutes, which a large upload can need more than. One that stands still is ended instead.
server.requestTimeout = 0;
server.timeout = 2 * 60_000;

server.on("error", (err) => {
    fail(err.code === "EADDRINUSE" ? `Port ${config.PORT} is already in use. Set PORT to a free one.` : err.message);
});
server.listen(config.PORT, config.HOST, async () => {
    const { files, bytes } = await usage();
    cleanUp();
    if (config.HTTPS) keepCertificate();
    const facts = {
        Address: config.DOMAIN,
        // On a panel, that's the address inside the container
        ...(!onPanel && { Listens: `${config.HOST}:${server.address().port}` }),
        Storage: files ? `${files} ${files === 1 ? "file" : "files"}, ${formatBytes(bytes)}` : "No files yet",
        Computers: listDevices().map((one) => one.name).join(", ") || "None connected yet"
    };
    // The panel looks for these words to know that the start is done
    console.log(`\n  ${styleText(["green", "bold"], "● DevDrop is running")}\n`);
    for (const [name, value] of Object.entries(facts)) console.log(`  ${styleText("gray", name.padEnd(11))}${value}`);
    for (const warning of config.WARNINGS) console.warn(`\n  ${styleText("yellow", `Warning: ${warning}`)}`);
    // Nobody can run a script on a panel, but there is a console
    if (onPanel) takeCommands(shutdown, restart);
});

process.on("SIGINT", () => shutdown());
process.on("SIGTERM", () => shutdown());

function shutdown() {
    console.log("\n  Shutting down...");
    finish(() => process.exit(0));
}

/** Becomes a new process in the same place, so the panel doesn't take it for a crash. */
function restart() {
    if (!process.execve) return console.log("  Restart the server on the panel to use it.\n");
    finish(() => process.execve(process.execPath, [process.execPath, ...process.execArgv, ...process.argv.slice(1)], givenEnv));
}

function finish(then) {
    server.close(then);
    // Do not let one slow transfer hold up a restart
    setTimeout(then, 10_000).unref();
}

function fail(message) {
    console.error(styleText("red", `DevDrop could not start: ${message}`));
    process.exit(1);
}

async function load() {
    try {
        const { config } = await import("./src/config/index.js");
        const { default: app } = await import("./src/app.js");
        const { usage, cleanUp } = await import("./src/services/files.js");
        const { formatBytes } = await import("./src/utils/helpers.js");
        const { ownCertificate } = await import("./src/services/certificate.js");
        const { certificateFor, keepCertificate } = await import("./src/services/domain-certificate.js");
        const { takeCommands } = await import("./src/console.js");
        const { listDevices } = await import("./src/services/devices.js");
        return { config, app, usage, formatBytes, cleanUp, ownCertificate, certificateFor, keepCertificate, takeCommands, listDevices };
    } catch (err) {
        if (err.name === "ConfigError") fail(err.message);
        throw err;
    }
}
