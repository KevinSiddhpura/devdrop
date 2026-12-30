// Google Drive and OneDrive, against the pretend ones in helpers/clouds.js.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { Writable } from 'node:stream';
import { test } from 'node:test';
import { Connections } from '../src/connections/connections.js';
import { readClients, writeClients } from '../src/connections/clouds/clients.js';
import { signIn } from '../src/connections/clouds/sign-in.js';
import { service as GOOGLE } from '../src/connections/clouds/google-drive.js';
import { allow, begin, drive, failNext, now, put } from './helpers/clouds.js';
import { SESSION, startService, tempDir, vault, waitFor } from './helpers/harness.js';

begin();
const KINDS = ['google', 'onedrive'];
let people = 0;
const person = (name = 'person') => `${name}${++people}@example.com`;
/** The browser, coming back from the page of Google or Microsoft. */
const visit = ({ back, host }) => new Promise((ok, no) => { http.get(back, { headers: { host } }, (res) => { let text = ''; res.on('data', (d) => { text += d; }).on('end', () => ok({ status: res.statusCode, text })); }).on('error', no); });

async function start() {
  const [dataDir, downloads] = [tempDir(), path.join(tempDir(), 'downloads')];
  const connections = new Connections({ dataDir, vault: vault(dataDir) });
  const service = await startService({ dataDir, connections, downloads });
  const ok = async (name, body) => { const r = await service.call(name, body); assert.equal(r.status, 200, `${name}: ${JSON.stringify(r.body)}`); return r.body; };
  const wrong = async (name, body) => { const r = await service.call(name, body); assert.equal(r.status, 400, name); return r.body; };
  const signInAs = async (user, body, more) => { const { key, url } = await ok('connections/sign-in', body); const over = service.call('connections/sign-in/wait', { key }); const seen = await visit(await allow(url, user, more)); return { ...(await over), seen, url }; };
  const connect = async (kind, user, more) => { const { body, status } = await signInAs(user, { kind, ...more }); assert.equal(status, 200, JSON.stringify(body)); return body.id; };
  const send = async (id, at, body, more = {}) => { const res = await fetch(`${service.url}/api/transfers/upload?${new URLSearchParams({ key: randomUUID(), id, path: at, ...more })}`, { method: 'PUT', body, headers: { 'x-devdrop': '1', Authorization: `Bearer ${SESSION}` } }); return { status: res.status, body: await res.json() }; };
  const open = async (id, at) => { const res = await service.ask('api/files/open', { body: { id, path: at } }); return { version: res.headers.get('x-version'), body: Buffer.from(await res.arrayBuffer()) }; };
  const names = async (id, at = '') => (await ok('files/list', { id, path: at })).items.map((i) => i.name).sort();
  const finished = (n) => waitFor(async () => { const all = await ok('transfers'); return all.length >= n && all.every((t) => !['waiting', 'running'].includes(t.state)) && all; }, 'the transfers');
  return { ...service, dataDir, downloads, connections, ok, wrong, signInAs, connect, send, open, names, finished };
}
const everything = (dir) => fs.readdirSync(dir).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');

test('several accounts of both are connected side by side, and no sign-in is in a file or on the page', async () => {
  const app = await start();
  const [a, b, c] = [person('home'), person('work'), person('home')];
  assert.deepEqual(await app.ok('connections/kinds'), { server: true, google: true, onedrive: true });
  await app.connect('google', a, { group: 'Home' });
  await app.connect('google', b, { name: 'Work files' });
  await app.connect('onedrive', a);
  await app.connect('onedrive', c);
  const list = await app.ok('connections');
  assert.deepEqual(list.map((x) => [x.kind, x.name, x.account, x.group, x.status]), [['google', a, a, 'Home', 'ok'], ['google', 'Work files', b, '', 'ok'], ['onedrive', `${a}, OneDrive`, a, '', 'ok'], ['onedrive', c, c, '', 'ok']]);
  for (const text of [everything(app.dataDir), JSON.stringify(list)]) for (const secret of [...now.refresh.keys(), ...now.access.keys()]) assert.ok(!text.includes(secret));
  // Signing in once more renews the one that's there.
  const again = await app.signInAs(a, { kind: 'google', name: 'Other' });
  assert.deepEqual([again.body.again, (await app.ok('connections')).length], [true, 4]);
  // Also after a restart.
  const next = new Connections({ dataDir: app.dataDir, vault: vault(app.dataDir) });
  await next.checkAll();
  assert.deepEqual(next.list().map((x) => x.status), ['ok', 'ok', 'ok', 'ok']);
  await next.edit({ id: list[1].id, name: 'Office', address: 'https://evil.example', secret: 'x' });
  assert.deepEqual([next.list()[1].name, next.list()[1].account], ['Office', b]);
});

