// What Google Drive and OneDrive have in common: staying signed in, asking questions, and sending large files in parts.
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { Problem } from '../../shared/problem.js';
import { coded } from '../../shared/coded.js';

/** Google wants parts in steps of 256 KB, and Microsoft in steps of 320 KB. This is both. */
const PART = 5 * 1024 * 1024;
const TRIES = 4;
/** Tests make this shorter. */
export const pace = { wait: 500 };
const ANSWER = 60_000; // How long a service may take to begin its answer.
const IDLE = 60_000; // How long a download may stand still.
const SENDING = 5 * 60_000; // How long one part may take.

const temporary = (status) => status === 408 || status === 429 || status >= 500;
const cancel = (res) => res?.body?.cancel().catch(() => {});
const lost = (service, err) => coded('lost', new Problem(`${service.name} can't be reached`, err?.cause?.message ?? '', 'Check your internet connection, then try again.'));
export const again = (service) => coded('token', new Problem(`Sign in to ${service.name} again`, 'It doesn\'t accept the saved sign-in any more. That happens when it wasn\'t used for a long time, the password was changed, or access was taken away.', 'Go to Files, open it there and choose Sign in.'));

/** What the answers of both mean for somebody who looks at the app. */
export const REASONS = {
  not_found: () => coded('not_found', new Problem('This isn\'t there any more', 'It may have been moved or deleted meanwhile.')),
  exists: () => coded('exists', new Problem('Something with this name is there already', '', 'Choose another name.')),
  folder_exists: () => coded('folder_exists', new Problem('A folder with this name is there already', '', 'Choose another name.')),
  changed: () => coded('changed', new Problem('This file was changed meanwhile', 'Somebody else saved it, or it was moved or deleted.', 'Save yours under another name, or open the file again.')),
  into_itself: () => coded('into_itself', new Problem('A folder can\'t be moved into itself', '', 'Choose another folder.')),
  bad_name: () => coded('bad_name', new Problem('This name can\'t be used', '', 'Choose another name.')),
  full: (service) => coded('disk_full', new Problem(`Your ${service.name} is full`, '', 'Delete something there and empty its trash, or get more space.')),
  locked: () => new Problem('This file is being used', 'It\'s open in another program, or somebody else is working on it.', 'Close it there, then try again.'),
  busy: (service) => new Problem(`${service.name} is getting too many questions`, '', 'Wait a minute, then try again.'),
};
/** Only looks at an answer that isn't a good one. */
export function reason(service, status, body) {
  const { code, message = '', errors } = body?.error ?? {};
  const why = errors?.[0]?.reason ?? code;
  if (/storageQuotaExceeded|quotaLimitReached/.test(why) || status === 507) return REASONS.full(service);
  if (/cannotDownloadAbusiveFile/.test(why)) return new Problem(`${service.name} thinks this file is dangerous`, 'It found a virus or something else that\'s harmful in it, so it doesn\'t give it out.');
  if (status === 401) return again(service);
  if (status === 404 || status === 410) return REASONS.not_found();
  if (status === 409) return REASONS.exists();
  if (status === 412) return REASONS.changed();
  if (status === 423) return REASONS.locked();
  if (status === 429) return REASONS.busy(service);
  if (status >= 500) return coded('lost', new Problem(`${service.name} has a problem`, `It answered with ${status}.`, 'Try again in a while.'));
  if (status === 403) return new Problem(`${service.name} doesn't allow this`, message);
  if (status === 400 && /name/i.test(`${code} ${message}`)) return REASONS.bad_name();
  return new Problem(`${service.name} couldn't do this`, message || `It answered with ${status}.`);
}

/** `limit` is for the wait for an answer, not for a long download after it. */
async function send(service, url, { signal, limit = ANSWER, ...options }) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), limit);
  try { return await fetch(url, { redirect: 'manual', ...options, signal: signal ? AbortSignal.any([signal, stop.signal]) : stop.signal }); } catch (err) {
    if (signal?.aborted) throw err;
    throw lost(service, err);
  } finally { clearTimeout(timer); }
}

