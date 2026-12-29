import { randomBytes } from "node:crypto";
import fs from "node:fs";
import { publicAddress } from "./address.js";

/** The settings as they came from outside, for a restart that reads .env and looks up the address again. */
export const givenEnv = { ...process.env };

// Imported first by server.js. Real environment variables win over .env.
if (fs.existsSync(".env")) process.loadEnvFile(".env");

/** True inside a server of a Pterodactyl or Pelican panel. */
export const onPanel = Boolean(process.env.P_SERVER_UUID);
const set = (name) => Boolean(process.env[name]?.trim());

// A panel has no step in which somebody could run the setup, so the first start does it.
if (onPanel && !set("AUTH_TOKEN")) {
    const settings = {
        AUTH_TOKEN: randomBytes(32).toString("hex"),
        UPLOAD_TOKEN: randomBytes(32).toString("hex"),
        RANDOM_NAMES: "true",
        MAX_FILE_SIZE: "10GB",
        HTTPS: "auto"
    };
    const missing = Object.entries(settings).filter(([name]) => !set(name));
    fs.appendFileSync(".env", `\n# Made at the first start\n${missing.map(([name, value]) => `${name}=${value}\n`).join("")}`, { mode: 0o600 });
    for (const [name, value] of missing) process.env[name] = value;
}

// The address of a server can change, so without a DOMAIN it is looked up at each start.
if (!set("DOMAIN") && /^(auto|true|1|yes)$/i.test(process.env.HTTPS?.trim() ?? "")) {
    const port = [process.env.SERVER_PORT, process.env.PORT].find((one) => one?.trim())?.trim() ?? 3000;
    process.env.DOMAIN = `https://${await publicAddress(process.env.SERVER_IP?.trim())}:${port}`;
}
