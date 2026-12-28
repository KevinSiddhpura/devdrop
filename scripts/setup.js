// Creates a .env file with random tokens.
// Usage: npm run setup [-- https://files.example.com]
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import readline from "node:readline/promises";
import { localAddresses } from "../src/address.js";

if (fs.existsSync(".env")) {
    console.log("A .env file already exists, so nothing was changed. Edit it, or delete it and run setup again.");
    process.exit(0);
}

let answer = process.argv[2];
if (!answer && process.stdin.isTTY) {
    const prompt = readline.createInterface({ input: process.stdin, output: process.stdout });
    const [nearby] = localAddresses();
    if (nearby) console.log(`To use it from other computers in your network, type https://${nearby}:3000`);
    answer = await prompt.question("Public address (press Enter for http://localhost:3000): ");
    prompt.close();
}

let domain = answer?.trim() || "http://localhost:3000";
if (!/^https?:\/\//i.test(domain)) domain = `https://${domain}`;
if (!URL.canParse(domain) || /\s/.test(domain)) {
    console.error(`"${domain}" is not a valid web address.`);
    process.exit(1);
}

const { hostname, port, protocol } = new URL(domain);
const local = ["localhost", "127.0.0.1"].includes(hostname);

// With a port in it, nothing else is in front to take care of HTTPS
const ownHttps = protocol === "https:" && Boolean(port);

const authToken = randomBytes(32).toString("hex");
const settings = {
    ...(local && { PORT: port || "80" }),
    ...(ownHttps && { PORT: port, HTTPS: "true" }),
    DOMAIN: domain,
    AUTH_TOKEN: authToken,
    UPLOAD_TOKEN: randomBytes(32).toString("hex"),
    RANDOM_NAMES: "true",
    // Otherwise, an HTTPS address means that a proxy such as Nginx sits in front
    TRUST_PROXY: protocol === "https:" && !ownHttps ? "1" : "0"
};

let env = fs.readFileSync(new URL("../.env.example", import.meta.url), "utf8");
for (const [name, value] of Object.entries(settings)) {
    env = env.replace(new RegExp(`^${name}=.*$`, "m"), () => `${name}=${value}`);
}
fs.writeFileSync(".env", env, { mode: 0o600, flag: "wx" });

console.log(`Created .env

Your sign-in token (also saved in .env as AUTH_TOKEN):
  ${authToken}

Next:
  1. Run "npm start". In a browser, open ${domain} and sign in with the token.${ownHttps ? "\n     The browser warns first, because it does not know DevDrop's own certificate." : ""}
  2. For the DevDrop app, run "npm run connect" while DevDrop is running. It prints a link to paste there.`);
