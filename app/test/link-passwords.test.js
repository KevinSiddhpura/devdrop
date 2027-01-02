import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { Connections } from '../src/connections/connections.js';
import { LinkPasswords } from '../src/connections/link-passwords.js';
import { realBackend, FULL, skipReal, startService, tempDir, vault } from './helpers/harness.js';

const link = (code) => `https://files.example.com/s/${code}`;
const unknown = { title: /doesn't have this password/ };

test('passwords of links are kept encrypted, and only while they are right', async () => {
  const dir = tempDir();
  const known = new LinkPasswords({ vault: vault(dir) });
  await Promise.all([known.keep('a', link('one'), 'sesame', 'm1'), known.keep('a', link('two'), 'other'), known.keep('b', link('one'), 'elsewhere')]);
  assert.equal(await known.get('a', link('one'), 'm1'), 'sesame');
  assert.equal(await known.get('a', 'http://another.example.com:8443/s/one', 'm1'), 'sesame', 'the domain may change');
  assert.equal(await known.get('a', link('two'), 'm9'), 'other', 'the server was too old for marks when it was made');
  assert.ok(!fs.readdirSync(dir).some((f) => fs.readFileSync(path.join(dir, f), 'utf8').includes('sesame')));
  assert.equal(await new LinkPasswords({ vault: vault(dir) }).get('b', link('one')), 'elsewhere', 'after a new start');
  // It got another password on another computer.
  await assert.rejects(known.get('a', link('one'), 'm2'), unknown);
  await assert.rejects(known.get('a', link('three')), unknown);
  await assert.rejects(known.get('a', link('constructor')), unknown);
  await assert.rejects(known.get('a', null), unknown);
  // The same password at another address.
  await known.follow('a', link('summer-photos'), 'm1');
  assert.equal(await known.get('a', link('summer-photos'), 'm1'), 'sesame');
  await assert.rejects(known.get('a', link('one')), unknown);
  await known.follow('a', link('one'), 'm1');
  await known.follow('a', link('elsewhere'), undefined);
  await assert.rejects(known.get('a', link('elsewhere')), unknown);
  // A list from before a link was made doesn't know it, which is no reason to forget its password.
  await known.tidy('a', [link('one')], 0);
  assert.equal(await known.get('a', link('two')), 'other');
  await known.tidy('a', [link('one'), null], Date.now() + 1);
  await assert.rejects(known.get('a', link('two')), unknown);
  await known.forget('a');
  await assert.rejects(known.get('a', link('one'), 'm1'), unknown);
  assert.equal(await known.get('b', link('one')), 'elsewhere');
});

test('a link still works when its password can\'t be kept', async () => {
  const said = [];
  const broken = { load: async () => null, save: async () => { throw new Error('No keyring'); }, remove() {} };
  const known = new LinkPasswords({ vault: broken, log: (text) => said.push(text) });
  await known.keep('a', link('one'), 'sesame');
  assert.deepEqual(said, ['The password of a link couldn\'t be kept: No keyring']);
  await assert.rejects(known.get('a', link('one')), unknown);
});

test('the service keeps them for every kind of link, until the link or its connection is gone', { skip: skipReal }, async () => {
  const { address } = await realBackend();
  const dataDir = tempDir();
  const links = new Connections({ dataDir, vault: vault(dataDir) });
  const { call } = await startService({ dataDir, connections: links });
  const id = await links.add({ address, secret: FULL });
  const own = (method, url, body) => fetch(`${address}/api/${url}`, { method, headers: { Authorization: `Bearer ${FULL}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  await own('POST', 'folders', { path: 'Client' });
  await fetch(`${address}/api/content?path=a.txt`, { method: 'PUT', headers: { Authorization: `Bearer ${FULL}` }, body: 'hello' });
  const page = (await call('shares/add', { id, paths: ['Client'], name: 'For you', password: 'one' })).body;
  const asked = (await call('shares/ask', { id, path: 'Client', password: 'two' })).body;
  const file = (await call('files/link', { id, path: 'a.txt', wish: { password: 'three' } })).body;
  const get = async ({ url, limit, passwordMark }) => { const { body } = await call('shares/password', { id, url, mark: passwordMark ?? limit?.passwordMark }); return body.password ?? body.title; };
  const all = (await call('shares/list', { id })).body;
  assert.ok(!JSON.stringify(all).includes('three'), 'a list never has them');
  assert.deepEqual(await Promise.all([page, asked, file, all.items[0], all.requests[0], all.links[0]].map(get)), ['one', 'two', 'three', 'one', 'two', 'three']);
  const none = 'DevDrop doesn\'t have this password';
  const next = (await call('shares/change', { id, share: page.id, wish: { password: 'four' } })).body;
  assert.equal(await get(next), 'four');
  // Another computer gives it a password that this one doesn't know.
  const other = await (await own('PUT', `shares/${page.id}`, { password: 'five' })).json();
  assert.equal(await get(other), none);
  await call('shares/remove', { id, share: asked.id });
  await call('shares/list', { id });
  assert.equal(await get(asked), none);
  await call('connections/remove', { id });
  assert.equal(await get(file), none);
});
