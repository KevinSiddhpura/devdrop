// A server that makes its own certificate, which no computer knows. The connection link says which one it is.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';
import { Readable } from 'node:stream';
import { after, test } from 'node:test';
import { Connections } from '../src/connections/connections.js';
import { download, inspect, parseAddress, parseLink, upload } from '../src/connections/own-server.js';
import { FULL, listen, ownServer, skipReal, tempDir, vault } from './helpers/harness.js';

test('a link brings the certificate along, and only that one is accepted', { skip: skipReal }, async () => {
  const s = await ownServer();
  const dataDir = tempDir();
  const links = new Connections({ dataDir, vault: vault(dataDir) });
  const id = await links.add({ address: s.link(), name: 'Panel' });
  assert.deepEqual(links.list().map((c) => [c.address, c.status]), [[s.address, 'ok']]);
  await links.edit({ id, group: 'Home' }); // Dragging it into a group keeps the certificate.
  await links.check(id);
  assert.deepEqual([links.list()[0].group, links.list()[0].status], ['Home', 'ok']);

  const body = Buffer.alloc(3_000_000, 'x');
  await links.use(id, (kind, to) => upload(to, { path: 'a.bin', body: Readable.from([body]), size: body.length, conflict: 'fail' }));
  const file = path.join(dataDir, 'a.bin');
  assert.equal(await links.use(id, (kind, to) => download(to, { path: 'a.bin', sink: () => fs.createWriteStream(file) })), body.length);
  assert.ok(fs.readFileSync(file).equals(body));

  // With the address and the token alone, nothing says which certificate is right.
  await assert.rejects(inspect({ address: s.address, secret: FULL }), (err) => /certificate can't be trusted/.test(err.title) && /connection link/.test(err.fix));
});

test('something in between learns nothing', { skip: skipReal }, async () => {
  const s = await ownServer();
  const { secret } = parseLink(s.link());
  const other = await ownServer();
  const asked = [];
  const pem = fs.readFileSync(path.join(other.files, '.devdrop/certificate.pem'));
  const thief = https.createServer({ key: pem, cert: pem }, (req, res) => { asked.push(req.headers.authorization); res.end('{}'); });
  const address = `https://127.0.0.1:${await listen(thief)}`;
  after(() => { thief.closeAllConnections(); thief.close(); });
  await assert.rejects(inspect({ address, secret }), { title: /isn't the one you connected to/ });
  assert.deepEqual(asked, []);
});

test('a certificate that was seen before is checked again for every request', { skip: skipReal }, async () => {
  const s = await ownServer();
  const cert = parseLink(s.link()).secret.split('&cert=')[1];
  const to = { address: s.address, secret: `${FULL}&cert=${cert}` };
  await inspect(to);
  await s.stop();
  const asked = [];
  const pem = fs.readFileSync(path.join((await ownServer()).files, '.devdrop/certificate.pem'));
  const thief = https.createServer({ key: pem, cert: pem }, (req, res) => { asked.push(1); res.end('{}'); });
  await new Promise((r) => thief.listen(s.port, '127.0.0.1', r));
  after(() => { thief.closeAllConnections(); thief.close(); });
  await assert.rejects(inspect(to), { title: /certificate can't be trusted/ });
  assert.deepEqual(asked, []);
});

test('links with a certificate are read, and damaged ones are not', () => {
  const cert = 'A'.repeat(43);
  assert.deepEqual(parseLink(`https://203.0.113.5:2031/#connect=ddc_a-b&cert=${cert}`), { address: 'https://203.0.113.5:2031/', secret: `ddc_a-b&cert=${cert}` });
  for (const bad of ['&cert=', `&cert=${cert}A`, '&cert=abc', `&cert=${cert}&x=1`]) assert.equal(parseLink(`https://203.0.113.5:2031/#connect=ddc_a-b${bad}`), null, bad);
  assert.equal(parseAddress('https://203.0.113.5:2031/'), 'https://203.0.113.5:2031');
});
