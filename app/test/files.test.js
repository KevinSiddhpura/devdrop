// Everything that can be done with files, against the real backend. It needs "npm ci" in the main folder.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { after, test } from 'node:test';
import { Connections } from '../src/connections/connections.js';
import { freePlace, safeName } from '../src/files/names.js';
import { Transfers } from '../src/files/transfers.js';
import { FULL, listen, realBackend, SESSION, skipReal, startService, tempDir, TOKEN, backend, vault, waitFor } from './helpers/harness.js';

async function start(servers = 1, options = {}) {
  const dataDir = tempDir();
  const downloads = path.join(tempDir(), 'downloads');
  const connections = new Connections({ dataDir, vault: vault(dataDir) });
  const service = await startService({ dataDir, connections, downloads, ...options });
  const all = [];
  for (let i = 0; i < servers; i++) { const real = await realBackend(options.settings); all.push({ ...real, id: await connections.add({ address: real.address, secret: FULL, name: `Server ${i}` }) }); }
  const ok = async (name, body) => { const r = await service.call(name, body); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };
  return { ...service, ok, downloads, connections, servers: all, dataDir };
}
const put = async (app, id, at, body, more = {}) => {
  const res = await fetch(`${app.url}/api/transfers/upload?${new URLSearchParams({ key: randomUUID(), id, path: at, ...more })}`, { method: 'PUT', body, headers: { 'x-devdrop': '1', Authorization: `Bearer ${SESSION}` } });
  return { status: res.status, body: await res.json() };
};
const names = async (app, id, at = '') => (await app.ok('files/list', { id, path: at })).items.map((i) => i.name).sort();
const finished = (app, n = 1) => waitFor(async () => { const all = await app.ok('transfers'); return all.length >= n && all.every((t) => !['waiting', 'running'].includes(t.state)) && all; }, 'the transfers', 20_000);

test('every action works on two servers at once, and neither sees the other', { skip: skipReal }, async () => {
  const app = await start(2);
  await Promise.all(app.servers.map(async ({ id, files }, n) => {
    const text = `from ${n}`;
    await app.ok('files/folder', { id, path: 'Photos' });
    assert.equal((await put(app, id, 'Photos/a.txt', text)).body.name, 'a.txt');
    assert.equal((await put(app, id, 'Photos/a.txt', 'x')).body.code, 'exists');
    assert.equal((await put(app, id, 'Photos/a.txt', 'x', { conflict: 'keep' })).body.name, 'a(1).txt');
    assert.equal(fs.readFileSync(path.join(files, 'Photos/a.txt'), 'utf8'), text);
    await app.ok('files/move', { id, from: 'Photos/a.txt', into: 'b.txt' });
    assert.deepEqual((await app.ok('files/search', { id, text: 'B.T' })).items.map((i) => i.path), ['b.txt']);
    assert.equal((await put(app, id, 'b.txt', 'new', { conflict: 'replace' })).status, 200);
    const opened = await app.ask('api/files/open', { body: { id, path: 'b.txt' } });
    assert.equal(await opened.text(), 'new');
    const version = opened.headers.get('x-version');
    assert.equal((await put(app, id, 'b.txt', 'newer', { conflict: 'replace', version, quiet: 1 })).status, 200);
    assert.equal((await put(app, id, 'b.txt', 'lost?', { conflict: 'replace', version, quiet: 1 })).body.code, 'changed');
    await app.ok('files/remove', { id, path: 'Photos' });
    assert.deepEqual(await names(app, id), ['b.txt']);
    const { items } = await app.ok('files/trash', { id });
    assert.deepEqual(items.map((i) => i.name).sort(), ['Photos', 'b.txt', 'b.txt']);
    await app.ok('files/restore', { id, item: items.find((i) => i.name === 'Photos').id });
    assert.deepEqual(await names(app, id, 'Photos'), ['a(1).txt']);
    assert.equal((await app.call('files/purge', { id })).status, 400, 'emptying has to be asked for');
    await app.ok('files/purge', { id, all: true });
    assert.deepEqual((await app.ok('files/trash', { id })).items, []);
  }));
  assert.equal((await app.ok('transfers')).filter((t) => t.name === 'b.txt').length, 2, 'saving in the editor isn\'t in the list');
  assert.equal((await app.call('files/list', { id: 'nobody' })).status, 400);
});