// ---------- staying signed in ----------
/** Trades the code of a sign-in, or the saved token, for one that works for an hour. */
export async function tokens(service, grant, { signal } = {}) {
  const { id, secret } = service.client();
  const res = await send(service, service.tokenUrl, { method: 'POST', body: new URLSearchParams({ client_id: id, ...(secret && { client_secret: secret }), ...grant }), signal });
  const body = await res.json().catch(() => ({}));
  if (res.ok && body.access_token) return body;
  if (['invalid_grant', 'interaction_required'].includes(body.error)) throw again(service);
  if (temporary(res.status)) throw reason(service, res.status, null);
  throw new Problem(`${service.name} refused the sign-in`, `It said ${/^\w{1,60}$/.test(body.error) ? body.error : res.status}.`, 'Try again. If it keeps happening, there may be a newer version of DevDrop.');
}
/** Remembers the short one in memory only. `to.memory` belongs to one connection. */
export function remember(to, { access_token: value, expires_in: seconds }) { to.memory.access = { value, until: Date.now() + (Number(seconds) - 60) * 1000 }; }

async function renew(service, to) {
  const { memory } = to;
  const got = await tokens(service, { grant_type: 'refresh_token', refresh_token: memory.refresh ?? to.secret });
  remember(to, got);
  // Microsoft gives a new one every time, and the old one stops working after a while.
  if (got.refresh_token && got.refresh_token !== (memory.refresh ?? to.secret)) { memory.refresh = got.refresh_token; await to.keep(got.refresh_token); }
}
async function access(service, to) {
  const { memory } = to;
  if (!(memory.access?.until > Date.now())) await (memory.renewing ??= renew(service, to).finally(() => { memory.renewing = null; })); // Questions at the same moment share one.
  return memory.access.value;
}

async function slowDown(res) {
  if (res.status === 429) return true;
  if (res.status !== 403) return false; // Google says it with this one too.
  const body = await res.clone().json().catch(() => null);
  return /rateLimitExceeded/i.test(body?.error?.errors?.[0]?.reason);
}
/** Asks as the person of a connection. The token only ever goes to the service itself: `url` has to be one of its own addresses. */
export async function ask(service, to, url, { headers, json, signal, method = json ? 'POST' : 'GET', fine = () => false, ...options } = {}) {
  if (new URL(url).origin !== service.origin) throw new Error('A token never goes to another address');
  let renewed = false;
  for (let tries = 0; ; tries++) {
    const token = await access(service, to);
    const res = await send(service, url, { method, signal, headers: { ...(json && { 'Content-Type': 'application/json' }), ...headers, Authorization: `Bearer ${token}` }, ...(json && { body: JSON.stringify(json) }), ...options });
    if (res.ok || fine(res.status)) return res;
    if (res.status === 401 && !renewed) { await cancel(res); if (to.memory.access?.value === token) to.memory.access = null; renewed = true; continue; }
    // Only questions are asked again after an error of the service. Something that changes files may have worked.
    if (tries < TRIES && (await slowDown(res) || (method === 'GET' && res.status >= 500))) {
      await cancel(res);
      await sleep(Math.min(Number(res.headers.get('retry-after')) * 1000 || pace.wait * 2 ** tries, 15_000), null, { signal });
      continue;
    }
    throw reason(service, res.status, await res.json().catch(() => null));
  }
}
export const askJson = async (...all) => (await ask(...all)).json();

// ---------- down ----------
/** Gets a file from an address that a service made for this one download. No token goes along. */
export async function fetchFile(service, url, { signal, from = 0 }) {
  if (new URL(url).protocol !== 'https:') throw new Error('Files only come over a secure line');
  const res = await send(service, url, { signal, redirect: 'follow', headers: { 'Accept-Encoding': 'identity', ...(from && { Range: `bytes=${from}-` }) } });
  if (res.ok) return res;
  await cancel(res);
  throw coded('lost', new Problem(`${service.name} didn't give out the file`, `It answered with ${res.status}.`, 'Try again.'));
}
const SMALL = 3 * 1024 * 1024;
/** A small picture of a file, from an address that a service made for it, or null. It's never worth an error. */
export async function fetchPicture(service, url, { signal } = {}) {
  try {
    const res = await fetchFile(service, url, { signal });
    const parts = [];
    let got = 0;
    for await (const part of res.body) { got += part.length; if (got > SMALL) return null; parts.push(part); }
    return Buffer.concat(parts);
  } catch { return null; }
}
/** Writes an answer into `sink`. Returns how many bytes came. */
export async function receive(service, res, { sink, start = 0, signal, onBytes = () => {} }) {
  let got = start;
  const idle = new AbortController();
  let timer;
  const watch = () => { clearTimeout(timer); timer = setTimeout(() => idle.abort(), IDLE); };
  watch();
  const count = new Transform({ transform(part, _, next) { watch(); got += part.length; onBytes(part.length); next(null, part); } });
  try { await pipeline(res.body ?? [], count, sink(start), { signal: signal ? AbortSignal.any([signal, idle.signal]) : idle.signal }); } catch (err) {
    if (signal?.aborted) throw err;
    if (err.code === 'ENOSPC' || err.path) throw new Problem('The file couldn\'t be saved on this computer', err.code === 'ENOSPC' ? 'The disk is full.' : err.message, 'Check the folder for downloads, then try again.');
    if (err instanceof Problem) throw err;
    throw lost(service, err);
  } finally { clearTimeout(timer); }
  return got;
}