test('a sign-in only counts for whoever started it', async () => {
  const app = await start();
  const user = person();
  const { key, url } = await app.ok('connections/sign-in', { kind: 'google' });
  const q = new URL(url).searchParams;
  assert.equal(new URL(url).origin, 'https://accounts.google.com');
  assert.deepEqual([q.get('code_challenge_method'), /^http:\/\/127\.0\.0\.1:\d+$/.test(q.get('redirect_uri')), url.includes('secret')], ['S256', true, false]);
  const given = await allow(url, user);
  // Something else on this computer guesses, or comes from another website.
  for (const [back, host] of [[given.back.replace(/state=[^&]+/, 'state=guess'), given.host], [given.back.replace(/state=[^&]+&/, ''), given.host], [given.back, 'evil.example']]) assert.equal((await visit({ back, host })).status, 404);
  assert.equal((await visit(given)).status, 200);
  assert.ok((await app.ok('connections/sign-in/wait', { key })).id);
  await assert.rejects(visit(given), 'the address is gone afterwards');
  assert.match((await app.wrong('connections/sign-in/wait', { key })).title, /is over/);
  // A code that was seen on the way is useless without what only DevDrop knows.
  const other = await app.ok('connections/sign-in', { kind: 'google' });
  const stolen = await allow(url, user);
  const mixed = new URL(stolen.back); mixed.searchParams.set('state', new URL(other.url).searchParams.get('state')); mixed.port = new URL(new URL(other.url).searchParams.get('redirect_uri')).port;
  const over = app.wrong('connections/sign-in/wait', { key: other.key });
  assert.equal((await visit({ back: mixed.href, host: mixed.host })).status, 400);
  assert.ok((await over).title);
  assert.equal((await app.ok('connections')).length, 1);
});

