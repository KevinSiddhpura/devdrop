// Talking to a DevDrop backend that somebody hosts. The token only ever goes to the address it was saved for.
import { Problem } from '../shared/problem.js';

const TIMEOUT = 15_000;
const LARGEST = 1024 * 1024;
const LOCAL = ['localhost', '127.0.0.1', '[::1]'];

/** Turns what somebody typed into the address that's kept. Without HTTPS, anyone on the way could read the token. */
export function parseAddress(text) {
  const typed = String(text ?? '').trim();
  if (!typed) throw new Problem('Fill in the address of your server', '', 'It looks like https://files.example.com');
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
  const code = err.cause?.code ?? err.code ?? '';
  if (err.name === 'TimeoutError') return new Problem(...pair(CODES.UND_ERR_CONNECT_TIMEOUT));
  if (isCertificate(code)) return new Problem('The server\'s security certificate can\'t be trusted', `The check said ${code}.`, 'Nothing was sent. Renew or repair the certificate on the server, for example with Certbot.');
  return CODES[code] ? new Problem(...pair(CODES[code])) : new Problem('The server can\'t be reached', err.cause?.message ?? err.message, 'Check the address and your internet connection.');
}
const pair = ([title, fix]) => [title, '', fix];

async function readJson(res) {
  const parts = [];
  let got = 0;
  for await (const part of res.body ?? []) {
    got += part.length;
    if (got > LARGEST) throw new Problem('This isn\'t a DevDrop server', 'Its answer is much longer than it should be.', 'Check the address.');
    parts.push(part);
  }
  try { return JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { return null; }
}

/** Signs in and asks how much is stored there. Throws a Problem when that doesn't work. */
export async function inspect({ address, secret }, { signal, timeout = TIMEOUT } = {}) {
  const limit = AbortSignal.timeout(timeout);
  let res;
  let answer;
  try {
    // A redirect isn't followed, because the token would go along to wherever it leads.
    res = await fetch(`${address}/storage`, { redirect: 'manual', headers: { Authorization: `Bearer ${secret}`, Accept: 'application/json' }, signal: signal ? AbortSignal.any([signal, limit]) : limit });
    answer = await readJson(res);
  } catch (err) { throw err instanceof Problem ? err : unreachable(err); }
  if (res.status >= 300 && res.status < 400) throw new Problem('This address leads to another one', `It points to ${place(res.headers.get('location'), address)}.`, 'If that\'s your server, use that address instead.');
  if (res.status === 401) throw new Problem('The server doesn\'t accept this token', '', 'Copy AUTH_TOKEN from the .env file on your server.');
  if (res.status === 403) throw new Problem('This token isn\'t allowed to manage files', 'It may be the one that can only upload.', 'Use AUTH_TOKEN from the .env file on your server, not UPLOAD_TOKEN.');
  if (res.status === 429) throw new Problem('The server is blocking this computer for now', 'There were too many tries in a short time.', 'Wait 15 minutes, then try again.');
  if (res.status >= 500) throw new Problem('The server has a problem', `It answered with ${res.status}.`, 'Check that DevDrop is running there, and look at its log.');
  if (!res.ok || !Number.isFinite(answer?.totalFiles) || !Number.isFinite(answer.totalSize)) throw new Problem('This isn\'t a DevDrop server', 'Something answers, but not the way DevDrop does.', 'Check the address. If it\'s right, update DevDrop on the server.');
  return { files: answer.totalFiles, size: answer.totalSize, largest: Number.isFinite(answer.maxFileSize) ? answer.maxFileSize : null };
}
/** Where a redirect leads, without anything secret that may be in it. */
function place(location, from) { try { const to = new URL(location, from); return to.origin + to.pathname; } catch { return 'an address that can\'t be read'; } }
