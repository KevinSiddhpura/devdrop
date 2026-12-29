// The packed Windows app, started the way somebody would: from a folder with an odd name, without Node.js around.
// Run "npm run ui:build", "npm run desktop:install" and "npm run desktop:pack" first, then "npm run test:packed".
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { backend, freePort, FULL, ownServer, realBackend, SESSION, skipReal, tempDir, TOKEN, waitFor } from '../helpers/harness.js';
import { KEY, packApp, release } from '../helpers/release.js';

const PACKED = path.resolve(process.env.DEVDROP_PACKED ?? path.join(import.meta.dirname, '../../release/DevDrop'));
const windows = process.env.SystemRoot ?? 'C:\\Windows';
/** What still runs from a folder. */
const left = (home) => spawnSync(path.join(windows, 'System32/WindowsPowerShell/v1.0/powershell.exe'), ['-NoProfile', '-Command', 'Get-Process DevDrop -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $env:LOOK_FOR } | ForEach-Object { $_.Id }'], { env: { ...process.env, LOOK_FOR: path.join(home, 'DevDrop.exe') }, encoding: 'utf8' }).stdout.split(/\s+/).filter(Boolean).map(Number);

/** With a key for testing, because the real one never leaves the maker's hands. */
function unzipped() {
  const home = path.join(tempDir(), 'My 100% apps é મોંગો & co', 'DevDrop');
  fs.cpSync(PACKED, home, { recursive: true });
  fs.writeFileSync(path.join(home, 'app/src/update/release-key.json'), JSON.stringify({ publicKey: KEY.publicKey }));
  return home;
}
async function startApp(home, base = 'http://127.0.0.1:1') {
  const port = await freePort();
  const env = { SystemRoot: windows, PATH: `${windows}\\System32`, TEMP: process.env.TEMP, USERPROFILE: process.env.USERPROFILE, LOCALAPPDATA: process.env.LOCALAPPDATA, APPDATA: process.env.APPDATA, PORT: String(port), DEVDROP_TEST_RELEASES: base, DEVDROP_TEST_SESSION: SESSION };
  const begun = Date.now();
  const child = spawn(path.join(home, 'DevDrop.exe'), [], { env, stdio: 'ignore' });
  const ended = new Promise((r) => child.on('exit', r));
  // When a test fails, the app is still open. Its folder can't be removed then, and the tests would never end.
  after(() => waitFor(() => {
    const ids = left(home);
    for (const id of ids) try { process.kill(id); } catch { /* gone */ }
    return ids.length === 0;
  }, 'DevDrop to close', 20_000));
  const call = (name, body) => fetch(`http://127.0.0.1:${port}/api/${name}`, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body), headers: { 'x-devdrop': '1', Authorization: `Bearer ${SESSION}` } }).then((r) => r.json()).catch(() => null);
  const log = () => { try { return fs.readFileSync(path.join(home, 'data/devdrop.log'), 'utf8'); } catch { return 'no log'; } };
  const up = (f = () => true) => waitFor(async () => { if (child.exitCode !== null) throw new Error('It closed'); const v = await call('update'); return v && f(v); }, 'the app', 45_000).catch((err) => { throw new Error(`${err.message}\n${log()}`); });
  await up();
  return { port, call, up, ended, env, log, took: Date.now() - begun };
}

test('it needs no Node.js, keeps everything next to DevDrop.exe also after it was moved, and closes completely', { timeout: 120_000 }, async (t) => {
  const s = await backend();
  const home = unzipped();
  const app = await startApp(home);
  t.diagnostic(`It answered after ${app.took} ms`);
  assert.equal((await fetch(`http://127.0.0.1:${app.port}/`)).status, 403, 'other programs get nothing');
  assert.equal((await app.call('update')).canInstall, true);
  const wasm = await fetch(`http://127.0.0.1:${app.port}/office/dsoffice.wasm`, { headers: { Authorization: `Bearer ${SESSION}` } });
  assert.ok(wasm.ok && Number(wasm.headers.get('content-length')) > 100e6, 'other documents can be shown');
  await wasm.body.cancel();
  const added = await app.call('connections/add', { address: s.address, secret: TOKEN, name: 'Mine' });
  assert.ok(added?.id, `${JSON.stringify(added)}\n${app.log()}`);
  assert.ok(!fs.readFileSync(path.join(home, 'data/sign-ins.json'), 'utf8').includes(TOKEN));
  // A second one hands over to the first and leaves.
  const again = spawn(path.join(home, 'DevDrop.exe'), [], { env: app.env, stdio: 'ignore' });
  assert.equal(await new Promise((r) => again.on('exit', r)), 0);
  assert.equal((await app.call('connections')).length, 1);
  await app.call('quit', {});
  assert.equal(await app.ended, 0);
  assert.match(app.log(), /DevDrop is closed/);
  assert.equal(fs.existsSync(path.join(home, 'app/data')), false);
  await waitFor(() => left(home).length === 0, 'every part of it to close', 15_000);

  const moved = path.join(tempDir(), 'somewhere else');
  fs.cpSync(home, moved, { recursive: true });
  fs.rmSync(home, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 });
  const next = await startApp(moved);
  const [mine] = await next.call('connections/check', {});
  assert.deepEqual([mine.name, mine.status], ['Mine', 'ok'], 'the token is still there');
  await next.call('quit', {});
  assert.equal(await next.ended, 0);
});

