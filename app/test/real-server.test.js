// The app and the backend from this same project, talking to each other. It needs "npm ci" in the main folder.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { inspect } from '../src/connections/own-server.js';
import { freePort, tempDir, waitFor } from './helpers/harness.js';

const ROOT = path.join(import.meta.dirname, '../..');
const ready = fs.existsSync(path.join(ROOT, 'node_modules/express'));

test('the real backend is understood', { skip: !ready && 'the backend isn\'t installed' }, async () => {
  const [port, dir] = [await freePort(), tempDir()];
  const [all, upload] = ['full-0123456789abcdef0123456789abcdef', 'upload-0123456789abcdef0123456789abcdef'];
  const child = spawn(process.execPath, [path.join(ROOT, 'server.js')], { cwd: dir, stdio: 'ignore', env: { ...process.env, PORT: port, HOST: '127.0.0.1', AUTH_TOKEN: all, UPLOAD_TOKEN: upload, UPLOAD_DIR: path.join(dir, 'uploads'), LOG_DIR: path.join(dir, 'logs'), MAX_FILE_SIZE: '50MB' } });
  after(() => child.kill());
  const address = `http://127.0.0.1:${port}`;
  await waitFor(() => fetch(address).then(() => true, () => false), 'the backend');
  assert.deepEqual(await inspect({ address, secret: all }), { files: 0, size: 0, largest: 50 * 1024 * 1024 });
  const sent = await fetch(`${address}/upload/a.txt`, { method: 'PUT', headers: { Authorization: `Bearer ${all}` }, body: 'hello' });
  assert.ok(sent.ok, String(sent.status));
  assert.deepEqual(await inspect({ address, secret: all }), { files: 1, size: 5, largest: 50 * 1024 * 1024 });
  await assert.rejects(inspect({ address, secret: upload }), { title: /isn't allowed/ });
  await assert.rejects(inspect({ address, secret: 'wrong' }), { title: /doesn't accept/ });
});
