import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after } from 'node:test';
import { createApp } from '../../src/app.js';
import { Vault } from '../../src/connections/vault.js';

const made = [];
after(() => { for (const dir of made) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
export function tempDir() { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devdrop-test-')); made.push(dir); return dir; }
export async function waitFor(check, what, limit = 10_000) {
  const end = Date.now() + limit;
  for (;;) {
    const found = await check();
    if (found) return found;
    if (Date.now() > end) throw new Error(`Waited too long for ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}
export const listen = async (server) => { await new Promise((r) => server.listen(0, '127.0.0.1', r)); return server.address().port; };
/** Below the ports that systems hand out by themselves, or another test could be given it before it's used. */
export const freePort = async () => {
  for (;;) {
    const port = 10_000 + Math.floor(Math.random() * 20_000);
    const s = http.createServer();
    if (!await new Promise((r) => s.once('error', () => r(false)).listen(port, '127.0.0.1', () => r(true)))) continue;
    await new Promise((r) => s.close(r));
    return port;
  }
};

/** Stands in for Windows, the Keychain or the keyring, so testing never leaves anything in the real one. */
export const keeper = () => ({ put: async (_, key) => `kept:${key}`, get: async (_, note) => note.slice(5) });
export const vault = (dir, keep = keeper()) => new Vault(dir, keep);

export const TOKEN = 'a-token-for-testing-1234567890';
/** A pretend DevDrop backend. `answer` can replace what it says. */
export async function backend({ token = TOKEN, files = 12, answer } = {}) {
  const asked = [];
  const now = { token, files, answer };
  const server = http.createServer((req, res) => {
    asked.push({ url: req.url, authorization: req.headers.authorization });
    if (now.answer) return now.answer(req, res);
    res.setHeader('Content-Type', 'application/json');
    if (req.headers.authorization !== `Bearer ${now.token}`) { res.statusCode = 401; return res.end('{"error":"Unauthorized"}'); }
    if (req.url === '/api/shares') return res.end('{"items":[],"links":[]}');
    if (req.url === '/api/recent') return res.end('{"items":[]}');
    return res.end(JSON.stringify({ totalFiles: now.files, totalSize: 5_452_595, maxFileSize: 52_428_800 }));
  });
  const port = await listen(server);
  after(() => { server.closeAllConnections(); server.close(); });
  return { address: `http://127.0.0.1:${port}`, port, asked, now, stop: () => { server.closeAllConnections(); return new Promise((r) => server.close(r)); } };
}

export const SESSION = 'session-for-testing-0123456789-0123456789';
/** The app without its window. `call` asks like the window's process does. */
export async function startService(options = {}) {
  const dataDir = options.dataDir ?? tempDir();
  const { server, shutdown, notices } = createApp({ session: SESSION, ...options, dataDir });
  const url = `http://127.0.0.1:${await listen(server)}`;
  const stop = async () => { await shutdown(); server.closeAllConnections(); server.close(); };
  after(stop);
  const ask = (name, { body, headers, ...more } = {}) => fetch(`${url}/${name}`, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body), headers: { 'x-devdrop': '1', Authorization: `Bearer ${SESSION}`, ...headers }, ...more });
  const call = async (name, body) => { const res = await ask(`api/${name}`, { body }); return { status: res.status, body: await res.json() }; };
  return { url, dataDir, ask, call, stop, notices };
}

const REPO = path.join(import.meta.dirname, '../../..');
/** A server runs in Node.js, also when the app's side is tested in Electron, which reads certificates more strictly. */
const NODE = process.env.SERVER_NODE || process.execPath;
/** Without "npm ci" in the main folder, the tests that need the real backend are skipped. */
export const skipReal = !fs.existsSync(path.join(REPO, 'node_modules/express')) && 'the backend isn\'t installed';
export const FULL = 'full-0123456789abcdef0123456789abcdef';
const answers = (port) => new Promise((resolve) => { const line = net.connect(port, '127.0.0.1', () => { line.destroy(); resolve(true); }).on('error', () => resolve(false)); });
/** The backend from this same project, in a folder of its own. `files` is where it keeps them. With `HTTPS`, DOMAIN has to have its port. */
export async function realBackend(settings = {}, port) {
  port ??= await freePort();
  const dir = tempDir();
  const files = path.join(dir, 'uploads');
  const env = { ...process.env, PORT: port, HOST: '127.0.0.1', AUTH_TOKEN: FULL, UPLOAD_DIR: files, LOG_DIR: path.join(dir, 'logs'), MAX_FILE_SIZE: '50MB', ...settings };
  let child;
  const start = async () => { child = spawn(NODE, [path.join(REPO, 'server.js')], { cwd: dir, stdio: 'ignore', env }); await waitFor(() => answers(port), 'the backend'); };
  const stop = async () => { if (child.exitCode !== null || child.signalCode) return; const gone = new Promise((r) => child.once('exit', r)); child.kill('SIGKILL'); await gone; };
  await start();
  after(stop);
  return { address: `http://127.0.0.1:${port}`, port, files, start, stop };
}
/** The same, doing HTTPS itself. `link` makes a new connection link, with the script that's there for it. */
export async function ownServer() {
  const port = await freePort();
  const address = `https://127.0.0.1:${port}`;
  const s = await realBackend({ HTTPS: 'true', DOMAIN: address }, port);
  const env = { ...process.env, PORT: port, HOST: '127.0.0.1', AUTH_TOKEN: FULL, UPLOAD_DIR: s.files, HTTPS: 'true', DOMAIN: address };
  const link = () => /https:\/\/\S+#connect=\S+/.exec(execFileSync(NODE, [path.join(REPO, 'scripts/connect.js')], { cwd: tempDir(), env, encoding: 'utf8' }))[0];
  return { ...s, address, link };
}
