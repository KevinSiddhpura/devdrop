import "./src/env.js";
import { styleText } from "node:util";

// Loaded after env.js, so that a bad setting can be explained without a stack trace
const { config, app, usage, formatBytes, watchTrash } = await load();

const server = app.listen(config.PORT, config.HOST, async (err) => {
    if (err) {
        fail(err.code === "EADDRINUSE" ? `Port ${config.PORT} is already in use. Set PORT to a free one.` : err.message);
    }

    const { files, bytes } = await usage();
    watchTrash();
    console.log(styleText(["green", "bold"], "DevDrop is running"));
    console.log(`  Address  ${config.DOMAIN}`);
    console.log(`  Listens  ${config.HOST}:${server.address().port}`);
    console.log(`  Storage  ${files} files, ${formatBytes(bytes)}`);
    for (const warning of config.WARNINGS) console.warn(styleText("yellow", `Warning: ${warning}`));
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
        return { config, app, usage, formatBytes, watchTrash };
    } catch (err) {
        if (err.name === "ConfigError") fail(err.message);
        throw err;
    }
}
