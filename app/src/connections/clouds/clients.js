// How DevDrop is registered with Google and Microsoft. Both know an app by its id, and it's the same for everybody who uses the app.
// Google also gives desktop apps a "secret", but anyone can read that in the app, so it protects nothing. PKCE does: see sign-in.js.
import fs from 'node:fs';
import path from 'node:path';

const FILE = path.join(import.meta.dirname, 'clients.json');
const NAMES = { google: { id: 'DEVDROP_GOOGLE_CLIENT_ID', secret: 'DEVDROP_GOOGLE_CLIENT_SECRET' }, onedrive: { id: 'DEVDROP_MICROSOFT_CLIENT_ID' } };

/** What the environment says comes first, for trying things out. */
export function readClients(env = process.env, file = FILE) {
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  return Object.fromEntries(Object.entries(NAMES).map(([kind, names]) => [kind, Object.fromEntries(Object.entries(names).map(([key, name]) => [key, env[name]?.trim() || saved[kind]?.[key] || '']))]));
}
/** Puts them into the app that's being packed. */
export const writeClients = (env = process.env, file = FILE) => { const all = readClients(env, file); fs.writeFileSync(file, `${JSON.stringify(all, null, 2)}\n`); return all; };
