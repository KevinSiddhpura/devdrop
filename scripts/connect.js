// Prints a link that connects the DevDrop app. DevDrop has to be running.
// Usage: npm run connect
import "../src/env.js";
import http from "node:http";
import https from "node:https";
import { ownCertificate } from "../src/services/certificate.js";
import { howToConnect } from "../src/utils/helpers.js";

const { config } = await import("../src/config/index.js").catch((err) => fail(err.message));
const options = {
    host: ["0.0.0.0", "::"].includes(config.HOST) ? "127.0.0.1" : config.HOST,
    port: config.PORT,
    path: "/api/invites",
    method: "POST",
    headers: { Authorization: `Bearer ${config.AUTH_TOKEN}` },
    // Only DevDrop's own certificate is accepted, whatever the address
    ...(config.HTTPS && { ca: ownCertificate(config.UPLOAD_DIR).cert, checkServerIdentity: () => undefined })
};

let response;
try {
    response = await new Promise((resolve, reject) => {
        (config.HTTPS ? https : http).request(options, resolve).on("error", reject).end();
    });
} catch {
    fail(`DevDrop does not answer on port ${config.PORT}. Start it first.`);
}
if (response.statusCode !== 201) fail(`DevDrop answered with ${response.statusCode}. Restart it, so that it uses the current settings.`);

const { link } = JSON.parse(Buffer.concat(await response.toArray()));
console.log(howToConnect(link));

function fail(message) {
    console.error(message);
    process.exit(1);
}
