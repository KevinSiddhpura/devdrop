// The app and the backend from this same project, talking to each other. It needs "npm ci" in the main folder.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { Connections } from '../src/connections/connections.js';
import { addRequest, addShare, changeLink, changeShare, connect, createFolder, inspect, list, parseLink, removeShare, shares } from '../src/connections/own-server.js';
import { FULL, realBackend, skipReal, tempDir, vault } from './helpers/harness.js';

test('the real backend is understood, and gives this computer its own token', { skip: skipReal }, async () => {
  const upload = 'upload-0123456789abcdef0123456789abcdef';
  const { address } = await realBackend({ UPLOAD_TOKEN: upload });
  const empty = { files: 0, size: 0, largest: 50 * 1024 * 1024, manage: true, addresses: true };
  assert.deepEqual(await inspect({ address, secret: FULL }), empty);
  const sent = await fetch(`${address}/upload/a.txt`, { method: 'PUT', headers: { Authorization: `Bearer ${FULL}` }, body: 'hello' });
  assert.ok(sent.ok, String(sent.status));
  assert.deepEqual(await inspect({ address, secret: FULL }), { ...empty, files: 1, size: 5 });
  await assert.rejects(inspect({ address, secret: upload }), { title: /isn't allowed/ });
  await assert.rejects(inspect({ address, secret: 'wrong' }), { title: /doesn't accept/ });
  const { secret } = await connect({ address, secret: FULL }, { name: 'Laptop' });
  assert.notEqual(secret, FULL);
  assert.equal((await connect({ address, secret }, { name: 'Again' })).secret, secret, 'a computer\'s token can be typed on another one, but makes no new ones');
});

test('a connection link is all it takes, and it works once', { skip: skipReal }, async () => {
  const { address } = await realBackend({ DOMAIN: 'http://127.0.0.1:1' });
  const make = async () => (await (await fetch(`${address}/api/invites`, { method: 'POST', headers: { Authorization: `Bearer ${FULL}` } })).json()).link.replace('http://127.0.0.1:1', address);
  const dataDir = tempDir();
  const links = new Connections({ dataDir, vault: vault(dataDir) });
  const link = await make();
  const id = await links.add({ address: `  ${link}\n`, name: 'Home' });
  assert.deepEqual(links.list().map((c) => [c.address, c.status]), [[address, 'ok']]);
  assert.ok(!fs.readdirSync(dataDir).some((f) => fs.readFileSync(path.join(dataDir, f), 'utf8').includes('ddc_')));
  await links.edit({ id, secret: await make() });
  await links.check(id);
  assert.equal(links.list()[0].status, 'ok');
  await links.remove(id);
  await assert.rejects(links.add({ address: link }), { title: /link doesn't work any more/ });
  assert.equal(parseLink('https://files.example.com'), null);
  assert.deepEqual(parseLink('https://files.example.com/#connect=ddc_a-b'), { address: 'https://files.example.com/', secret: 'ddc_a-b' });
});

test('files are asked for, with folders and rules', { skip: skipReal }, async () => {
  const to = { address: (await realBackend()).address, secret: FULL };
  const { id, folders: [one] } = await addRequest(to, { path: '', name: 'Papers', folders: [{ name: 'Passport', types: ['pdf', '.psd'], most: 5, note: 'Both sides', needed: true }] });
  assert.deepEqual(one, { id: one.id, path: 'Passport', types: ['pdf', '.psd'], most: 5, note: 'Both sides', needed: true, received: 0 });
  assert.deepEqual((await list(to, '')).items.map((i) => i.name), ['Passport']);
  await assert.rejects(changeShare(to, id, { folders: [one, { name: 'Passport' }] }), { title: 'Two folders have the same name' });
  await assert.rejects(changeShare(to, id, { types: ['nonsense'] }), { title: 'These rules can\'t be used' });
  assert.deepEqual((await changeShare(to, id, { folders: [], most: 9 })).most, 9);
});

test('files are shared together, and what is shared can be changed and taken back', { skip: skipReal }, async () => {
  const { address } = await realBackend();
  const to = { address, secret: FULL };
  await createFolder(to, 'Client');
  await fetch(`${address}/api/content?path=${encodeURIComponent('Client/a.txt')}`, { method: 'PUT', headers: { Authorization: `Bearer ${FULL}` }, body: 'hello' });
  const made = await addShare(to, { paths: ['Client'], name: 'For you', password: 'x', expires: null });
  assert.deepEqual([made.name, made.items, made.password, made.opened], ['For you', ['Client'], true, 0]);
  const [file] = (await list(to, 'Client')).items;
  assert.deepEqual([file.url, file.limit.shared], [null, true]);
  await assert.rejects(changeLink(to, 'Client/a.txt', null), { title: 'This file is shared' });
  assert.equal((await changeShare(to, made.id, { off: true })).url, null);
  assert.deepEqual((await shares(to)).items.map((s) => s.off), [true]);
  await removeShare(to, made.id);
  assert.deepEqual(await shares(to), { items: [], links: [], requests: [] });
  await assert.rejects(removeShare(to, made.id), { code: 'not_found' });
  // A single file is listed while its link has a limit.
  const { url } = await changeLink(to, 'Client/a.txt', { password: 'x' });
  const [{ limit: { passwordMark } }] = (await shares(to)).links;
  assert.match(passwordMark, /^[\w-]{12}$/);
  assert.deepEqual((await shares(to)).links, [{ path: 'Client/a.txt', url, limit: { off: false, expires: null, ended: false, password: true, passwordMark, address: null }, opened: 0, lastOpened: null, downloads: 0 }]);
  await changeLink(to, 'Client/a.txt', { off: true });
  assert.deepEqual((await shares(to)).links, []);
});
