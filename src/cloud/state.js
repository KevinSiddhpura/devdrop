import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../config/index.js";

// Connected accounts. Their tokens are encrypted, and the file is private to the
// user that runs the server.
const FILE = path.join(config.DATA_DIR, "cloud-accounts.json");

let accounts = [];
let lastWrite = Promise.resolve();

export async function loadAccounts() {
    await fs.mkdir(config.DATA_DIR, { recursive: true, mode: 0o700 });
    try {
        accounts = JSON.parse(await fs.readFile(FILE, "utf8"));
    } catch (err) {
        // A damaged file is an error: starting empty would overwrite it
        if (err.code !== "ENOENT") throw new Error(`Could not read ${FILE}: ${err.message}`, { cause: err });
    }
}

export const allAccounts = () => accounts;

/** Replaces the list and resolves once it is on disk. Writes happen one at a time. */
export function saveAccounts(next) {
    accounts = next;
    const write = lastWrite.then(async () => {
        const partial = `${FILE}.${randomUUID()}`;
        try {
            await fs.writeFile(partial, JSON.stringify(accounts, null, 2), { mode: 0o600, flush: true });
            await fs.rename(partial, FILE);
        } catch (err) {
            await fs.rm(partial, { force: true });
            throw err;
        }
    });
    lastWrite = write.catch(() => {});
    return write;
}
