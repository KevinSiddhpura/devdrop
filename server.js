import { onPanel } from "./src/env.js";
import http from "node:http";
import https from "node:https";
import { styleText } from "node:util";

// Loaded after env.js, so that a bad setting can be explained without a stack trace
const { config, app, usage, formatBytes, watchTrash, ownCertificate, takeCommands } = await load();

const server = config.HTTPS ? https.createServer(ownCertificate(config.UPLOAD_DIR), app) : http.createServer(app);
// Node ends a request after five minutes, which a large upload can need more than. One that stands still is ended instead.
server.requestTimeout = 0;
server.timeout = 2 * 60_000;

server.on("error", (err) => {
    fail(err.code === "EADDRINUSE" ? `Port ${config.PORT} is already in use. Set PORT to a free one.` : err.message);
});
server.listen(config.PORT, config.HOST, async () => {
    const { files, bytes } = await usage();
    watchTrash();
    console.log(styleText(["green", "bold"], "DevDrop is running"));
    console.log(`  Address  ${config.DOMAIN}`);
    console.log(`  Listens  ${config.HOST}:${server.address().port}`);
    console.log(`  Storage  ${files} files, ${formatBytes(bytes)}`);
    for (const warning of config.WARNINGS) console.warn(styleText("yellow", `Warning: ${warning}`));
    // Nobody can run a script on a panel, but there is a console
    if (onPanel) takeCommands(shutdown);
});

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

function shutdown() {
    console.log("Shutting down...");
    server.close(() => process.exit(0));
    // Do not let one slow transfer hold up a restart
    setTimeout(() => process.exit(0), 10_000).unref();
}

function fail(message) {
    console.error(styleText("red", `DevDrop could not start: ${message}`));
    process.exit(1);
}

async function load() {
    try {
        const { config } = await import("./src/config/index.js");
        const { default: app } = await import("./src/app.js");
        const { usage, watchTrash } = await import("./src/services/files.js");
        const { formatBytes } = await import("./src/utils/helpers.js");
        const { ownCertificate } = await import("./src/services/certificate.js");
        const { takeCommands } = await import("./src/console.js");
        return { config, app, usage, formatBytes, watchTrash, ownCertificate, takeCommands };
    } catch (err) {
        if (err.name === "ConfigError") fail(err.message);
        throw err;
    }
}
