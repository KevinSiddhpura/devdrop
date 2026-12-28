import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { Connections } from '../src/connections/connections.js';
import { KeyLost } from '../src/connections/vault.js';
import { backend, keeper, tempDir, TOKEN, vault } from './helpers/harness.js';

const make = (dataDir = tempDir(), keep) => ({ dataDir, links: new Connections({ dataDir, vault: vault(dataDir, keep) }) });
const everything = (dir) => fs.readdirSync(dir).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');

test('several servers are kept, also after a restart, and no token is in a file or in the list', async () => {
  const [a, b] = [await backend(), await backend({ token: 'another-token', files: 3 })];
  const { dataDir, links } = make();
  await links.add({ address: a.address, secret: TOKEN, name: 'Work\n files', group: 'Office' });
  await links.add({ address: b.address, secret: 'another-token' });
  assert.deepEqual(links.list().map((c) => [c.name, c.group, c.status, c.about.files]), [['Work files', 'Office', 'ok', 12], ['127.0.0.1', '', 'ok', 3]]);
  for (const text of [everything(dataDir), JSON.stringify(links.list())]) for (const secret of [TOKEN, 'another-token']) assert.ok(!text.includes(secret));
  const again = make(dataDir).links;
  assert.deepEqual(again.list().map((c) => c.status), ['unknown', 'unknown']);
  await again.checkAll();
  assert.deepEqual(again.list().map((c) => [c.status, c.busy]), [['ok', false], ['ok', false]]);
  assert.equal(b.asked.at(-1).authorization, 'Bearer another-token', 'each server gets its own token');
});

test('nothing is saved until it works', async () => {
  const s = await backend();
  const { dataDir, links } = make();
  await assert.rejects(links.add({ address: s.address, secret: 'wrong' }), { title: /doesn't accept/ });
  await assert.rejects(links.add({ address: s.address, secret: '' }), { title: /Fill in the token/ });
  await assert.rejects(links.add({ address: s.address, secret: 'two words' }), { title: /can't be right/ });
  await assert.rejects(links.add({ kind: 'constructor', address: s.address, secret: TOKEN }), { title: /can't connect to that/ });
  assert.deepEqual([links.list(), fs.readdirSync(dataDir)], [[], []]);
  await links.add({ address: s.address, secret: TOKEN, name: 'One' });
  await assert.rejects(links.add({ address: `${s.address}/`, secret: TOKEN, name: 'Two' }), { title: /already connected/ });
  const t = await backend();
  await assert.rejects(links.add({ address: t.address, secret: TOKEN, name: 'ONE' }), { title: /with this name/ });
});

test('a new address never gets the old token', async () => {
  const [s, other] = [await backend(), await backend()];
  const { dataDir, links } = make();
  const id = await links.add({ address: s.address, secret: TOKEN, name: 'One' });
  await assert.rejects(links.edit({ id, address: other.address }), { title: /Type the token again/ });
  // Somebody changes the list behind its back.
  const file = path.join(dataDir, 'connections.json');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(s.address, other.address));
  const again = make(dataDir).links;
  await again.checkAll();
  assert.equal(again.list()[0].status, 'locked');
  assert.equal(other.asked.length, 0);
  await again.edit({ id, address: other.address, secret: TOKEN });
  assert.equal(again.list()[0].status, 'ok');
});

test('names, groups and tokens can be changed, and a connection removed', async () => {
  const s = await backend();
  const { dataDir, links } = make();
  const id = await links.add({ address: s.address, secret: TOKEN, name: 'One', group: 'A' });
  await links.edit({ id, name: 'Uno', group: 'B' });
  links.renameGroup({ from: 'B', to: 'C' });
  assert.deepEqual([links.list()[0].name, links.list()[0].group], ['Uno', 'C']);
  s.now.token = 'changed';
  await links.check(id);
  assert.deepEqual([links.list()[0].status, links.list()[0].problem.title], ['locked', 'The server doesn\'t accept this token']);
  await assert.rejects(links.edit({ id, secret: 'wrong' }), { title: /doesn't accept/ });
  await links.edit({ id, secret: 'changed' });
  assert.equal(links.list()[0].status, 'ok');
  await links.remove(id);
  assert.deepEqual(links.list(), []);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dataDir, 'sign-ins.json'), 'utf8')).items, {});
  await assert.rejects(links.remove(id), { title: /isn't there any more/ });
});

test('one that is removed while it\'s being checked stays removed', async () => {
  const s = await backend();
  const { links } = make();
  const id = await links.add({ address: s.address, secret: TOKEN });
  s.now.answer = () => {};
  const going = links.check(id);
  assert.equal(links.check(id), going, 'asking twice looks once');
  await links.remove(id);
  await going;
  assert.deepEqual(links.list(), []);
});

test('on another computer every token is asked for again, and nothing else is lost', async () => {
  const [a, b] = [await backend(), await backend()];
  const { dataDir, links } = make();
  const id = await links.add({ address: a.address, secret: TOKEN, name: 'One' });
  await links.add({ address: b.address, secret: TOKEN, name: 'Two' });
  const other = make(dataDir, { ...keeper(), get: async (_, note) => { if (note.startsWith('kept:')) throw new KeyLost(); return note.slice(4); }, put: async (_, key) => `new:${key}` }).links;
  await other.checkAll();
  assert.deepEqual(other.list().map((c) => [c.name, c.status]), [['One', 'locked'], ['Two', 'locked']]);
  await other.edit({ id, secret: TOKEN });
  await other.checkAll();
  assert.deepEqual(other.list().map((c) => c.status), ['ok', 'locked']);
});

test('tokens saved at the same moment all stay, and a changed one can\'t be opened', async () => {
  const dir = tempDir();
  const v = vault(dir);
  await Promise.all(['a', 'b', 'c'].map((id) => v.save(id, 'https://x', `secret-${id}`)));
  for (const id of ['a', 'b', 'c']) assert.equal(await vault(dir).load(id, 'https://x'), `secret-${id}`);
  assert.equal(await v.load('a', 'https://y'), null);
  const file = path.join(dir, 'sign-ins.json');
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  [data.items.a, data.items.b] = [data.items.b, data.items.a];
  fs.writeFileSync(file, JSON.stringify(data));
  assert.equal(await vault(dir).load('a', 'https://x'), null, 'one can\'t stand in for another');
});

test('the real safe place of this system keeps a token', { skip: process.platform !== 'win32' }, async () => {
  const { Vault } = await import('../src/connections/vault.js');
  const dir = tempDir();
  await new Vault(dir).save('a', 'https://x', TOKEN);
  assert.ok(!everything(dir).includes(TOKEN));
  assert.equal(await new Vault(dir).load('a', 'https://x'), TOKEN);
});
