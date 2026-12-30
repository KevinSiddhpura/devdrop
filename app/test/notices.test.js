// What DevDrop tells you about while its window isn't in front.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { Connections } from '../src/connections/connections.js';
import { Desktop } from '../src/desktop.js';
import { FULL, realBackend, SESSION, skipReal, startService, tempDir, vault } from './helpers/harness.js';

async function start() {
  const { address } = await realBackend();
  const dataDir = tempDir();
  const said = [];
  const desktop = new Desktop(dataDir, { shell: 5 });
  const make = async () => {
    const service = await startService({ dataDir, desktop, connections: new Connections({ dataDir, vault: vault(dataDir) }), window: { say: (what) => said.push(what) } });
    const ok = async (name, body) => { const r = await service.call(name, body); assert.equal(r.status, 200, `${name}: ${JSON.stringify(r.body)}`); return r.body; };
    return { ...service, ok };
  };
  const service = await make();
  const { id } = await service.ok('connections/add', { address, secret: FULL });
  const put = (name, body) => fetch(`${address}/api/content?path=${encodeURIComponent(name)}&conflict=replace`, { method: 'PUT', headers: { Authorization: `Bearer ${FULL}` }, body });
  return { ...service, address, id, said, desktop, dataDir, put, make };
}
const here = (address, url) => address + new URL(url).pathname;

test('an opened link and files that arrive are told about, once', { skip: skipReal }, async () => {
  const { notices, ok, id, said, put, address, desktop, dataDir, make } = await start();
  await put('Offer.txt', 'hello');
  await ok('files/folder', { id, path: 'Inbox' });
  const page = await ok('shares/add', { id, paths: ['Offer.txt'], name: 'For Acme' });
  await notices.look();
  assert.deepEqual(said, [], 'what was there before is no news');
  const inbox = await ok('shares/ask', { id, path: 'Inbox', name: 'Your photos' });
  await fetch(here(address, page.url));
  await notices.look();
  await notices.look();
  assert.deepEqual(said.splice(0), [{ title: 'Your link was opened', text: 'For Acme', to: 'shared' }]);

  const to = here(address, inbox.url);
  const cookie = (await fetch(to)).headers.get('set-cookie').split(';')[0];
  for (const name of ['a.jpg', 'b.jpg']) assert.equal((await fetch(`${to}/put?name=${name}`, { method: 'PUT', body: 'x', headers: { cookie } })).status, 201);
  // DevDrop was closed meanwhile.
  const next = await make();
  await next.ok('connections/check', {});
  await next.notices.look();
  assert.deepEqual(said.splice(0), [{ title: '2 files arrived', text: 'Your photos', to: 'shared' }]);
  assert.ok(!/Offer|Acme|photos/.test(fs.readFileSync(path.join(dataDir, 'notices.json'), 'utf8')), 'no names of pages are kept');

  desktop.change({ links: false });
  await fetch(here(address, page.url));
  await next.notices.look();
  desktop.change({ links: true });
  await next.notices.look();
  assert.deepEqual(said, [], 'nothing while it\'s off, and nothing late');
});

test('only what took long is told about, and only while that is on', { skip: skipReal }, async () => {
  const { ok, said, desktop } = await start();
  await ok('finished', { done: 3, failed: 0, took: 4000 });
  assert.deepEqual(said, []);
  await ok('finished', { done: 1, failed: 0, took: 40_000 });
  await ok('finished', { done: 2, failed: 1, took: 40_000 });
  assert.deepEqual(said.splice(0).map((s) => [s.title, s.quiet]), [['1 file is through', true], ['1 file didn\'t come through', true]]);
  desktop.change({ transfers: false });
  await ok('finished', { done: 1, failed: 0, took: 40_000 });
  assert.deepEqual(said, []);
});

test('older versions and dragged files come from the server', { skip: skipReal }, async () => {
  const { ok, url, ask, id, put } = await start();
  await put('મોંગો & co.txt', 'one');
  await put('મોંગો & co.txt', 'two two');
  const { items } = await ok('files/versions', { id, path: 'મોંગો & co.txt' });
  assert.equal(await (await ask('api/files/open', { body: { id, path: 'મોંગો & co.txt', old: items[0].id } })).text(), 'one');
  await ok('files/use-version', { id, path: 'મોંગો & co.txt', old: items[0].id });
  const drag = `${url}/drag?${new URLSearchParams({ id, path: 'મોંગો & co.txt' })}`;
  const got = await fetch(drag, { headers: { cookie: `devdrop-session=${SESSION}` } });
  assert.deepEqual([await got.text(), got.headers.get('content-disposition'), got.headers.get('content-type')], ['one', 'attachment', 'application/octet-stream']);
  assert.equal((await fetch(drag)).status, 403);
  assert.equal((await fetch(`${drag}x`, { headers: { cookie: `devdrop-session=${SESSION}` } })).status, 502);
});