test('files and whole folders are downloaded, and never on top of something', { skip: skipReal }, async () => {
  const app = await start();
  const [{ id }] = app.servers;
  const large = randomBytes(9_000_000);
  await put(app, id, 'large.bin', large);
  await put(app, id, 'empty.txt', '');
  await app.ok('files/folder', { id, path: 'Trip' });
  await app.ok('files/folder', { id, path: 'Trip/Day 1' });
  await put(app, id, 'Trip/Day 1/c.txt', 'c');
  fs.mkdirSync(app.downloads); fs.writeFileSync(path.join(app.downloads, 'large.bin'), 'mine');
  await app.ok('transfers/clear', {});
  await app.ok('transfers/download', { id, items: [{ path: 'large.bin', type: 'file', bytes: large.length }, { path: 'large.bin', type: 'file' }, { path: 'empty.txt', type: 'file', bytes: 0 }, { path: 'Trip', type: 'folder' }] });
  const all = await finished(app, 4);
  assert.deepEqual(all.map((t) => t.state), ['done', 'done', 'done', 'done']);
  const read = (name) => fs.readFileSync(path.join(app.downloads, name));
  assert.equal(read('large.bin').toString(), 'mine');
  assert.ok(read('large (1).bin').equals(large) && read('large (2).bin').equals(large));
  assert.equal(read('empty.txt').length, 0);
  assert.equal(read('Trip/Day 1/c.txt').toString(), 'c');
  assert.ok(!fs.readdirSync(app.downloads, { recursive: true }).some((f) => f.endsWith('.part')));
});

test('files and folders are copied to another server, and names that are taken are respected', { skip: skipReal }, async () => {
  const app = await start(2);
  const [a, b] = app.servers;
  const large = randomBytes(9_000_000);
  await put(app, a.id, 'large.bin', large);
  await put(app, a.id, 'empty.txt', '');
  await app.ok('files/folder', { id: a.id, path: 'Trip' });
  await app.ok('files/folder', { id: a.id, path: 'Trip/Day 1' });
  await put(app, a.id, 'Trip/Day 1/c.txt', 'c');
  await app.ok('files/folder', { id: b.id, path: 'In' });
  const items = [{ path: 'large.bin', type: 'file', bytes: large.length }, { path: 'empty.txt', type: 'file', bytes: 0 }, { path: 'Trip', type: 'folder' }];
  const copy = async (more) => { await app.ok('transfers/clear', {}); await app.ok('transfers/copy', { id: a.id, items, to: b.id, into: 'In', ...more }); return finished(app, 1); };
  const read = (at, from = b) => fs.readFileSync(path.join(from.files, at));
  const all = await copy();
  assert.deepEqual(all.map((t) => [t.kind, t.state, t.id, t.done === t.size]), Array(3).fill(['copy', 'done', b.id, true]), JSON.stringify(all));
  assert.ok(read('In/large.bin').equals(large));
  assert.equal(read('In/empty.txt').length, 0);
  assert.equal(read('In/Trip/Day 1/c.txt').toString(), 'c');
  assert.ok(read('large.bin', a).equals(large), 'the first one stays');
  assert.ok(!fs.existsSync(path.join(app.dataDir, 'copying')), 'nothing stays in between');
  // Taken names.
  await put(app, a.id, 'empty.txt', 'now with text', { conflict: 'replace' });
  assert.deepEqual((await copy({ items: [items[1]] })).map((t) => [t.state, t.problem?.title]), [['failed', 'Something with this name is there already']]);
  assert.equal(read('In/empty.txt').length, 0);
  await copy({ items: [items[1]], conflict: 'replace' });
  assert.equal(read('In/empty.txt').toString(), 'now with text');
  await copy({ items: [items[1], items[2]], conflict: 'keep' });
  assert.deepEqual(await names(app, b.id, 'In'), ['Trip', 'Trip (1)', 'empty(1).txt', 'empty.txt', 'large.bin']);
  await app.ok('transfers/clear', {});
  assert.deepEqual(await app.ok('transfers/copy', { id: a.id, items, to: b.id, into: 'In', conflict: 'skip' }), []);
  // In the same connection.
  await copy({ to: a.id, into: '', items: [items[1], items[2]] });
  assert.deepEqual(await names(app, a.id), ['Trip', 'Trip (1)', 'empty(1).txt', 'empty.txt', 'large.bin']);
  assert.equal((await app.call('transfers/copy', { id: a.id, items: [items[2]], to: a.id, into: 'Trip/Day 1' })).body.title, 'A folder can\'t be copied into itself');
  assert.equal((await app.call('transfers/copy', { id: a.id, items: [], to: b.id })).status, 400);
});