// ---------- up ----------
/** Makes equal parts of a stream, so only one of them is in memory. The stream itself stays open, for whoever has to hear what went wrong. */
async function* partsOf(body, most = PART) {
  let [held, length] = [[], 0];
  for await (let some of body.iterator({ destroyOnReturn: false })) {
    while (length + some.length >= most) {
      yield Buffer.concat([...held, some.subarray(0, most - length)]);
      some = some.subarray(most - length);
      [held, length] = [[], 0];
    }
    if (some.length) { held.push(some); length += some.length; }
  }
  if (length) yield Buffer.concat(held);
}

/**
 * Sends `body` to an address that a service made for this one file, and returns what it says about the file.
 * A part that broke off goes on from the last byte that arrived. The address itself is the permission, so no token goes along.
 * `asks` is how each service is asked how far it got.
 */
export async function sendParts(service, url, { body, size, signal, asks, onBytes = () => {} }) {
  if (new URL(url).protocol !== 'https:') throw new Error('Files only go over a secure line');
  let start = 0;
  let done = null;
  try {
    for await (const part of partsOf(body)) {
      const end = start + part.length;
      if (end > size || done) throw new Problem('This file was changed while it was being sent', '', 'Try again.');
      let from = start;
      for (let wrong = 0; from < end;) {
        let res = await send(service, url, { method: 'PUT', headers: { 'Content-Range': `bytes ${from}-${end - 1}/${size}` }, body: part.subarray(from - start), signal, limit: SENDING }).catch((err) => { if (signal?.aborted) throw err; return null; });
        if (!res || temporary(res.status)) {
          await cancel(res);
          if (++wrong > TRIES) throw lost(service);
          await sleep(pace.wait * 2 ** wrong, null, { signal });
          res = await send(service, url, { ...asks(size), signal }).catch((err) => { if (signal?.aborted) throw err; return null; });
          if (!res || temporary(res.status)) { await cancel(res); continue; }
        }
        if (res.status === 308 || res.status === 202 || res.ok) {
          const answer = res.status === 308 ? null : await res.json().catch(() => null);
          if (res.status !== 308 && answer?.id) { done = answer; onBytes(end - from); break; }
          // Google says it in a header, and Microsoft in the answer.
          const next = answer ? Number.parseInt(answer.nextExpectedRanges?.[0], 10) : Number(/-(\d+)$/.exec(res.headers.get('range') ?? '')?.[1] ?? -1) + 1;
          if (!(next >= start && next <= end)) throw coded('lost', new Problem(`${service.name} lost a part of the file`, '', 'Try again.'));
          if (next <= from && ++wrong > TRIES) throw lost(service);
          if (next > from) onBytes(next - from);
          from = next;
        } else if ([404, 410, 416].includes(res.status)) { await cancel(res); throw coded('lost', new Problem(`${service.name} stopped the upload`, '', 'Try again.')); } else throw reason(service, res.status, await res.json().catch(() => null));
      }
      start = end;
    }
    if (!done) throw coded('lost', new Problem('The upload ended too early', '', 'Try again.'));
    return done;
  } catch (err) {
    // Gives back the space that was set aside for it.
    if (!done) fetch(url, { method: 'DELETE', signal: AbortSignal.timeout(10_000) }).then(cancel, () => {});
    throw err;
  }
}
