// A pretend GitHub on this computer, for testing updates.
import { createHash, generateKeyPairSync } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { after } from 'node:test';
import { pack } from '../../src/update/archive.js';
import { PARTS } from '../../src/update/install.js';
import { signUpdate } from '../../src/update/signature.js';

const ROOT = path.join(import.meta.dirname, '../..');

/** Things to stop once the tests in a file are done. */
export const running = new Set();
after(() => { for (const stop of running) stop(); });

export function makeKey() { const { publicKey, privateKey } = generateKeyPairSync('ed25519'); return { privateKey, publicKey: publicKey.export({ format: 'der', type: 'spki' }).toString('base64') }; }
/** Signs the pretend releases. The real key is never needed for testing. */
export const KEY = makeKey();

/** Pretends to be GitHub. The backend's releases are in the same list. */
export async function release(version, packed, { digest = createHash('sha256').update(packed).digest('hex'), signature = signUpdate(KEY.privateKey, { version, packed }), unsigned = false, tag = `app-v${version}`, hold = null, notes = '- Something new' } = {}) {
  const asked = [];
  const server = http.createServer(async (req, res) => {
    asked.push(req);
    const base = `http://127.0.0.1:${server.address().port}`;
    const name = `DevDrop-${version}.tar.gz`;
    if (req.url === '/releases') return res.end(JSON.stringify([
      { tag_name: 'v99.0.0', assets: [] },
      { tag_name: 'app-v98.0.0', prerelease: true, assets: [] },
      { tag_name: tag, body: notes, assets: [{ name, size: packed.length, digest: digest && `sha256:${digest}`, browser_download_url: `${base}/download/app.tar.gz` }, ...(unsigned ? [] : [{ name: `${name}.sig`, browser_download_url: `${base}/download/app.sig` }])] },
    ]));
    if (req.url === '/download/app.sig') return res.end(signature);
    if (req.url !== '/download/app.tar.gz') { res.statusCode = 404; return res.end(); }
    if (hold) { res.write(packed.subarray(0, 10)); await hold; return res.end(packed.subarray(10)); }
    return res.end(packed);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  running.add(() => { server.closeAllConnections(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, asked, feed: `${base}/releases`, files: `${base}/` };
}
export const text = (name, body) => ({ name, body: Buffer.from(body) });
/** This project as a release, with another version number and, if asked, other files. */
export function packApp(version, change = {}) {
  const walk = (name) => (fs.statSync(path.join(ROOT, name)).isDirectory() ? fs.readdirSync(path.join(ROOT, name)).flatMap((f) => walk(`${name}/${f}`)) : [{ name, body: fs.readFileSync(path.join(ROOT, name)) }]);
  const about = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const other = { 'package.json': JSON.stringify({ ...about, version }), 'src/update/release-key.json': JSON.stringify({ publicKey: KEY.publicKey }), ...change };
  return pack(PARTS.flatMap(walk).map((f) => (other[f.name] === undefined ? f : text(f.name, other[f.name]))));
}