test('computers can be seen and shut out, and removing a connection hands its token back', { skip: skipReal }, async () => {
  const app = await start();
  const [{ id, address, files }] = app.servers;
  const other = await app.connections.kinds.server.connect({ address, secret: FULL }, { name: 'Lost laptop' });
  const { items, current } = await app.ok('computers/list', { id });
  assert.equal(items.length, 2);
  assert.ok(!fs.readFileSync(path.join(app.dataDir, 'connections.json'), 'utf8').includes(FULL));
  assert.notEqual(await app.connections.vault.load(id, address), FULL, 'the main token isn\'t kept');
  await app.ok('computers/remove', { id, computer: items.find((c) => c.id !== current).id });
  await assert.rejects(app.connections.kinds.server.inspect({ address, secret: other.secret }), { code: 'token' });
  // Somebody shuts this one out, too.
  await app.ok('computers/remove', { id, computer: current });
  assert.equal((await app.call('files/list', { id })).body.code, 'token');
  assert.equal((await app.ok('connections'))[0].status, 'locked');
  await app.ok('connections/edit', { id, secret: FULL });
  assert.deepEqual(await names(app, id), []);
  await app.ok('connections/remove', { id });
  await waitFor(() => JSON.parse(fs.readFileSync(path.join(files, '.devdrop/devices.json'), 'utf8')).length === 0, 'the token to be handed back');
});

/** Something between the app and the server that can break the line. */
async function shaky(port) {
  const now = { cut: 0, asked: [] };
  const server = http.createServer((req, res) => {
    now.asked.push(req.headers.range ?? '');
    const out = http.request({ port, host: '127.0.0.1', method: req.method, path: req.url, headers: { ...req.headers, connection: 'close' } }, (back) => {
      res.writeHead(back.statusCode, back.headers);
      if (now.cut > 0 && req.url.startsWith('/api/content')) { now.cut--; back.once('data', (some) => { res.write(some, () => setTimeout(() => { res.destroy(); back.destroy(); }, 50)); }); } else back.pipe(res);
    });
    out.on('error', () => res.destroy());
    req.pipe(out);
  });
  const at = await listen(server);
  after(() => { server.closeAllConnections(); server.close(); });
  return { address: `http://127.0.0.1:${at}`, now };
}

