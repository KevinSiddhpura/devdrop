// The app and the backend from this same project, talking to each other. It needs "npm ci" in the main folder.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { connect, inspect } from '../src/connections/own-server.js';
import { FULL, realBackend, skipReal } from './helpers/harness.js';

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
