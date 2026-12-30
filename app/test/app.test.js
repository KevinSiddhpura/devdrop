import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { COOKIE, createApp } from '../src/app.js';
import { Connections } from '../src/connections/connections.js';
import { Desktop } from '../src/desktop.js';
import { backend, SESSION, startService, tempDir, TOKEN, vault } from './helpers/harness.js';

const ROOT = path.join(import.meta.dirname, '..');

test('only the window it was started with gets an answer', async () => {
  const publicDir = tempDir();
  fs.writeFileSync(path.join(publicDir, 'index.html'), 'hello');
  const { url, ask } = await startService({ publicDir });
  fs.mkdirSync(path.join(publicDir, 'assets'));
  fs.writeFileSync(path.join(publicDir, 'assets', 'a-1.js'), '1');
  const status = async (name, headers, more) => (await fetch(`${url}/${name}`, { headers, ...more })).status;
  const cookie = `other=1; ${COOKIE}=${SESSION}`;
  assert.equal(await status('', { cookie }), 200);
  assert.equal(await status('api/connections', { cookie, 'x-devdrop': '1' }), 200);
  const kept = async (name) => (await fetch(`${url}/${name}`, { headers: { cookie } })).headers.get('cache-control');
  assert.match(await kept('assets/a-1.js'), /immutable/);
  assert.equal(await kept(''), 'no-store', 'the page itself is always asked for again');
  assert.equal((await ask('api/connections')).status, 200);
  for (const [name, headers] of [
    ['', {}], ['api/connections', { 'x-devdrop': '1' }], ['', { cookie: `${COOKIE}=wrong` }], ['', { cookie: `${COOKIE}=` }], ['', { Authorization: 'Bearer wrong' }], ['', { Authorization: 'Bearer wrong', cookie }],
    ['api/connections', { cookie }],
  ]) assert.equal(await status(name, headers), 403, JSON.stringify([name, headers]));
  assert.equal(await status('api/quit', { cookie }, { method: 'POST', body: '{}' }), 403, 'a page elsewhere can\'t press buttons');
  const { port } = new URL(url);
  for (const host of ['evil.example', `localhost:${port}`, `127.0.0.1.evil.example:${port}`]) {
    const code = await new Promise((r) => { http.get({ port, host: '127.0.0.1', path: '/', headers: { host, cookie } }, (res) => { res.resume(); r(res.statusCode); }); });
    assert.equal(code, 403, host);
  }
  assert.throws(() => createApp({ dataDir: tempDir() }), /session/);
});

test('only the files of the page are given out', async () => {
  const dir = tempDir();
  const publicDir = path.join(dir, 'public');
  fs.mkdirSync(publicDir);
  fs.writeFileSync(path.join(publicDir, 'index.html'), 'hello');
  fs.writeFileSync(path.join(dir, 'secret.txt'), 'secret');
  const { url } = await startService({ publicDir });
  const { port } = new URL(url);
  for (const name of ['/../secret.txt', '/%2e%2e/secret.txt', '/..%2fsecret.txt', '/..\\secret.txt', '//secret.txt', '/']) {
    const res = await new Promise((r) => { http.get({ port, host: '127.0.0.1', path: name, headers: { Authorization: `Bearer ${SESSION}` } }, r); });
    let text = ''; for await (const c of res) text += c;
    assert.equal(text.includes('secret'), false, name);
    if (name === '/') assert.equal(text, 'hello');
    assert.match(res.headers['content-security-policy'], /default-src 'none'/);
  }
});

test('connections can be managed from the page', async () => {
  const s = await backend();
  const dataDir = tempDir();
  const { call } = await startService({ dataDir, connections: new Connections({ dataDir, vault: vault(dataDir) }) });
  const bad = await call('connections/add', { address: s.address, secret: 'wrong' });
  assert.equal(bad.status, 400);
  assert.match(bad.body.title, /doesn't accept/);
  const { body: { id } } = await call('connections/add', { address: s.address, secret: TOKEN, name: 'Mine' });
  assert.equal((await call('connections/check', { id })).body[0].status, 'ok');
  assert.equal((await call('connections/edit', { id, name: 'Ours' })).status, 200);
  assert.equal((await call('connections')).body[0].name, 'Ours');
  assert.equal((await call('connections/remove', { id })).status, 200);
  assert.deepEqual((await call('connections')).body, []);
  assert.equal((await call('constructor')).status, 404);
});

test('what shows other documents only reaches its own files', async () => {
  const { ask } = await startService();
  const worker = await ask('office/worker.js');
  const rules = worker.headers.get('content-security-policy');
  assert.match(rules, /default-src 'none'; .*connect-src http:\/\/127\.0\.0\.1:\d+\/office\/;/);
  assert.equal(rules.split("'unsafe-eval'").length, 2);
  assert.ok(!(await ask('api/connections')).headers.get('content-security-policy').includes("'unsafe-eval'"));
  for (const name of ['files.js', 'letters/', 'letters/..%2f..%2fwin.ini', 'letters/secret.txt', '../src/app.js', 'constructor']) assert.equal((await ask(`office/${name}`)).status, 404, name);
});

test('closing to the tray is on until it\'s turned off, and that is remembered', async () => {
  const dataDir = tempDir();
  const { call } = await startService({ dataDir, desktop: new Desktop(dataDir) });
  const usual = { tray: true, start: false, links: true, transfers: true, able: false, busy: null };
  assert.deepEqual((await call('desktop')).body, usual);
  assert.deepEqual((await call('desktop', { tray: false })).body, { ...usual, tray: false });
  assert.equal(new Desktop(dataDir).settings.tray, false);
  const told = [];
  const newer = new Desktop(dataDir, { shell: 5, onChange: (all) => told.push(all.start) });
  newer.change({ start: true, links: 'yes', able: false });
  assert.deepEqual([newer.able, newer.settings, told], [true, { tray: false, start: true, links: true, transfers: true }, [true]]);
  fs.writeFileSync(path.join(dataDir, 'desktop.json'), 'nonsense');
  assert.equal(new Desktop(dataDir).settings.tray, true, 'a damaged file means the usual setting');
});

test('data stays next to DevDrop.exe', () => {
  const home = tempDir();
  const code = `import { DATA, ROOT } from ${JSON.stringify(pathToFileURL(path.join(ROOT, 'src/paths.js')).href)}; console.log(JSON.stringify([DATA, ROOT]));`;
  const { stdout } = spawnSync(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, DEVDROP_HOME: home }, encoding: 'utf8' });
  assert.deepEqual(JSON.parse(stdout), [path.join(home, 'data'), ROOT]);
});