test('a download goes on where the line broke, and starts again when the file changed', { skip: skipReal }, async () => {
  const real = await realBackend();
  const line = await shaky(real.port);
  const [dataDir, downloads] = [tempDir(), tempDir()];
  const links = new Connections({ dataDir, vault: vault(dataDir) });
  const id = await links.add({ address: line.address, secret: FULL });
  const body = randomBytes(3_000_000);
  fs.writeFileSync(path.join(real.files, 'big.bin'), body);
  const t = new Transfers({ links, dataDir, downloads, pause: 10 });
  const done = (state) => waitFor(() => t.list()[0].state === state, state);
  line.now.cut = 2;
  await t.download({ id, items: [{ path: 'big.bin', type: 'file', bytes: body.length }] });
  await done('done');
  assert.ok(fs.readFileSync(path.join(downloads, 'big.bin')).equals(body));
  assert.equal(line.now.asked.filter((r) => /^bytes=[1-9]/.test(r)).length, 2, 'only the rest was asked for');
  // It gives up after a while, and somebody tries again when the file is another one.
  t.clear();
  line.now.cut = 5;
  await t.download({ id, items: [{ path: 'big.bin', type: 'file' }] });
  await done('failed');
  const other = randomBytes(2_500_000);
  fs.writeFileSync(path.join(real.files, 'big.bin'), other);
  fs.utimesSync(path.join(real.files, 'big.bin'), new Date(), new Date(Date.now() + 5000));
  t.retry(t.list()[0].key);
  await done('done');
  assert.ok(fs.readFileSync(path.join(downloads, 'big (1).bin')).equals(other));
  t.stop();
});

test('cancelling leaves nothing behind on either side', { skip: skipReal }, async () => {
  const app = await start();
  const [{ id, files }] = app.servers;
  const key = randomUUID();
  const req = http.request(`${app.url}/api/transfers/upload?${new URLSearchParams({ key, id, path: 'half.bin', conflict: 'fail' })}`, { method: 'PUT', headers: { 'x-devdrop': '1', Authorization: `Bearer ${SESSION}`, 'Content-Length': 1_000_000 } });
  req.on('error', () => {});
  req.write(Buffer.alloc(1000));
  await waitFor(async () => (await app.ok('transfers')).find((t) => t.key === key)?.done === 1000 && fs.readdirSync(path.join(files, '.partial')).length === 1, 'the first part');
  assert.equal((await app.ok('desktop')).busy, 'an upload');
  req.destroy();
  await waitFor(async () => (await app.ok('transfers'))[0].state === 'cancelled' && fs.readdirSync(path.join(files, '.partial')).length === 0, 'it to stop');
  assert.deepEqual(await names(app, id), []);
  assert.equal((await app.ok('desktop')).busy, null);
  await app.ok('unsaved', { on: true });
  assert.match((await app.ok('desktop')).busy, /unsaved/);
});

test('files over the limit, bad names and a server that is gone are explained', { skip: skipReal }, async () => {
  const app = await start(1, { settings: { MAX_FILE_SIZE: '1KB' } });
  const [{ id, stop, files }] = app.servers;
  const big = await put(app, id, 'big.bin', Buffer.alloc(3_000_000));
  assert.deepEqual([big.status, big.body.code], [400, 'too_large'], JSON.stringify(big.body));
  assert.equal(fs.existsSync(path.join(files, 'big.bin')), false);
  assert.equal((await put(app, id, '../x', 'x')).body.code, 'bad_path');
  await stop();
  assert.equal((await put(app, id, 'a.txt', 'x')).body.code, 'lost');
  assert.match((await app.call('files/list', { id })).body.title, /Nothing answers/);
});

