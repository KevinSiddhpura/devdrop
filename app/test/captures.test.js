import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { isShortcut } from '../src/captures.js';
import { Connections } from '../src/connections/connections.js';
import { FULL, realBackend, SESSION, skipReal, startService, tempDir, vault } from './helpers/harness.js';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const put = (s, name, body) => fetch(`${s.url}/api/captures/${name}`, { method: 'PUT', body, headers: { 'x-devdrop': '1', Authorization: `Bearer ${SESSION}` } }).then(async (r) => ({ status: r.status, body: await r.json() }));

test('a shortcut never takes a plain letter away from other programs', () => {
  for (const good of ['', 'PrintScreen', 'F9', 'Control+PrintScreen', 'Control+Alt+V', 'Super+Shift+S', 'Shift+F5']) assert.ok(isShortcut(good), good);
  for (const bad of ['V', 'Shift+V', 'Insert', 'Control', 'Control+', 'Control+Control+V', 'Control+VV', 'Meta+V', null, 5]) assert.ok(!isShortcut(bad), String(bad));
});

test('captures are kept until they are sent, and get a link that can\'t be guessed', { skip: skipReal }, async () => {
  const told = [];
  const dataDir = tempDir();
  const s = await startService({ dataDir, connections: new Connections({ dataDir, vault: vault(dataDir) }), window: { capture: (way) => told.push(way), capturing: (about) => told.push(about) } });
  const real = await realBackend();
  const { body: { id } } = await s.call('connections/add', { address: real.address, secret: FULL, name: 'Mine' });
  // Nothing goes anywhere, and no shortcut is taken, until somebody chooses that.
  let { body: view } = await s.call('captures');
  assert.deepEqual([view.on, view.id, view.after, view.can, view.sent, view.drafts], [false, null, 'edit', true, [], []]);
  assert.equal((await put(s, 'send?kind=picture', PNG)).body.title, 'Choose where captures go first');
  assert.equal((await put(s, 'keep', Buffer.from('<script>'))).status, 400);
  const { body: { key } } = await put(s, 'keep', PNG);
  assert.match(key, /^[0-9a-f]{32}$/);
  const bytes = async (k) => { const r = await s.ask('api/captures/open', { body: { key: k } }); return r.ok ? Buffer.from(await r.arrayBuffer()) : (await r.json()).title; };
  assert.ok((await bytes(key)).equals(PNG));
  for (const odd of ['../captures', '', undefined, `${key}/../${key}`]) assert.equal(await bytes(odd), 'That picture isn\'t there any more');

  await s.call('captures/change', { id, folder: 'Pictures/Screen', after: 'send', on: true });
  assert.deepEqual([told.at(-1).after, told.at(-1).keys.area], ['send', 'Control+PrintScreen']);
  const { body: one } = await put(s, `send?${new URLSearchParams({ key, kind: 'picture' })}`, PNG);
  assert.match(one.name, /^Screenshot \d{4}-\d\d-\d\d \d\d-\d\d-\d\d [0-9a-f]{16}\.png$/);
  assert.ok(fs.readFileSync(path.join(real.files, one.path)).equals(PNG));
  const open = await fetch(one.url);
  assert.ok(Buffer.from(await open.arrayBuffer()).equals(PNG), 'the link works without a token');
  const { body: text } = await put(s, 'send?kind=text', 'નમસ્તે');
  assert.equal(fs.readFileSync(path.join(real.files, text.path), 'utf8'), 'નમસ્તે');
  ({ body: view } = await s.call('captures'));
  assert.deepEqual([view.sent.map((x) => x.path), view.drafts], [[text.path, one.path], []]);
  // Off the list, but not gone.
  ({ body: view } = await s.call('captures/forget', { item: one }));
  assert.equal(view.sent.length, 1);
  assert.ok(fs.existsSync(path.join(real.files, one.path)));
  // Without its connection, everything is looked at first again.
  await s.call('connections/remove', { id });
  ({ body: view } = await s.call('captures'));
  assert.equal(view.id, null);
  assert.equal((await s.call('captures/take', { way: 'area' })).status, 200);
  assert.equal(told.at(-1), 'area');
  assert.equal((await s.call('captures/take', { way: 'rm' })).status, 400);
});

test('shortcuts are checked, and remembered', async () => {
  const dataDir = tempDir();
  const s = await startService({ dataDir });
  assert.equal((await s.call('captures/change', { keys: { area: 'V' } })).body.title, 'That shortcut can\'t be used');
  assert.equal((await s.call('captures/change', { keys: { area: 'Control+Alt+V' } })).body.title, 'Something else here has that shortcut already');
  assert.equal((await s.call('captures/change', { keys: { area: 'F9', paste: '' } })).status, 200);
  assert.equal((await s.call('captures/change', { id: 'nobody' })).status, 400);
  const again = await startService({ dataDir });
  const { keys } = (await again.call('captures')).body;
  assert.deepEqual([keys.area, keys.paste, keys.screen], ['F9', '', 'Control+Shift+PrintScreen']);
});
