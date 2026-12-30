// A domain of somebody's own for the links of a server.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { address, connect, changeLink, list, parseLink, upload, useDomain, usualAddress } from '../src/connections/own-server.js';
import { ownServer, skipReal } from './helpers/harness.js';

/** Every name leads to this computer, except for those that nobody has. */
const lookup = (host, options, done) => (host.startsWith('nobody') ? done(Object.assign(new Error('none'), { code: 'ENOTFOUND' })) : options.all ? done(null, [{ address: '127.0.0.1', family: 4 }]) : done(null, '127.0.0.1', 4));
const quick = { lookup, patience: 0, pause: 1 };

test('links begin with a domain once it leads to the server, and older ones keep working', { skip: skipReal }, async () => {
  const s = await ownServer();
  const other = await ownServer();
  const link = parseLink(await s.link());
  const { secret } = await connect({ ...link, address: s.address }, { name: 'Test' });
  const to = { address: s.address, secret };
  await upload(to, { path: 'a.txt', body: (await import('node:stream')).Readable.from(['hi']), size: 2, conflict: 'fail' });
  const url = async () => (await list(to, '')).items[0].url;
  const before = await url();
  assert.ok(before.startsWith(s.address));
  assert.deepEqual(await address(to), { url: s.address, own: false, usual: s.address, certificate: { ways: ['cloudflare', 'duckdns'], way: null, host: null, until: null, busy: false, problem: null }, target: { type: 'A', value: '127.0.0.1' }, near: true });

  for (const wrong of ['', 'files', '10.0.0.1', 'https://a.example.com/x', 'a b.com', '[::1]']) await assert.rejects(useDomain(to, wrong, quick), { title: /can't be used/ }, wrong);
  await assert.rejects(useDomain(to, 'nobody.example.com', quick), { title: /doesn't lead anywhere/ });
  await assert.rejects(useDomain(to, `files.example.com:${other.port}`, quick), { title: /another server|doesn't answer/ });
  assert.equal(await url(), before, 'nothing changed');

  // The port is found by itself. The server makes its own certificate, so browsers warn.
  const now = await useDomain(to, 'https://Files.Example.com/', quick);
  assert.deepEqual([now.url, now.own, now.trusted], [`https://files.example.com:${s.port}`, true, false]);
  const next = await url();
  assert.equal(next, before.replace(s.address, now.url));
  assert.ok((await changeLink(to, 'a.txt', { password: 'x' })).url.startsWith(`${now.url}/s/`));
  await s.stop(); await s.start();
  assert.equal((await address(to)).url, now.url, 'it stays after a restart');
  assert.equal((await usualAddress(to)).url, s.address);
});
