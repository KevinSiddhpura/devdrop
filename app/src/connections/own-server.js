// Talking to a DevDrop backend that somebody hosts. The token only ever goes to the address it was saved for.
import { createHash, X509Certificate } from 'node:crypto';
import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import { isIP } from 'node:net';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import tls from 'node:tls';
import { coded } from '../shared/coded.js';
import { Problem } from '../shared/problem.js';

/** What the page has to know about this kind. */
export const does = { computers: true, trash: true, links: true, shares: true, address: true, versions: false, history: true };

const TIMEOUT = 15_000;
const LARGEST = 1024 * 1024; // An answer that isn't a file.
const LOCAL = ['localhost', '127.0.0.1', '[::1]'];

/** Turns what somebody typed into the address that's kept. Without HTTPS, anyone on the way could read the token. */
export function parseAddress(text) {
  const typed = String(text ?? '').trim();
  if (!typed) throw new Problem('Paste the connection link of your server', '', 'Your server shows it when it\'s set up. The address and the token work too.');
  const bare = !/^[a-z][a-z0-9+.-]*:\/\//i.test(typed);
  let url;
  try {
    url = new URL(bare ? `https://${typed}` : typed);
    if (bare && LOCAL.includes(url.hostname)) url = new URL(`http://${typed}`);
  } catch { throw new Problem('That address can\'t be used', typed, 'It should look like https://files.example.com'); }
  if (!['https:', 'http:'].includes(url.protocol)) throw new Problem('That address can\'t be used', `It starts with ${url.protocol}//`, 'Use an address that starts with https://');
  if (url.username || url.password) throw new Problem('Leave the name and password out of the address', '', 'DevDrop signs in with the token only.');
  if (url.protocol === 'http:' && !LOCAL.includes(url.hostname)) throw new Problem('This server needs a secure address', 'Without HTTPS, others on the network could read your token and your files.', 'Set up HTTPS on the server, then use its https:// address. The DevDrop README shows how.');
  return url.origin + url.pathname.replace(/\/+$/, '');
}

/**
 * A connection link has the address in it, and a code that lets one computer in once. Null for anything else.
 * A server with its own certificate adds the fingerprint of that. It's kept as a part of the secret, so it can't be swapped in the list of connections.
 */