test('saying no, cancelling, too little access and waiting too long leave nothing behind', async () => {
  const app = await start();
  const user = person();
  assert.match((await app.signInAs(user, { kind: 'google' }, { error: 'access_denied' })).body.title, /wasn't connected/);
  const less = await app.signInAs(user, { kind: 'google' }, { scope: 'openid email' });
  assert.match(less.body.title, /wasn't allowed/);
  assert.match(less.seen.text, /wasn&#39;t allowed|wasn't allowed/);
  const { key } = await app.ok('connections/sign-in', { kind: 'onedrive' });
  const over = app.wrong('connections/sign-in/wait', { key });
  await app.ok('connections/sign-in/cancel', { key });
  assert.match((await over).title, /cancelled/);
  await assert.rejects((await signIn(GOOGLE, { finish: () => {}, signal: new AbortController().signal, lifetime: 20 })).done, { title: /took too long/ });
  assert.deepEqual([await app.ok('connections'), fs.existsSync(path.join(app.dataDir, 'sign-ins.json'))], [[], false]);
});

for (const kind of KINDS) test(`every action works on ${kind}`, async () => {
  const app = await start();
  const user = person();
  const id = await app.connect(kind, user);
  assert.equal((await app.ok('files/folder', { id, path: 'Photos' })).path, 'Photos');
  assert.equal((await app.wrong('files/folder', { id, path: 'Photos' })).code, 'exists');
  await app.ok('files/folder', { id, path: 'Photos/It\'s 100% #1 & મોંગો' });
  const deep = 'Photos/It\'s 100% #1 & મોંગો';
  assert.equal((await app.send(id, `${deep}/a.txt`, 'one')).body.path, `${deep}/a.txt`);
  assert.equal((await app.send(id, `${deep}/a.txt`, 'x')).body.code, 'exists');
  const kept = (await app.send(id, `${deep}/a.txt`, 'two', { conflict: 'keep' })).body;
  assert.notEqual(kept.name, 'a.txt');
  assert.equal((await app.send(id, 'empty.txt', '')).status, 200);
  assert.equal((await app.send(id, 'empty.txt', '', { conflict: 'replace' })).body.bytes, 0);
  // Editing: only the one that was opened is saved over.
  const first = await app.open(id, `${deep}/a.txt`);
  assert.equal(String(first.body), 'one');
  const saved = await app.send(id, `${deep}/a.txt`, 'changed', { conflict: 'replace', version: first.version });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal((await app.open(id, `${deep}/a.txt`)).version, saved.body.version);
  assert.equal((await app.send(id, `${deep}/a.txt`, 'lost?', { conflict: 'replace', version: first.version })).body.code, 'changed');
  assert.equal((await app.send(id, 'gone.txt', 'x', { conflict: 'replace', version: first.version })).body.code, 'changed');
  assert.equal((await app.send(id, 'Photos', 'x', { conflict: 'replace' })).body.code, 'folder_exists');
  // Moving and renaming.
  await app.ok('files/move', { id, from: `${deep}/a.txt`, into: 'b.txt' });
  assert.deepEqual(await app.names(id), ['Photos', 'b.txt', 'empty.txt']);
  assert.equal((await app.wrong('files/move', { id, from: 'b.txt', into: 'empty.txt' })).code, 'exists');
  assert.equal((await app.wrong('files/move', { id, from: 'Photos', into: 'Photos/x' })).code, 'into_itself');
  await app.ok('files/move', { id, from: 'Photos', into: 'Pictures' });
  assert.deepEqual(await app.names(id, deep.replace('Photos', 'Pictures')), [kept.name]);
  assert.equal((await app.wrong('files/list', { id, path: 'Photos' })).code, 'not_found');
  assert.deepEqual((await app.ok('files/search', { id, text: 'A' })).items.map((i) => i.path), [`Pictures/It's 100% #1 & મોંગો/${kept.name}`]);
  assert.deepEqual((await app.ok('files/recent', { id })).items.map((i) => i.path).sort(), kind === 'google' ? [`${deep.replace('Photos', 'Pictures')}/${kept.name}`, 'b.txt', 'empty.txt'] : ['b.txt', 'empty.txt'], 'OneDrive is only looked at near the top');
  await app.ok('files/remove', { id, path: 'b.txt' });
  assert.equal((await app.wrong('files/remove', { id, path: 'b.txt' })).code, 'not_found');
  assert.equal((await app.wrong('files/remove', { id, path: '' })).code, 'bad_name');
  assert.deepEqual(await app.names(id), ['Pictures', 'empty.txt']);
  // Long lists come in pages.
  for (let n = 0; n < 7; n++) put(user, { name: `${n}.txt` });
  assert.equal((await app.names(id)).length, 9);
  // Whole folders.
  await app.ok('transfers/clear', {});
  await app.ok('transfers/download', { id, items: [{ path: 'Pictures', type: 'folder' }, { path: 'empty.txt', type: 'file', bytes: 0 }] });
  assert.deepEqual((await app.finished(2)).map((t) => t.state), ['done', 'done']);
  assert.equal(fs.readFileSync(path.join(app.downloads, 'Pictures', 'It\'s 100% #1 & મોંગો', kept.name), 'utf8'), 'two');
  for (const { url, headers } of now.calls) if (headers.has('authorization')) assert.ok(['https://www.googleapis.com', 'https://graph.microsoft.com'].includes(url.origin));
});

for (const kind of KINDS) test(`large files on ${kind} go on where the line broke`, async () => {
  const app = await start();
  const user = person();
  const id = await app.connect(kind, user);
  const body = randomBytes(12_000_000);
  now.keeps = 1_310_720; // Of the first part, only some arrives.
  failNext({ match: /PUT https:\/\/upload/, broken: true }, { match: /PUT https:\/\/upload/, status: 503 });
  const { status, body: made } = await app.send(id, 'big.bin', body);
  assert.equal(status, 200, JSON.stringify(made));
  assert.ok([...drive(user).values()].find((f) => f.name === 'big.bin').body.equals(body));
  assert.equal((await app.ok('transfers'))[0].done, body.length);
  assert.equal(now.sessions.size, 0);
  // Down again. A download that breaks asks only for the rest.
  let began = 0;
  const parts = [];
  const sink = () => new Writable({ write(p, _, next) { parts.push(p); next(); } });
  const version = await app.connections.use(id, async (k, to) => { let v; await k.download(to, { path: 'big.bin', sink, onStart: (a) => { v = a.version; } }); return v; });
  assert.ok(Buffer.concat(parts).equals(body));
  parts.length = 0;
  assert.equal(await app.connections.use(id, (k, to) => k.download(to, { path: 'big.bin', from: 11_000_000, version, sink, onStart: (a) => { began = a.start; } })), body.length);
  assert.deepEqual([began, Buffer.concat(parts).equals(body.subarray(began))], [11_000_000, true]);
  await app.connections.use(id, (k, to) => k.download(to, { path: 'big.bin', from: 11_000_000, version: 'another', sink, onStart: (a) => { began = a.start; } }));
  assert.equal(began, 0, 'a file that changed starts again');
  // The service stops the upload for good.
  failNext({ match: /PUT https:\/\/upload/, status: 404 });
  assert.equal((await app.send(id, 'other.bin', body)).body.code, 'lost');
  failNext({ match: /POST/, status: 403, body: { error: { errors: [{ reason: 'storageQuotaExceeded' }] } } });
  assert.equal((await app.send(id, 'other.bin', body)).body.code, 'disk_full');
  assert.equal(now.next.length, 0, 'everything that was meant to go wrong did');
});

for (const kind of KINDS) test(`small pictures come from ${kind}, and none is no error`, async () => {
  const app = await start();
  const user = person();
  const id = await app.connect(kind, user);
  put(user, { name: 'beach.jpg', body: 'small', picture: true });
  put(user, { name: 'notes.txt', body: 'x' });
  put(user, { name: 'huge.jpg', body: Buffer.alloc(4 * 1024 * 1024), picture: true });
  const look = (at) => app.ask('api/files/thumbnail', { body: { id, path: at } });
  const res = await look('beach.jpg');
  assert.deepEqual([res.status, res.headers.get('content-type').split(';')[0], await res.text()], [200, 'application/octet-stream', 'small']);
  for (const none of ['notes.txt', 'huge.jpg', 'gone.jpg']) { const r = await look(none); assert.deepEqual([r.status, await r.json()], [200, {}], none); }
});

test('an upload that is cancelled gives back its space', async () => {
  const app = await start();
  const user = person();
  const id = await app.connect('google', user);
  const key = randomUUID();
  const req = http.request(`${app.url}/api/transfers/upload?${new URLSearchParams({ key, id, path: 'half.bin' })}`, { method: 'PUT', headers: { 'x-devdrop': '1', Authorization: `Bearer ${SESSION}`, 'Content-Length': 20_000_000 } });
  req.on('error', () => {});
  req.write(Buffer.alloc(6_000_000));
  await waitFor(() => now.sessions.size === 1 && [...now.sessions.values()][0].body.length > 0, 'the first part');
  req.destroy();
  await waitFor(async () => now.sessions.size === 0 && (await app.ok('transfers'))[0].state === 'cancelled', 'it to stop');
  assert.deepEqual(await app.names(id), []);
});

test('older versions are listed, opened, downloaded and put back', async () => {
  for (const kind of KINDS) {
    const app = await start();
    const id = await app.connect(kind, person());
    for (const text of ['one', 'two two', 'three']) assert.equal((await app.send(id, 'My letter.txt', text, { conflict: 'replace' })).status, 200);
    const { items } = await app.ok('files/versions', { id, path: 'My letter.txt' });
    assert.deepEqual(items.map((v) => v.bytes), [7, 3], `${kind}: the newest first, without the one that's there now`);
    const first = items[1].id;
    assert.equal(await (await app.ask('api/files/open', { body: { id, path: 'My letter.txt', old: first } })).text(), 'one');
    await app.ok('transfers/download', { id, items: [{ path: 'My letter.txt', bytes: 3, saveAs: 'My letter (before).txt', old: first }] });
    assert.equal((await app.finished(1)).find((t) => t.kind === 'download').state, 'done');
    assert.equal(fs.readFileSync(path.join(app.downloads, 'My letter (before).txt'), 'utf8'), 'one');
    await app.ok('files/use-version', { id, path: 'My letter.txt', old: first });
    assert.equal(String((await app.open(id, 'My letter.txt')).body), 'one');
    assert.equal((await app.ok('files/versions', { id, path: 'My letter.txt' })).items.length, 3, 'nothing is lost by it');
    await app.wrong('files/use-version', { id, path: 'My letter.txt' });
    await app.wrong('files/use-version', { id, path: 'My letter.txt', old: 'other' });
  }
});

test('equal names, slashes, Google\'s own documents and shortcuts in Google Drive', async () => {
  const app = await start();
  const user = person();
  const id = await app.connect('google', user);
  const [one, two] = [put(user, { name: 'same.txt', body: 'first' }), put(user, { name: 'same.txt', body: 'second' })];
  put(user, { name: '1/2 done.txt', body: 'slash' });
  const folder = put(user, { name: 'Folder', folder: true });
  put(user, { name: 'Budget', type: 'application/vnd.google-apps.spreadsheet', parent: folder.id });
  put(user, { name: 'Form', type: 'application/vnd.google-apps.form' });
  put(user, { name: 'Back', type: 'application/vnd.google-apps.shortcut', target: folder, parent: folder.id });
  assert.deepEqual(await app.names(id), ['1\u22152 done.txt', 'Folder', 'Form', 'same (2).txt', 'same.txt']);
  assert.equal(String((await app.open(id, 'same (2).txt')).body), 'second');
  assert.equal(String((await app.open(id, '1\u22152 done.txt')).body), 'slash');
  // Moving keeps the real name, and each action reaches the one that was meant.
  await app.ok('files/move', { id, from: 'same (2).txt', into: 'Folder/same (2).txt' });
  assert.deepEqual([two.name, two.parent, one.parent], ['same.txt', folder.id, 'ROOT']);
  await app.ok('files/move', { id, from: '1\u22152 done.txt', into: 'Folder/1\u22152 done.txt' });
  assert.ok([...drive(user).values()].some((f) => f.name === '1/2 done.txt' && f.parent === folder.id));
  // What somebody renamed or replaced elsewhere is never mistaken for something else.
  await app.names(id);
  one.name = 'renamed.txt';
  const three = put(user, { name: 'same.txt', body: 'third' });
  await app.ok('files/remove', { id, path: 'same.txt' });
  assert.deepEqual([one.trashed, three.trashed], [true, undefined], 'the one on the page is the one that goes');
  assert.equal(String((await app.open(id, 'same.txt')).body), 'third');
  // Documents of Google itself.
  const { items } = await app.ok('files/list', { id, path: 'Folder' });
  const budget = items.find((i) => i.name === 'Budget');
  assert.deepEqual([budget.online, budget.saveAs, budget.version], [true, 'Budget.xlsx', null]);
  assert.match((await app.send(id, 'Folder/Budget', 'x', { conflict: 'replace' })).body.title, /can't be replaced/);
  await app.ok('transfers/clear', {});
  await app.ok('transfers/download', { id, items: [{ path: 'Folder', type: 'folder' }, { path: 'Form', type: 'file' }] });
  const all = await app.finished(4);
  assert.deepEqual(all.filter((t) => t.state === 'failed').map((t) => [t.name, t.problem.title]), [['Form', 'This can\'t be downloaded']]);
  assert.match(fs.readFileSync(path.join(app.downloads, 'Folder', 'Budget.xlsx'), 'utf8'), /spreadsheetml/);
  assert.equal(fs.existsSync(path.join(app.downloads, 'Folder', 'Back')), false, 'a shortcut that leads back isn\'t followed');
  assert.equal((await app.ok('files/list', { id, path: 'Folder/Back' })).items.length, 4);
});

test('files are copied from one cloud to another, also Google\'s own documents and names that only Google takes', async () => {
  const app = await start();
  const user = person();
  const [from, to] = [await app.connect('google', user), await app.connect('onedrive', person())];
  const folder = put(user, { name: 'Folder', folder: true });
  put(user, { name: 'Budget', type: 'application/vnd.google-apps.spreadsheet', parent: folder.id });
  put(user, { name: 'what: now?.txt', body: 'text', parent: folder.id });
  put(user, { name: 'Back', type: 'application/vnd.google-apps.shortcut', target: folder, parent: folder.id });
  await app.ok('transfers/copy', { id: from, items: [{ path: 'Folder', type: 'folder' }], to });
  const all = await app.finished(2);
  assert.deepEqual(all.map((t) => t.state), ['done', 'done'], JSON.stringify(all));
  assert.deepEqual(await app.names(to, 'Folder'), ['Budget.xlsx', 'what_ now_.txt']);
  assert.equal(String((await app.open(to, 'Folder/what_ now_.txt')).body), 'text');
  assert.match(String((await app.open(to, 'Folder/Budget.xlsx')).body), /spreadsheetml/);
  // And back, where the folder is there already.
  await app.ok('transfers/clear', {});
  await app.ok('transfers/copy', { id: to, items: [{ path: 'Folder', type: 'folder' }], to: from, conflict: 'keep' });
  await app.finished(2);
  assert.deepEqual(await app.names(from), ['Folder', 'Folder (1)']);
  assert.deepEqual(await app.names(from, 'Folder (1)'), ['Budget.xlsx', 'what_ now_.txt']);
});

test('a document of Google comes as a PDF for looking at it', async () => {
  const app = await start();
  const user = person();
  const id = await app.connect('google', user);
  put(user, { name: 'Plan', type: 'application/vnd.google-apps.document' });
  const res = await app.ask('api/files/open', { body: { id, path: 'Plan', preview: true } });
  assert.equal(await res.text(), 'exported as application/pdf');
});

test('the trash of Google Drive can be used, and OneDrive says where its own is', async () => {
  const app = await start();
  const user = person();
  const id = await app.connect('google', user);
  put(user, { name: 'a.txt' }); put(user, { name: 'b.txt' });
  for (const p of ['a.txt', 'b.txt']) await app.ok('files/remove', { id, path: p });
  const { days, items } = await app.ok('files/trash', { id });
  assert.deepEqual([days, items.map((i) => i.name)], [30, ['a.txt', 'b.txt']]);
  await app.ok('files/restore', { id, item: items[0].id });
  assert.deepEqual(await app.names(id), ['a.txt']);
  await app.ok('files/purge', { id, all: true });
  assert.deepEqual((await app.ok('files/trash', { id })).items, []);
  const one = await app.connect('onedrive', person());
  assert.match((await app.wrong('files/trash', { id: one })).title, /website/);
  const [, c] = await app.ok('connections');
  assert.deepEqual([c.does.trash, c.about.web], [false, 'https://onedrive.live.com/']);
});

test('OneDrive refuses paths that lead elsewhere, and shows shared folders as something online', async () => {
  const app = await start();
  const user = person('work');
  const id = await app.connect('onedrive', user);
  const asked = now.calls.length;
  for (const p of ['../../me', 'a/../b', './x']) assert.equal((await app.wrong('files/list', { id, path: p })).code, 'bad_name');
  assert.equal(now.calls.length, asked);
  assert.equal((await app.wrong('files/folder', { id, path: 'a:b' })).code, 'bad_name');
  put(user, { name: 'From somebody', folder: true, shared: true });
  assert.deepEqual((await app.ok('files/list', { id, path: '' })).items.map((i) => [i.type, i.online]), [['file', true]]);
  const folder = put(user, { name: 'In 50% here', folder: true });
  put(user, { name: 'found.txt', parent: folder.id });
  assert.deepEqual((await app.ok('files/search', { id, text: 'found' })).items.map((i) => i.path), ['In 50% here/found.txt'], 'work accounts don\'t say where something is');
});

test('a sign-in that ran out is renewed once for everybody, and one that was taken away asks for a new one', async () => {
  const app = await start();
  for (const kind of KINDS) {
    const user = person();
    const id = await app.connect(kind, user);
    now.access.clear();
    const before = now.calls.length;
    await Promise.all([1, 2, 3, 4].map(() => app.ok('files/list', { id, path: '' })));
    assert.equal(now.calls.slice(before).filter((c) => c.body instanceof URLSearchParams).length, 1);
    // The newest one is what's kept.
    const next = new Connections({ dataDir: app.dataDir, vault: vault(app.dataDir) });
    await next.check(id);
    assert.equal(next.list().find((c) => c.id === id).status, 'ok');
    now.access.clear(); now.refresh.clear();
    assert.equal((await app.wrong('files/list', { id, path: '' })).code, 'token');
    const c = (await app.ok('connections')).find((x) => x.id === id);
    assert.deepEqual([c.status, /Sign in/.test(c.problem.title)], ['locked', true]);
    assert.match((await app.signInAs(person(), { id })).body.title, /another account/);
    const back = await app.signInAs(user, { id });
    assert.equal(back.body.id, id, JSON.stringify(back.body));
    assert.deepEqual(await app.names(id), []);
  }
});

test('busy services are asked again, and changes aren\'t made twice', async () => {
  const app = await start();
  const user = person();
  const id = await app.connect('google', user);
  failNext({ match: /files\?/, status: 429, headers: { 'Retry-After': '0' } }, { match: /files\?/, status: 403, body: { error: { errors: [{ reason: 'userRateLimitExceeded' }] } } }, { match: /files\?/, status: 500 });
  assert.deepEqual(await app.names(id), []);
  failNext({ match: /POST/, status: 500 });
  assert.equal((await app.wrong('files/folder', { id, path: 'New' })).code, 'lost');
  assert.deepEqual(await app.names(id), []);
  failNext({ match: /files\?/, broken: true });
  assert.match((await app.wrong('files/list', { id, path: '' })).title, /can't be reached/);
});

test('removing a connection takes its access away, and nothing of it stays', async () => {
  const app = await start();
  const id = await app.connect('google', person());
  const refresh = [...now.refresh.keys()].at(-1);
  await app.ok('connections/remove', { id });
  await waitFor(() => now.revoked.includes(refresh), 'Google to be told');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(app.dataDir, 'sign-ins.json'), 'utf8')).items, {});
});

test('a copy that isn\'t registered says so, and packing fills in what is', async () => {
  const file = path.join(tempDir(), 'clients.json');
  fs.writeFileSync(file, '{"google":{"id":"","secret":""}}');
  assert.deepEqual(writeClients({ DEVDROP_GOOGLE_CLIENT_ID: ' a \n' }, file), { google: { id: 'a', secret: '' }, onedrive: { id: '' } });
  assert.equal(readClients({}, file).google.id, 'a');
  const app = await start();
  delete process.env.DEVDROP_MICROSOFT_CLIENT_ID;
  try {
    assert.equal((await app.ok('connections/kinds')).onedrive, false);
    assert.match((await app.wrong('connections/sign-in', { kind: 'onedrive' })).title, /can't connect to OneDrive yet/);
  } finally { begin(); }
  assert.match((await app.wrong('connections/sign-in', { kind: 'server' })).title, /isn't signed in/);
});