test('files go up to a server and come back, next to DevDrop.exe', { timeout: 120_000, skip: skipReal }, async () => {
  const s = await realBackend();
  const home = unzipped();
  const app = await startApp(home);
  const { id } = await app.call('connections/add', { address: s.address, secret: FULL, name: 'Real' });
  const bytes = Buffer.alloc(3_000_000, 'DevDrop ');
  const res = await fetch(`http://127.0.0.1:${app.port}/api/transfers/upload?${new URLSearchParams({ id, key: crypto.randomUUID(), path: 'મોંગો & co.txt', conflict: 'fail' })}`, { method: 'PUT', body: bytes, headers: { 'x-devdrop': '1', Authorization: `Bearer ${SESSION}` } });
  assert.equal(res.status, 200, await res.text());
  const { items } = await app.call('files/list', { id, path: '' });
  assert.deepEqual(items.map((i) => [i.name, i.bytes]), [['મોંગો & co.txt', bytes.length]]);
  await app.call('transfers/download', { id, items });
  const file = path.join(home, 'downloads', 'મોંગો & co.txt');
  await waitFor(() => fs.existsSync(file), 'the download');
  assert.ok(fs.readFileSync(file).equals(bytes));
  await app.call('quit', {});
  assert.equal(await app.ended, 0);
});

test('it updates itself without touching DevDrop.exe', { timeout: 120_000 }, async () => {
  const home = unzipped();
  const exe = fs.statSync(path.join(home, 'DevDrop.exe')).mtimeMs;
  const { base } = await release('9.0.0', packApp('9.0.0'));
  const app = await startApp(home, base);
  await app.call('desktop', { tray: false });
  const { id } = await app.call('update');
  assert.equal((await app.call('update/check', {})).latest.version, '9.0.0');
  await app.call('update/start', {});
  await app.up((v) => v.id !== id && v.result?.ok === true);
  assert.equal((await app.call('update')).version, '9.0.0');
  assert.equal((await app.call('desktop')).tray, false, 'settings stay');
  assert.equal(fs.statSync(path.join(home, 'DevDrop.exe')).mtimeMs, exe);
  await app.call('quit', {});
  assert.equal(await app.ended, 0);
});

test('a new version that doesn\'t start is replaced by the one before', { timeout: 120_000 }, async () => {
  const home = unzipped();
  const { base } = await release('9.0.0', packApp('9.0.0', { 'src/server.js': 'throw new Error("broken")' }));
  const app = await startApp(home, base);
  const { id, version } = await app.call('update');
  await app.call('update/check', {});
  await app.call('update/start', {});
  await app.up((v) => v.id !== id);
  const now = await app.call('update');
  assert.deepEqual([now.version, now.result.ok], [version, false]);
  await app.call('quit', {});
  assert.equal(await app.ended, 0);
});

// Electron reads certificates more strictly than Node.js, so only the real app shows whether it accepts the one that a server makes.
test('it connects to a server with its own certificate', { timeout: 120_000, skip: skipReal }, async () => {
  const s = await ownServer();
  const app = await startApp(unzipped());
  const made = await app.call('connections/add', { address: s.link(), name: 'Panel' });
  assert.ok(made.id, JSON.stringify(made));
  assert.deepEqual((await app.call('connections')).map((c) => [c.address, c.status]), [[s.address, 'ok']]);
  await app.call('quit', {});
  assert.equal(await app.ended, 0);
});