export function parseLink(text) {
  const [, address, code] = /^([^\s#]+)#connect=(ddc_[\w-]+(?:&cert=[\w-]{43})?)$/.exec(String(text ?? '').trim()) ?? [];
  return code ? { address, secret: code } : null;
}
const isInvite = (secret) => secret.startsWith('ddc_');
/** The token, and which certificate the server has to have. Without one, it needs a certificate that computers know. */
const opened = (secret) => { const [token, cert] = secret.split('&cert='); return { token, cert }; };

const seen = new Map(); // address and fingerprint -> the certificate itself
/** Gets the certificate that belongs to a fingerprint. Nothing is sent to the server yet, so one that has another certificate learns nothing. */
async function certificate(address, cert, signal) {
  const key = `${address} ${cert}`;
  if (!seen.has(key)) {
    const { hostname, port } = new URL(address);
    const host = hostname.replace(/^\[|\]$/g, '');
    const { raw, known } = await new Promise((resolve, reject) => {
      // It's checked right below, against the fingerprint instead of against the authorities that computers know.
      const line = tls.connect({ host, port: port || 443, servername: isIP(host) ? '' : host, rejectUnauthorized: false, timeout: TIMEOUT });
      const stop = () => line.destroy(signal.reason);
      signal?.addEventListener('abort', stop, { once: true });
      line.once('secureConnect', () => { resolve({ raw: line.getPeerCertificate().raw, known: line.authorized }); line.destroy(); });
      line.once('timeout', () => line.destroy(Object.assign(new Error('It didn\'t answer'), { name: 'TimeoutError' })));
      line.once('error', reject).once('close', () => { signal?.removeEventListener('abort', stop); reject(Object.assign(new Error('The connection was closed'), { code: 'ECONNRESET' })); });
      if (signal?.aborted) stop();
    });
    if (!raw || createHash('sha256').update(raw).digest('base64url') !== cert) {
      // The server got a certificate meanwhile that computers know, and that's as good.
      if (!known) throw OTHER();
      seen.set(key, null);
    } else seen.set(key, new X509Certificate(raw).toString());
  }
  return seen.get(key);
}
const OTHER = () => new Problem('This server isn\'t the one you connected to', 'It has another certificate than before. DevDrop may have been set up anew there, or something in between pretends to be your server.', 'Nothing was sent. If you set it up anew, make a new connection link there and paste it under Edit.');
/** What a request needs to be sure of the server. From here on, only this very certificate is let through, whatever address is in it. */
async function trust({ address, secret }, signal) {
  const { cert } = opened(secret);
  const ca = cert && await certificate(address, cert, signal);
  return ca ? { ca, checkServerIdentity: () => undefined } : {};
}

const CODES = {
  ENOTFOUND: ['There is no server at this address', 'Check the address for typing mistakes, and your internet connection.'],
  EAI_AGAIN: ['The address couldn\'t be looked up', 'Check your internet connection, then try again.'],
  ECONNREFUSED: ['Nothing answers at this address', 'Check that DevDrop is running on the server, and that the port is right.'],
  ECONNRESET: ['The server closed the connection', 'Try again. If it keeps happening, look at the log of the server.'],
  EHOSTUNREACH: ['The server can\'t be reached', 'Check your internet connection and the server\'s firewall.'],
  ENETUNREACH: ['The server can\'t be reached', 'Check your internet connection.'],
  UND_ERR_CONNECT_TIMEOUT: ['The server didn\'t answer in time', 'Check that the server is on, and that its firewall allows this port.'],
};
const isCertificate = (code) => /CERT|SELF_SIGNED|UNABLE_TO_|ERR_TLS|ERR_SSL/.test(code);
function unreachable(err) {
  if (err.code === 'ENOSPC' || (['EACCES', 'EPERM', 'EROFS', 'ENOENT'].includes(err.code) && err.path)) return new Problem('The file couldn\'t be saved on this computer', err.code === 'ENOSPC' ? 'The disk is full.' : err.message, 'Check the folder for downloads, then try again.');
  const code = err.cause?.code ?? err.code ?? '';
  if (err.name === 'TimeoutError') return new Problem(...pair(CODES.UND_ERR_CONNECT_TIMEOUT));
  if (isCertificate(code)) return new Problem('The server\'s security certificate can\'t be trusted', `The check said ${code}.`, 'Nothing was sent. If DevDrop makes its own certificate there, paste a connection link instead of the token. Otherwise renew the certificate on the server, for example with Certbot.');
  return CODES[code] ? new Problem(...pair(CODES[code])) : new Problem('The server can\'t be reached', err.cause?.message ?? err.message, 'Check the address and your internet connection.');
}
const pair = ([title, fix]) => [title, '', fix];

/** The whole answer as JSON, or null when it isn't. `body` is what comes in. */
async function readJson(body, most = LARGEST) {
  const parts = [];
  let got = 0;
  for await (const part of body ?? []) {
    got += part.length;
    if (got > most) throw new Problem('This isn\'t a DevDrop server', 'Its answer is much longer than it should be.', 'Check the address.');
    parts.push(part);
  }
  try { return JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { return null; }
}

/** What the server's own words mean for somebody who looks at the app. */
const REFUSED = {
  exists: () => ['Something with this name is there already', '', 'Choose another name.'],
  folder_exists: () => ['A folder with this name is there already', '', 'Choose another name.'],
  changed: () => ['This file was changed meanwhile', 'Somebody else saved it, or it was moved or deleted.', 'Save yours under another name, or open the file again.'],
  no_folder: () => ['This folder isn\'t there any more', 'It may have been moved or deleted meanwhile.', 'Go back and open it again.'],
  not_found: () => ['This isn\'t there any more', 'It may have been moved or deleted meanwhile.', ''],
  bad_name: () => ['This name can\'t be used', 'It can\'t end with a dot or a space, or have any of these in it: \\ / : * ? " < > |', 'Choose another name.'],
  bad_path: () => ['This name can\'t be used', '', 'Choose another name.'],
  into_itself: () => ['A folder can\'t be moved into itself', '', 'Choose another folder.'],
  bad_limit: () => ['This link can\'t be made', '', 'Choose another end or password.'],
  shared: () => ['This file is shared', 'Its usual link doesn\'t work meanwhile, or it would be a way around the password.', 'Stop sharing it under Shared first, or give it a link with a limit.'],
  too_many_shares: () => ['Too many things are shared on this server', '', 'Remove some that you don\'t need any more.'],
  bad_share: () => ['This can\'t be shared', '', 'Choose up to 200 files and folders.'],
  bad_rules: () => ['These rules can\'t be used', '', 'Write endings such as .psd, and a size above 0. A link can ask for up to 40 folders.'],
  same_folder: () => ['Two folders have the same name', '', 'Give one of them another name.'],
  address_taken: () => ['Another link ends like that already', '', 'Choose another ending, or change that link under Shared first.'],
  bad_address: () => ['This domain can\'t be used', '', 'Type a domain or subdomain, such as files.example.com'],
  cloudflare_token: () => ['Cloudflare doesn\'t accept this token', '', 'Make a new one there with the template "Edit zone DNS", choose your domain in it, and copy all of it.'],
  duckdns_token: () => ['DuckDNS doesn\'t accept this name or token', '', 'At DuckDNS, check that the name is in your list of domains. Then copy the token from the top of that page.'],
  certificate_busy: () => ['The server is getting a certificate already', '', 'Wait a minute, then try again.'],
  too_large: ({ limit }) => ['This file is too large for the server', limit ? `Its limit is ${Math.floor(limit / 1024 / 1024) || '<1'} MB.` : '', 'Raise MAX_FILE_SIZE in the .env file on the server, then restart DevDrop there.'],
  disk_full: () => ['The server is full', '', 'Delete something there and empty its trash, or give the server more space.'],
  too_many: () => ['Too many computers are connected to this server', '', 'On another computer, remove one you don\'t use any more.'],
};
/** Throws when an answer isn't a good one. */
function judge(status, answer, { location, address }) {
  if (status >= 300 && status < 400) throw new Problem('This address leads to another one', `It points to ${place(location, address)}.`, 'If that\'s your server, use that address instead.');
  if (status === 401) throw coded('token', new Problem('The server doesn\'t accept this token', 'It may have been changed, or this computer may have been removed there.', 'Copy AUTH_TOKEN from the .env file on your server.'));
  if (Object.hasOwn(REFUSED, answer?.code ?? '')) throw coded(answer.code, new Problem(...REFUSED[answer.code](answer)));
  if (status === 403) throw new Problem('This token isn\'t allowed to manage files', 'It may be the one that can only upload.', 'Use AUTH_TOKEN from the .env file on your server, not UPLOAD_TOKEN.');
  if (status === 413) throw coded('too_large', new Problem('This file is too large for the server', 'Something in front of DevDrop refused it, such as Nginx.', 'Raise client_max_body_size there.'));
  if (status === 429) throw new Problem('The server is blocking this computer for now', 'There were too many tries in a short time.', 'Wait 15 minutes, then try again.');
  if (status >= 500) throw new Problem('The server has a problem', `It answered with ${status}.`, 'Check that DevDrop is running there, and look at its log.');
}

/** One question and its answer. `most` is how long the answer may be. */
async function ask(to, method, path, { body, signal, timeout = TIMEOUT, most } = {}) {
  const limit = AbortSignal.timeout(timeout);
  const ends = signal ? AbortSignal.any([signal, limit]) : limit;
  const text = body && JSON.stringify(body);
  let res;
  let answer;
  try {
    // A redirect isn't followed, because the token would go along to wherever it leads.
    const out = await open(to, method, path, { Accept: 'application/json', ...(text && { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(text) }) }, ends);
    res = await new Promise((resolve, reject) => { out.on('response', resolve).on('error', reject).end(text); });
    answer = await readJson(res, most);
  } catch (err) { throw err instanceof Problem ? err : unreachable(ends.aborted ? ends.reason : err); } finally { res?.destroy(); }
  judge(res.statusCode, answer, { location: res.headers.location, address: to.address });
  return { ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, answer };
}

/** Signs in and asks how much is stored there. Throws a Problem when that doesn't work. */
export async function inspect(to, more) {
  const { ok, answer } = await ask(to, 'GET', 'storage', more);
  if (!ok || !Number.isFinite(answer?.totalFiles) || !Number.isFinite(answer.totalSize)) throw new Problem('This isn\'t a DevDrop server', 'Something answers, but not the way DevDrop does.', 'Check the address. If it\'s right, update DevDrop on the server.');
  return { files: answer.totalFiles, size: answer.totalSize, largest: Number.isFinite(answer.maxFileSize) ? answer.maxFileSize : null, manage: answer.api >= 1, addresses: answer.addresses >= 1 };
}

/** Everything under /api. Servers from before that existed answer with 404 and no code. */
async function manage(to, method, path, more) {
  const { ok, answer } = await ask(to, method, `api/${path}`, { timeout: 60_000, most: 64 * LARGEST, ...more });
  if (!ok || !answer) throw OLD();
  return answer;
}
const OLD = () => coded('old', new Problem('This server is too old to manage files on', 'It runs a DevDrop from before that was possible.', 'Update DevDrop on the server: run "sudo devdrop update" there, or type upgrade in the console of its panel. If that isn\'t known there, choose Reinstall Server.'));
const q = encodeURIComponent;

/**
 * Trades AUTH_TOKEN for a token of this computer's own, so the main one isn't kept anywhere, and this computer can be shut out alone.
 * A server that doesn't know that yet keeps being used with the token somebody typed.
 */
export async function connect({ address, secret }, { name, ...more } = {}) {
  if (isInvite(secret)) {
    try {
      const { token } = await manage({ address, secret }, 'POST', 'devices', { ...more, body: { name } });
      const { cert } = opened(secret);
      const own = cert ? `${token}&cert=${cert}` : token;
      return { secret: own, about: await inspect({ address, secret: own }, more) };
    } catch (err) { throw err.code === 'token' ? new Problem('This link doesn\'t work any more', 'A link works once, and only for an hour.', 'Make a new one on your server: run "sudo devdrop connect" there, type connect in the console of a panel, or open its address in a browser, sign in and choose Connect the app.') : err; }
  }
  const about = await inspect({ address, secret }, more);
  if (!about.manage) return { secret, about };
  try { return { secret: (await manage({ address, secret }, 'POST', 'devices', { ...more, body: { name } })).token, about }; } catch (err) {
    // It may be the token of a computer that is connected already. That one can be used, but it can't make another.
    if (err.code === 'too_many' || !/isn't allowed/.test(err.title)) throw err;
    return { secret, about };
  }
}
/** Makes this computer's token useless. */
export const disconnect = (to, more) => manage(to, 'DELETE', 'devices/current', { timeout: 5000, ...more });
export const devices = (to, more) => manage(to, 'GET', 'devices', more);
export const removeDevice = (to, id, more) => manage(to, 'DELETE', `devices/${q(id)}`, more);

export const list = (to, path, more) => manage(to, 'GET', `items?path=${q(path)}`, more);
export const search = (to, text, more) => manage(to, 'GET', `search?q=${q(text)}`, more);
/** The files that were changed last. */
export const createFolder = (to, path, more) => manage(to, 'POST', 'folders', { ...more, body: { path } });
export const move = (to, from, into, more) => manage(to, 'POST', 'move', { ...more, body: { from, to: into } });
export const remove = (to, path, more) => manage(to, 'DELETE', `items?path=${q(path)}`, more);
/** Changes who can open a file with a link: `{ off }`, `{ expires, password }`, or null for everybody who has it. */
export function changeLink(to, path, wish, more) {
  return oldServer(wish ? manage(to, 'PUT', 'link', { ...more, body: { path, ...wish } }) : manage(to, 'DELETE', `link?path=${q(path)}`, more), 'links could end or have a password');
}

/** Throws with better words when the server doesn't know something yet. */
const oldServer = (work, before = 'links could have their own domain') => work.catch((err) => { if (err.code === 'old') throw coded('old', new Problem('This server is too old for that', `It runs a DevDrop from before ${before}.`, 'Update DevDrop on the server. Run "sudo devdrop update" there, or type upgrade in the console of its panel. If that isn\'t known there, choose Reinstall Server.')); throw err; });

// ---------- several files and folders behind one link ----------
const sharing = (work) => oldServer(work, 'files could be shared together');
/** `links` are the single files whose link ends or needs a password. A server from before that list doesn't mention them. */
export const shares = async (to, more) => { const { items, links = [], requests = [] } = await sharing(manage(to, 'GET', 'shares', more)); return { items, links, requests }; };
export const addShare = (to, { paths, name, expires, password, address }, more) => sharing(manage(to, 'POST', 'shares', { ...more, body: { paths, name, expires, password, address } }));
/** A link that others can put files into a folder with. It's changed and removed like the ones above. */
export async function addRequest(to, { path, name, expires, password, address, types, most, folders }, more) {
  const made = await oldServer(manage(to, 'POST', 'requests', { ...more, body: { path, name, expires, password, address, types, most, folders } }), 'links could ask for files');
  if (made.folders || !(types || most || folders?.length)) return made;
  await removeShare(to, made.id, more); // It would take every file, and that isn't what was asked for.
  return oldServer(Promise.reject(coded('old', new Error())), 'links could ask for folders and kinds of files');
}
/** What isn't mentioned stays: `name`, `expires`, `password`, `address` and `off`. */
export const changeShare = (to, id, wish, more) => sharing(manage(to, 'PUT', `shares/${q(id)}`, { ...more, body: wish }));
export const removeShare = (to, id, more) => sharing(manage(to, 'DELETE', `shares/${q(id)}`, more));

// ---------- a domain for links ----------
const isPrivate = (ip) => /^(10|127|169\.254|192\.168|172\.(1[6-9]|2\d|3[01]))\.|^(::1|f[cd]|fe80)/i.test(ip);
/** What links begin with now, and what a domain has to point to: the server's IP address, or its domain. */
export async function address(to, more) {
  const now = await oldServer(manage(to, 'GET', 'address', more));
  const host = new URL(to.address).hostname.replace(/^\[|\]$/g, '');
  const [first] = isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true }).catch(() => []);
  return { ...now, target: isIP(host) ? { type: isIP(host) === 6 ? 'AAAA' : 'A', value: host } : { type: 'CNAME', value: host }, near: !first || isPrivate(first.address) };
}
/** Asks an address who's there. Nothing secret is sent, so any certificate is fine for that, and `trusted` tells if browsers accept it. */
function whoIs(url, { lookup, signal }) {
  return new Promise((resolve, reject) => {
    const req = https.get(`${url}/.well-known/devdrop`, { rejectUnauthorized: false, agent: false, lookup, signal, timeout: 30_000 }, (res) => {
      const trusted = res.socket.authorized;
      let text = '';
      res.setEncoding('utf8').on('data', (d) => { text += d; if (text.length > 1000) res.destroy(); }).on('close', () => resolve({ text, trusted })).on('error', () => {});
    });
    req.on('timeout', () => req.destroy(Object.assign(new Error('It didn\'t answer'), { name: 'TimeoutError' }))).on('error', reject);
  });
}
/** The domain somebody typed. A port is only kept when it was typed. */
function domainOf(text) {
  const typed = String(text ?? '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  try { const url = new URL(`https://${typed}`); if (typed && url.pathname === '/' && !url.search && !url.hash && !url.username && url.hostname.includes('.') && !isIP(url.hostname) && !url.hostname.startsWith('[')) return url; } catch { /* Not an address. */ }
  throw new Problem('This domain can\'t be used', '', 'Type a domain or subdomain, such as files.example.com');
}
/** A name at DuckDNS, typed with or without the rest of its address. */
function duckOf(text) {
  const name = String(text).trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/+$/, '').replace(/\.duckdns\.org$/, '');
  if (/^[a-z\d-]{1,63}$/.test(name)) return name;
  throw new Problem('This isn\'t a name at DuckDNS', '', 'Type the name you added there, such as my-files');
}
const NO_CERTIFICATE = {
  cloudflare_token: REFUSED.cloudflare_token,
  cloudflare_zone: ({ host }) => [`Cloudflare doesn't know ${host}`, 'The domain isn\'t in that account, or the token isn\'t for it.', 'In Cloudflare, add the domain first. Then make a token with the template "Edit zone DNS" and choose the domain in it.'],
  cloudflare_pending: () => ['This domain isn\'t active at Cloudflare yet', '', 'Where you bought it, set the name servers that Cloudflare shows. It can take some hours until that works.'],
  cloudflare_taken: ({ host, detail }) => [`${host} is used for something else`, `Its record at Cloudflare leads to ${detail}.`, 'Choose another subdomain, or delete that record in Cloudflare if you don\'t need it.'],
  cloudflare_failed: ({ detail }) => ['Cloudflare refused the change', detail, 'Check that the token was made with the template "Edit zone DNS".'],
  duckdns_token: REFUSED.duckdns_token,
  duckdns_record: ({ host, duck, detail }) => ['The second record isn\'t there yet', detail ? `_acme-challenge.${host} leads to ${detail}.` : `There is no CNAME record for _acme-challenge.${host}.`, `At your domain provider, let it lead to ${duck}.duckdns.org. If you just added it, wait a few minutes and try again.`],
  duckdns_failed: ({ detail }) => ['DuckDNS didn\'t answer', detail, 'Try again in a few minutes.'],
  certificate_failed: ({ detail }) => ['The server couldn\'t get a certificate', detail, 'Check that the server can reach the internet, then try again in an hour. Too many tries are blocked for a while.'],
};
/** A server that does HTTPS itself gets a certificate that browsers know. It makes the records for that at Cloudflare, or uses a name at DuckDNS that the domain already leads to. */
async function getCertificate(to, url, token, duck, { pause, ...more }) {
  const { target, certificate: can } = await address(to, more);
  // An older server would take the token for one of Cloudflare, and send it there.
  if (duck && !can?.ways?.includes('duckdns')) await oldServer(Promise.reject(coded('old', new Error())), 'domains could stay at any provider');
  let { certificate } = await manage(to, 'POST', 'address/certificate', { ...more, body: { url, token, target, ...(duck && { duck }) } });
  for (const ends = Date.now() + 5 * 60_000; certificate.busy; ({ certificate } = await manage(to, 'GET', 'address', more))) {
    if (Date.now() > ends) throw new Problem('The server is still waiting for its certificate', '', 'Try again in a few minutes.');
    await new Promise((r) => { setTimeout(r, pause); });
  }
  if (certificate.problem) throw new Problem(...(NO_CERTIFICATE[certificate.problem.code] ?? NO_CERTIFICATE.certificate_failed)(certificate.problem));
}
/** Makes links begin with a domain, once it's sure that it leads to this server. The first time, the server gets a certificate for it meanwhile. */
export async function useDomain(to, text, { lookup, token, duck, patience = 60_000, pause = 3000, ...more } = {}) {
  const { hostname, port, origin } = domainOf(text);
  if (token) await getCertificate(to, origin, token.trim(), duck && duckOf(duck), { pause, ...more });
  const { proof } = await oldServer(manage(to, 'POST', 'address/try', { ...more, body: { url: origin } }));
  const { port: usual } = new URL(to.address);
  // A server that does HTTPS itself has the same port with every domain.
  const places = port || !usual ? [origin] : [origin, `https://${hostname}:${usual}`];
  const ends = Date.now() + patience;
  for (;;) {
    let problem = null;
    let waiting = false;
    for (const url of places) {
      try {
        const { text: said, trusted } = await whoIs(url, { lookup, signal: more.signal });
        if (said === proof) return { ...await manage(to, 'PUT', 'address', { ...more, body: { url } }), trusted };
        problem ??= new Problem('This domain leads to another server', `Something answers at ${url}, but it isn't this DevDrop.`, 'Check the record at your domain provider. After a change, it can take up to an hour until everybody sees it.');
      } catch (err) {
        if (more.signal?.aborted || err instanceof Problem) throw err;
        const code = err.code ?? '';
        // A record that was made just now may not be known everywhere yet.
        if ((!token || duck) && (code === 'ENOTFOUND' || code === 'ENODATA')) throw new Problem('This domain doesn\'t lead anywhere yet', `There is no record for ${hostname}.`, 'Add the record at your domain provider, wait a few minutes, then try again.');
        waiting = true;
        problem = new Problem('This domain doesn\'t answer yet', isCertificate(code) || code === 'EPROTO' ? 'The server has no certificate for it yet.' : `${url} said ${code || err.message}.`, `Check that the record points to this server and that ${usual ? `port ${usual} is` : 'ports 80 and 443 are'} open there. If you just added it, wait a few minutes and try again.`);
      }
    }
    if (!waiting || Date.now() + pause > ends) throw problem;
    await new Promise((r) => { setTimeout(r, pause); });
  }
}
export const usualAddress = (to, more) => oldServer(manage(to, 'DELETE', 'address', more));

// ---------- older versions ----------
const older = (work) => oldServer(work, 'older versions could be put back');
export const versions = (to, path, more) => older(manage(to, 'GET', `versions?path=${q(path)}`, more));
export const useVersion = (to, path, old, more) => older(manage(to, 'POST', `versions/${q(old)}/use`, more));

export const trash = (to, more) => manage(to, 'GET', 'trash', more);
export const restore = (to, id, more) => manage(to, 'POST', `trash/${q(id)}/restore`, more);
export const purge = (to, id, more) => manage(to, 'DELETE', id === undefined ? 'trash' : `trash/${q(id)}`, more);

const IDLE = 60_000; // How long a transfer may stand still.
function counted(onBytes) { return new Transform({ transform(chunk, _, next) { onBytes(chunk.length); next(null, chunk); } }); }
/** A request that isn't sent yet. Nothing of it is kept in memory, and redirects aren't followed. */
async function open(to, method, path, headers, signal) {
  const trusted = await trust(to, signal);
  const url = new URL(`${to.address}/${path}`);
  const web = url.protocol === 'https:' ? https : http;
  // Each has a line of its own that stays open, or a server that refuses a file would close it before its reason has come through.
  const agent = new web.Agent({ keepAlive: true, ...trusted });
  const out = web.request(url, { method, agent, signal, headers: { Authorization: `Bearer ${opened(to.secret).token}`, ...headers } });
  out.once('close', () => agent.destroy());
  out.setTimeout(IDLE, () => out.destroy(Object.assign(new Error('It stood still for too long'), { name: 'TimeoutError' })));
  return out;
}

/** Sends `body`, which has to be exactly `size` bytes. */
export async function upload(to, { path, body, size, conflict, version, signal, onBytes = () => {} }) {
  let through;
  body.on('error', () => {}); // It can break before the request below listens to it.
  try {
    await trust(to, signal);
    if (body.errored) throw body.errored;
    const out = await open(to, 'PUT', `api/content?path=${q(path)}&conflict=${q(conflict)}${version ? `&version=${q(version)}` : ''}`, { 'Content-Type': 'application/octet-stream', 'Content-Length': size }, signal);
    const { status, headers, answer } = await new Promise((resolve, reject) => {
      out.on('response', (res) => {
        // A refusal can come before everything is sent. Its reason is what counts, not that the connection closes then.
        readJson(res).catch(() => null).then((answer) => resolve({ status: res.statusCode, headers: res.headers, answer }));
      });
      out.on('error', reject);
      // Not pipeline(), because that would close `body` too, and with it the line to whoever has to hear what went wrong.
      through = counted(onBytes);
      body.on('error', reject).pipe(through).pipe(out);
    }).finally(() => { if (through) body.unpipe(through); });
    judge(status, answer, { location: headers.location, address: to.address });
    if (status !== 201 || !answer?.path) throw OLD();
    return answer;
  } catch (err) { throw err instanceof Problem || signal?.aborted ? err : coded('lost', unreachable(err)); }
}

/**
 * Writes a file into `sink(start)`, which opens where to write from byte `start`. With `from` and `version`, only the rest is asked for,
 * if the file is still the same. With `old`, it's that older version. Returns the size of the whole file.
 */
export async function download(to, { path, old, from = 0, version, sink, signal, onStart = () => {}, onBytes = () => {} }) {
  let res;
  try {
    const out = await open(to, 'GET', old ? `api/versions/${q(old)}/content` : `api/content?path=${q(path)}`, from && version ? { Range: `bytes=${from}-`, 'If-Range': version } : {}, signal);
    res = await new Promise((resolve, reject) => {
      out.on('response', resolve).on('error', reject).end();
    });
    if (![200, 206].includes(res.statusCode)) {
      judge(res.statusCode, await readJson(res), { location: res.headers.location, address: to.address });
      throw OLD();
    }
    const start = res.statusCode === 206 ? from : 0;
    const size = start + Number(res.headers['content-length']);
    if (!Number.isFinite(size) || (start && Number(/^bytes (\d+)-/.exec(res.headers['content-range'] ?? '')?.[1]) !== start)) throw OLD();
    onStart({ start, size, version: res.headers['last-modified'], edition: res.headers['x-version'] ?? null });
    await pipeline(res, counted(onBytes), sink(start));
    return size;
  } catch (err) { res?.destroy(); throw err instanceof Problem || signal?.aborted ? err : coded('lost', unreachable(err)); }
}
/** Where a redirect leads, without anything secret that may be in it. */
function place(location, from) { try { const to = new URL(location, from); return to.origin + to.pathname; } catch { return 'an address that can\'t be read'; } }