test('an older server can be connected, and says what it needs for files', async () => {
  const old = await backend();
  const dataDir = tempDir();
  const links = new Connections({ dataDir, vault: vault(dataDir) });
  const id = await links.add({ address: old.address, secret: TOKEN });
  assert.equal(await links.vault.load(id, old.address), TOKEN);
  old.now.answer = (req, res) => { res.statusCode = 404; res.end('{"error":"Not found"}'); };
  await assert.rejects(links.use(id, (kind, to) => kind.list(to, '')), { code: 'old' });
  await assert.rejects(links.use(id, (kind, to) => kind.changeLink(to, 'a.txt', { off: true })), { code: 'old', title: /too old for that/ });
  await assert.rejects(links.use(id, (kind, to) => kind.shares(to)), { code: 'old', title: /too old for that/ });
  await assert.rejects(links.use(id, (kind, to) => kind.address(to)), { code: 'old', title: /too old for that/ });
  // One that takes files, but doesn't know kinds or folders yet, would take everything. So no such link stays.
  const calls = [];
  old.now.answer = (req, res) => { calls.push(`${req.method} ${req.url}`); res.end('{"id":"abc","url":"https://files.example.com/s/x"}'); };
  assert.equal((await links.use(id, (kind, to) => kind.addRequest(to, { path: 'in', name: 'a', folders: [] }))).id, 'abc');
  for (const wish of [{ types: ['pdf'] }, { most: 5 }, { folders: [{ name: 'b' }] }]) {
    calls.length = 0;
    await assert.rejects(links.use(id, (kind, to) => kind.addRequest(to, { path: 'in', ...wish })), { code: 'old', title: /too old for that/ });
    assert.deepEqual(calls, ['POST /api/requests', 'DELETE /api/shares/abc']);
  }
});

test('a folder for downloads can only be chosen in the window, and names are made safe', async () => {
  const chosen = tempDir();
  const app = await startService({ downloads: '/usual', window: { choose: async () => chosen } });
  assert.deepEqual((await app.call('downloads')).body, { folder: '/usual' });
  assert.deepEqual((await app.call('downloads/choose', { folder: '/etc' })).body, { folder: chosen });
  assert.deepEqual((await app.call('downloads/usual', {})).body, { folder: '/usual' });
  for (const [name, safe] of [['../../a.txt', '.._.._a.txt'], ['a:b.exe', 'a_b.exe'], ['CON.txt', '_CON.txt'], ['x. . ', 'x'], ['', 'file'], ['..', 'file'], ['photo\u202egnp.exe', 'photognp.exe'], ['a\0b', 'ab']]) assert.equal(safeName(name), safe, name);
  assert.ok(Buffer.byteLength(safeName(`${'ગ'.repeat(300)}.png`)) <= 180);
  fs.writeFileSync(path.join(chosen, 'a.txt'), '');
  assert.equal(freePlace(chosen, 'a.txt', new Set([path.join(chosen, 'a (1).txt').toLowerCase()])), path.join(chosen, 'a (2).txt'));
});

test('films and music are played from any place, by an address nobody can guess', { skip: skipReal }, async () => {
  const app = await start();
  const [{ id }] = app.servers;
  const film = randomBytes(300_000);
  await put(app, id, 'a film.mp4', film);
  await put(app, id, 'page.html', '<script>alert(1)</script>');
  const get = (url, range, auth = `Bearer ${SESSION}`) => fetch(app.url + url, { headers: { ...(auth && { Authorization: auth }), ...(range && { Range: range }) } });
  const { url } = await app.ok('files/play', { id, path: 'a film.mp4' });
  const whole = await get(url, 'bytes=0-');
  assert.deepEqual([whole.status, whole.headers.get('content-type'), whole.headers.get('content-range')], [206, 'video/mp4', 'bytes 0-299999/300000']);
  assert.ok(Buffer.from(await whole.arrayBuffer()).equals(film));
  const later = await get(url, 'bytes=250000-');
  assert.deepEqual([later.status, later.headers.get('content-range'), later.headers.get('content-length')], [206, 'bytes 250000-299999/300000', '50000']);
  assert.ok(Buffer.from(await later.arrayBuffer()).equals(film.subarray(250_000)));
  assert.equal((await get(url, null, null)).status, 403);
  assert.equal((await get('/media/0000')).status, 404);
  assert.equal((await get((await app.ok('files/play', { id, path: 'page.html' })).url)).status, 404, 'only films and music');
  assert.equal((await get((await app.ok('files/play', { id, path: 'gone.mp4' })).url)).status, 502);
});
