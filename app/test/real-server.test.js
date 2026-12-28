// The app and the backend from this same project, talking to each other. It needs "npm ci" in the main folder.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { Connections } from '../src/connections/connections.js';
import { connect, inspect, parseLink } from '../src/connections/own-server.js';
import { FULL, realBackend, skipReal, tempDir, vault } from './helpers/harness.js';

test('the real backend is understood, and gives this computer its own token', { skip: skipReal }, async () => {
  const upload = 'upload-0123456789abcdef0123456789abcdef';
  const { address } = await realBackend({ UPLOAD_TOKEN: upload });
  const empty = { files: 0, size: 0, largest: 50 * 1024 * 1024, manage: true };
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
