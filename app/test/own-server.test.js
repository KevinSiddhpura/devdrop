import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inspect, parseAddress } from '../src/connections/own-server.js';
import { backend, freePort, TOKEN } from './helpers/harness.js';

test('an address is tidied up, and only a secure one is accepted', () => {
  for (const [typed, kept] of [
    ['files.example.com', 'https://files.example.com'], [' https://Files.Example.com/ ', 'https://files.example.com'], ['https://example.com/drop//', 'https://example.com/drop'],
    ['https://example.com:8443/?a=1#b', 'https://example.com:8443'], ['localhost:3000', 'http://localhost:3000'], ['http://127.0.0.1:3000/', 'http://127.0.0.1:3000'], ['http://[::1]:3000', 'http://[::1]:3000'],
  ]) assert.equal(parseAddress(typed), kept, typed);
  for (const [typed, title] of [
    ['', /Paste the connection link/], ['http://files.example.com', /secure address/], ['http://192.168.1.5:3000', /secure address/], ['http://localhost.example.com', /secure address/], ['http://127.0.0.1.example.com', /secure address/],
    ['https://me:secret@example.com', /name and password/], ['ftp://example.com', /can't be used/], ['file:///etc/passwd', /can't be used/], ['javascript:alert(1)', /can't be used/], ['https://', /can't be used/],
  ]) assert.throws(() => parseAddress(typed), { title }, typed);
});

test('it signs in and says how much is stored', async () => {
  const s = await backend();
  assert.deepEqual(await inspect({ address: s.address, secret: TOKEN }), { files: 12, size: 5_452_595, largest: 52_428_800, manage: false, addresses: false });
  assert.deepEqual(s.asked, [{ url: '/storage', authorization: `Bearer ${TOKEN}` }]);
});

test('every way it can go wrong is explained', async () => {
  const s = await backend();
  const attempt = (more) => inspect({ address: s.address, secret: TOKEN }, more);
  await assert.rejects(inspect({ address: s.address, secret: 'wrong' }), { title: /doesn't accept this token/ });
  const status = (code, body = '{}') => (req, res) => { res.statusCode = code; res.end(body); };
  for (const [answer, title] of [
    [status(403), /isn't allowed/], [status(429), /blocking/], [status(502), /has a problem/], [status(404), /isn't a DevDrop/], [status(200, '<html>'), /isn't a DevDrop/], [status(200, 'null'), /isn't a DevDrop/],
    [status(200, 'x'.repeat(2_000_000)), /isn't a DevDrop/],
  ]) { s.now.answer = answer; await assert.rejects(attempt(), { title }); }
  s.now.answer = () => {};
  await assert.rejects(attempt({ timeout: 100 }), { title: /didn't answer in time/ });
  await assert.rejects(inspect({ address: `http://127.0.0.1:${await freePort()}`, secret: TOKEN }), { title: /Nothing answers/ });
});

test('the token never follows a redirect', async () => {
  const [s, other] = [await backend(), await backend()];
  s.now.answer = (req, res) => { res.writeHead(302, { Location: `${other.address}/storage?key=hidden` }); res.end(); };
  await assert.rejects(inspect({ address: s.address, secret: TOKEN }), (err) => /leads to another/.test(err.title) && !/hidden/.test(err.detail));
  assert.equal(other.asked.length, 0);
});
