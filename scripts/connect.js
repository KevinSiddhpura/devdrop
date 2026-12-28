// Prints a link that connects the DevDrop app. DevDrop has to be running.
// Usage: npm run connect
import "../src/env.js";

const { config } = await import("../src/config/index.js").catch((err) => fail(err.message));
const host = ["0.0.0.0", "::"].includes(config.HOST) ? "127.0.0.1" : config.HOST;

let response;
try {
    response = await fetch(`http://${host.includes(":") ? `[${host}]` : host}:${config.PORT}/api/invites`, {
        method: "POST",
        headers: { Authorization: `Bearer ${config.AUTH_TOKEN}` }
    });
} catch {
    fail(`DevDrop does not answer on port ${config.PORT}. Start it first.`);
}
if (!response.ok) fail(`DevDrop answered with ${response.status}. Restart it, so that it uses the current settings.`);

const { link } = await response.json();
console.log(`
In the DevDrop app, choose "Your own server" and paste this link:

  ${link}

It works for one computer and for one hour. Do not share it: it gives full access to your files.
`);

function fail(message) {
    console.error(message);
    process.exit(1);
}
