// Stands in for Google and Microsoft by replacing fetch, so testing never reaches them. It keeps files in memory, and is strict
// about what the real ones insist on: PKCE, tokens only at the right address, sizes of parts, and names.
import { createHash, randomUUID } from 'node:crypto';
import { pace } from '../../src/connections/clouds/web.js';

const GOOGLE = 'application/vnd.google-apps';
const FOLDER = `${GOOGLE}.folder`;
const md5 = (body) => createHash('md5').update(body).digest('hex');
const json = (body, status = 200, headers = {}) => new Response(body === null ? null : JSON.stringify(body), { status, headers });
const no = (status, code, message = code) => json({ error: { code, message, errors: [{ reason: code }] } }, status);

export const now = { codes: new Map(), drives: new Map(), access: new Map(), refresh: new Map(), sessions: new Map(), links: new Map(), revoked: [], calls: [], next: [], count: 0, page: 3 };
/** What the next matching question gets instead of an answer: { match, status, headers, body } or { match, broken: true }. */
export const failNext = (...all) => now.next.push(...all);
export function begin() {
  pace.wait = 1;
  Object.assign(process.env, { DEVDROP_GOOGLE_CLIENT_ID: 'google-id', DEVDROP_GOOGLE_CLIENT_SECRET: 'google-secret', DEVDROP_MICROSOFT_CLIENT_ID: 'microsoft-id' });
}
const made = (what) => `${what}${++now.count}`;

/** The files of a person, as id -> file. */
export function drive(user) {
  if (!now.drives.has(user)) now.drives.set(user, new Map([['ROOT', { id: 'ROOT', name: 'root', folder: true, body: Buffer.alloc(0) }]]));
  return now.drives.get(user);
}
export function put(user, { parent = 'ROOT', body = '', ...file }) {
  const one = { id: made('item'), parent, type: 'text/plain', edition: 1, changed: '2026-12-01T10:00:00.000Z', order: ++now.count, ...file, body: Buffer.from(body) };
  drive(user).set(one.id, one);
  return one;
}
/** Does what the page of Google or Microsoft does: gives a code to the address that asked, and returns what the browser then shows. */
export async function allow(url, user, { scope, error } = {}) {
  const q = new URL(url).searchParams;
  const code = made('code');
  now.codes.set(code, { user, challenge: q.get('code_challenge'), back: q.get('redirect_uri'), scope: scope ?? q.get('scope'), client: q.get('client_id') });
  const back = `${q.get('redirect_uri').replace('localhost', '127.0.0.1')}/?${new URLSearchParams({ state: q.get('state'), ...(error ? { error } : { code }) })}`;
  return { back, host: new URL(q.get('redirect_uri')).host };
}

const real = globalThis.fetch;
globalThis.fetch = async (input, options = {}) => {
  const url = new URL(input);
  const answer = { 'https://oauth2.googleapis.com': googleAuth, 'https://www.googleapis.com': google, 'https://login.microsoftonline.com': microsoftAuth, 'https://graph.microsoft.com': graph, 'https://upload.example': session, 'https://download.example': link, 'https://lh3.googleusercontent.com': link }[url.origin];
  if (!answer) { if (!['127.0.0.1', 'localhost'].includes(url.hostname)) throw new Error(`Nothing may ask ${url.origin}`); return real(input, options); }
  options.signal?.throwIfAborted();
  const asked = { url, method: options.method ?? 'GET', headers: new Headers(options.headers), body: options.body };
  now.calls.push(asked);
  const at = now.next.findIndex(({ match }) => match.test(`${asked.method} ${url.href}`));
  if (at >= 0) {
    const [f] = now.next.splice(at, 1);
    if (f.broken) throw new TypeError('fetch failed');
    return json(f.body ?? { error: { message: 'pretend' } }, f.status, f.headers);
  }
  return answer(asked);
};

// ---------- signing in ----------
function auth({ body: form }, { client, secret, turns }) {
  if (form.get('client_id') !== client || (form.get('client_secret') ?? '') !== secret) return json({ error: 'invalid_client' }, 401);
  let [user, scope] = [];
  if (form.get('grant_type') === 'authorization_code') {
    const given = now.codes.get(form.get('code'));
    now.codes.delete(form.get('code'));
    if (!given || given.client !== client || given.back !== form.get('redirect_uri') || given.challenge !== createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url')) return json({ error: 'invalid_grant' }, 400);
    ({ user, scope } = given);
  } else {
    user = now.refresh.get(form.get('refresh_token'));
    if (!user) return json({ error: 'invalid_grant' }, 400);
    if (turns) now.refresh.delete(form.get('refresh_token'));
  }
  const access = made('access-');
  now.access.set(access, `${client}:${user}`);
  const lasting = scope || turns ? made('refresh-') : null;
  if (lasting) now.refresh.set(lasting, user);
  return json({ access_token: access, expires_in: 3600, ...(scope && { scope }), ...(lasting && { refresh_token: lasting }) });
}
function googleAuth(asked) {
  if (asked.url.pathname === '/revoke') { now.revoked.push(asked.body.get('token')); now.refresh.delete(asked.body.get('token')); return json({}); }
  return auth(asked, { client: 'google-id', secret: 'google-secret', turns: false });
}
const microsoftAuth = (asked) => auth(asked, { client: 'microsoft-id', secret: '', turns: true });
function who(asked, client) { const [of, user] = (now.access.get(asked.headers.get('authorization')?.slice(7)) ?? '').split(/:(.*)/); return of === client ? user : null; }

function content(body, headers) {
  const from = Number(/^bytes=(\d+)-$/.exec(headers.get('range') ?? '')?.[1] ?? 0);
  const some = body.subarray(from);
  return new Response(some, { status: from ? 206 : 200, headers: { 'Content-Length': String(some.length), ...(from && { 'Content-Range': `bytes ${from}-${body.length - 1}/${body.length}` }) } });
}
const change = (file, body) => Object.assign(file, { older: [...file.older ?? [], { id: made('v'), body: file.body, changed: file.changed }], body: Buffer.from(body), edition: file.edition + 1 });

// ---------- Google Drive ----------
const googleFile = (f) => ({
  id: f.id, name: f.name, mimeType: f.folder ? FOLDER : f.type, createdTime: new Date(1.7e12 + (f.order ?? 0) * 1000).toISOString(), modifiedTime: f.changed, webViewLink: `https://drive.google.com/${f.id}`, trashed: Boolean(f.trashed), explicitlyTrashed: Boolean(f.trashed),
  ...(f.parent && { parents: [f.parent] }), ...(f.picture && { thumbnailLink: `https://lh3.googleusercontent.com/${f.id}=s220` }), ...(!f.folder && !f.type.startsWith(GOOGLE) && { size: String(f.body.length), md5Checksum: md5(f.body) }), ...(f.target && { shortcutDetails: { targetId: f.target.id, targetMimeType: f.target.folder ? FOLDER : f.target.type } }),
});
function google(asked) {
  const { url, method, headers } = asked;
  const user = who(asked, 'google-id');
  if (!user) return no(401, 'authError');
  const files = drive(user);
  const at = (id) => files.get(id === 'root' ? 'ROOT' : id);
  const said = () => JSON.parse(asked.body);
  const list = [...files.values()].filter((f) => f.parent);
  if (url.pathname === '/drive/v3/about') return json({ user: { permissionId: `g-${user}`, emailAddress: user }, storageQuota: { usage: String(list.reduce((n, f) => n + f.body.length, 0)), limit: '16106127360' } });

  const up = /^\/upload\/drive\/v3\/files(?:\/([^/]+))?$/.exec(url.pathname);
  if (up) {
    const target = up[1] && at(up[1]);
    if (url.searchParams.get('uploadType') === 'media') return json(googleFile(change(target, asked.body)));
    if (method !== (target ? 'PATCH' : 'POST')) return no(400, 'badMethod');
    const { name, parents } = said();
    const id = randomUUID();
    now.sessions.set(id, { google: true, body: Buffer.alloc(0), finish: (body) => googleFile(target ? change(target, body) : put(user, { name, parent: at(parents[0]).id, body, type: 'application/octet-stream' })) });
    return json({}, 200, { Location: `https://upload.example/${id}` });
  }
  if (url.pathname === '/drive/v3/files' && method === 'POST') { const { name, mimeType, parents } = said(); return json(googleFile(put(user, { name, parent: at(parents[0]).id, folder: mimeType === FOLDER, type: mimeType }))); }
  if (url.pathname === '/drive/v3/files/trash' && method === 'DELETE') { for (const f of list) if (f.trashed) files.delete(f.id); return json(null, 204); }
  if (url.pathname === '/drive/v3/files') {
    const q = url.searchParams.get('q');
    const text = (s) => s.replace(/\\(.)/g, '$1');
    const STR = '((?:[^\'\\\\]|\\\\.)*)';
    const inside = new RegExp(`^'${STR}' in parents(?: and name = '${STR}')? and trashed = false$`).exec(q);
    const has = new RegExp(`^name contains '${STR}' and trashed = false$`).exec(q);
    if (q === `'me' in owners and mimeType != '${FOLDER}' and mimeType != 'application/vnd.google-apps.shortcut' and trashed = false` && url.searchParams.get('orderBy') === 'modifiedTime desc') return json({ files: list.filter((f) => !f.folder && !f.trashed).map(googleFile).sort((a, b) => b.modifiedTime.localeCompare(a.modifiedTime)).slice(0, Number(url.searchParams.get('pageSize'))) });
    if (!inside && !has && q !== 'trashed = true and \'me\' in owners') return no(400, 'invalid', `Invalid query ${q}`);
    const found = list.filter((f) => (inside ? !f.trashed && f.parent === at(text(inside[1]))?.id && (inside[2] === undefined || f.name.toLowerCase() === text(inside[2]).toLowerCase()) : has ? !f.trashed && f.name.toLowerCase().includes(text(has[1]).toLowerCase()) : f.trashed));
    const from = Number(url.searchParams.get('pageToken') ?? 0);
    return json({ files: found.slice(from, from + now.page).map(googleFile), ...(found.length > from + now.page && { nextPageToken: String(from + now.page) }) });
  }
  const rev = /^\/drive\/v3\/files\/([^/]+)\/revisions(?:\/([^/]+))?$/.exec(url.pathname);
  if (rev) {
    const f = at(rev[1]);
    const all = f && [...f.older ?? [], { id: 'head', body: f.body, changed: f.changed }].map((v) => ({ ...v, about: { id: v.id, size: String(v.body.length), modifiedTime: v.changed } }));
    if (!rev[2]) return f ? json({ revisions: all.map((v) => v.about) }) : no(404, 'notFound');
    const one = all?.find((v) => v.id === rev[2]);
    return !one ? no(404, 'notFound') : url.searchParams.get('alt') === 'media' ? content(one.body, headers) : json(one.about);
  }
  const [, id, copy] = /^\/drive\/v3\/files\/([^/]+)(\/export)?$/.exec(url.pathname) ?? [];
  const f = at(id);
  if (!f) return no(404, 'notFound');
  if (copy) return new Response(now.pdf && url.searchParams.get('mimeType') === 'application/pdf' ? now.pdf : `exported as ${url.searchParams.get('mimeType')}`);
  if (method === 'DELETE') { files.delete(id); return json(null, 204); }
  if (url.searchParams.get('alt') === 'media') return f.folder || f.type.startsWith(GOOGLE) ? no(403, 'fileNotDownloadable') : content(f.body, headers);
  if (method === 'PATCH') {
    const { name, trashed } = said();
    if (name !== undefined) f.name = name;
    if (trashed !== undefined) f.trashed = trashed;
    if (url.searchParams.has('addParents')) { if (url.searchParams.get('removeParents') !== f.parent) return no(403, 'cannotAddParent'); f.parent = at(url.searchParams.get('addParents')).id; }
  }
  return json(googleFile(f));
}

// ---------- OneDrive ----------
function graph(asked) {
  const { url, method, headers } = asked;
  const user = who(asked, 'microsoft-id');
  if (!user) return no(401, 'InvalidAuthenticationToken');
  const files = drive(user);
  const all = [...files.values()].filter((f) => f.parent);
  const child = (parent, name) => all.find((f) => f.parent === parent && f.name.toLowerCase() === name.toLowerCase());
  const pathOf = (f) => (f.parent ? `${pathOf(files.get(f.parent))}/${encodeURIComponent(f.name)}` : '/drive/root:');
  const item = (f, bare) => ({
    id: f.id, name: f.name, size: f.body.length, ...(f.shared ? { remoteItem: {}, folder: {} } : f.folder ? { folder: {} } : { file: {} }), cTag: `"c:{${f.id}},${f.edition}"`, lastModifiedDateTime: f.changed, webUrl: `https://onedrive.live.com/${f.id}`,
    parentReference: { id: f.parent, ...(!bare && f.parent && { path: pathOf(files.get(f.parent)) }) },
  });
  const page = (found, bare) => { const from = Number(url.searchParams.get('$skiptoken') ?? 0); const next = new URL(url); next.searchParams.set('$skiptoken', from + now.page); return json({ value: found.slice(from, from + now.page).map((f) => item(f, bare)), ...(found.length > from + now.page && { '@odata.nextLink': next.href }) }); };
  const path = url.pathname.replace('/v1.0/me', '');
  if (path === '') return json({ id: `m-${user}`, mail: null, userPrincipalName: user });
  if (path === '/drive') return json({ webUrl: 'https://onedrive.live.com/', quota: { used: all.reduce((n, f) => n + f.body.length, 0), total: 5368709120 } });
  const search = /^\/drive\/root\/search\(q='(.*)'\)$/.exec(path);
  if (search) return page(all.filter((f) => f.name.toLowerCase().includes(decodeURIComponent(search[1]).replaceAll('\'\'', '\'').toLowerCase())), user.includes('work'));

  const old = /^\/drive\/root:\/(.+):\/versions(?:\/([^/]+)\/(content|restoreVersion))?$/.exec(path);
  if (old) {
    const f = old[1].split('/').map(decodeURIComponent).reduce((up, part) => up && child(up.id, part), files.get('ROOT'));
    if (!f) return no(404, 'itemNotFound');
    if (!old[2]) return json({ value: [{ id: 'now', size: f.body.length, lastModifiedDateTime: f.changed }, ...[...f.older ?? []].reverse().map((v) => ({ id: v.id, size: v.body.length, lastModifiedDateTime: v.changed }))] });
    const one = f.older?.find((v) => v.id === old[2]);
    if (!one) return no(404, 'itemNotFound');
    if (old[3] === 'restoreVersion') { change(f, one.body); return json(null, 204); }
    const key = randomUUID();
    now.links.set(key, one.body);
    return json(null, 302, { Location: `https://download.example/${key}` });
  }
  const [, id, names, action] = /^\/drive\/(?:items\/([^/:]+)|root(?::\/(.+?))?)(?::?\/(children|content|createUploadSession|thumbnails))?$/.exec(path) ?? [];
  if (id) return files.has(id) ? json(item(files.get(id))) : no(404, 'itemNotFound');
  const parts = (names ?? '').split('/').filter(Boolean).map(decodeURIComponent);
  const name = parts.at(-1);
  let [over, f] = [null, files.get('ROOT')];
  for (const part of parts) { over = f; f = f && child(f.id, part); }
  const free = (wanted) => { let n = wanted; for (let i = 1; child(over.id, n); i++) n = wanted.replace(/(\.\w+)?$/, ` ${i}$1`); return n; };
  const save = (way, body) => (f && way === 'fail' ? null : f && way === 'replace' ? item(change(f, body)) : item(put(user, { name: free(name), parent: over.id, body })));
  if (/["*:<>?\\|]/.test(name ?? '')) return no(400, 'invalidRequest', 'The provided name contains invalid characters');

  if (action === 'createUploadSession') {
    if (!over) return no(404, 'itemNotFound');
    const way = JSON.parse(asked.body).item['@microsoft.graph.conflictBehavior'];
    if (headers.has('if-match') && headers.get('if-match') !== (f && item(f).cTag)) return no(412, 'resourceModified');
    const session = randomUUID();
    now.sessions.set(session, { body: Buffer.alloc(0), finish: (body) => save(way, body) });
    return json({ uploadUrl: `https://upload.example/${session}` });
  }
  if (action === 'content' && method === 'PUT') return json(save(url.searchParams.get('@microsoft.graph.conflictBehavior'), asked.body), 201);
  if (!f) return no(404, 'itemNotFound');
  if (action === 'thumbnails') { const key = randomUUID(); now.links.set(key, f.body); return json({ value: f.picture ? [{ large: { url: `https://download.example/${key}` } }] : [] }); }
  if (action === 'content') { const key = randomUUID(); now.links.set(key, f.body); return json(null, 302, { Location: `https://download.example/${key}` }); }
  if (action === 'children' && method === 'POST') {
    const { name: wanted } = JSON.parse(asked.body);
    if (/["*:<>?\\|]/.test(wanted)) return no(400, 'invalidRequest', 'The provided name contains invalid characters');
    return child(f.id, wanted) ? no(409, 'nameAlreadyExists') : json(item(put(user, { name: wanted, parent: f.id, folder: true })), 201);
  }
  if (action === 'children') return page(all.filter((x) => x.parent === f.id));
  if (method === 'DELETE') { files.delete(f.id); return json(null, 204); }
  if (method === 'PATCH') {
    const { name: wanted = f.name, parentReference } = JSON.parse(asked.body);
    const parent = parentReference?.id ?? f.parent;
    if (!files.has(parent)) return no(400, 'invalidRequest');
    const other = child(parent, wanted);
    if (other && other !== f) return no(409, 'nameAlreadyExists');
    Object.assign(f, { name: wanted, parent });
  }
  return json(item(f));
}

// ---------- the addresses without a token ----------
function link({ url, headers }) { return headers.has('authorization') ? no(401, 'noTokenHere') : content(now.links.get(url.pathname.slice(1)) ?? [...now.drives.values()].map((d) => d.get(/^\/(\w+)=s480$/.exec(url.pathname)?.[1])).find(Boolean).body, headers); }
function session({ url, method, headers, body }) {
  const id = url.pathname.slice(1);
  const s = now.sessions.get(id);
  if (headers.has('authorization')) return no(401, 'noTokenHere');
  if (!s) return no(404, 'noSession');
  if (method === 'DELETE') { now.sessions.delete(id); return json(null, 204); }
  const state = () => (s.google ? json(null, 308, s.body.length ? { Range: `bytes=0-${s.body.length - 1}` } : {}) : json({ nextExpectedRanges: [`${s.body.length}-`] }, method === 'GET' ? 200 : 202));
  const range = headers.get('content-range');
  if (method === 'GET' || range?.startsWith('bytes */')) return state();
  const [from, to, size] = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(range).slice(1).map(Number);
  if (from !== s.body.length || to - from + 1 !== body.length) return no(416, 'badRange');
  if (to + 1 !== size && body.length % (s.google ? 262144 : 327680)) return no(400, 'badSize');
  const kept = now.keeps ?? body.length; // The service may keep only some of a part.
  now.keeps = undefined;
  s.body = Buffer.concat([s.body, body.subarray(0, kept)]);
  if (s.body.length < size) return state();
  now.sessions.delete(id);
  const made = s.finish(s.body);
  return made ? json(made, 201) : no(409, 'nameAlreadyExists');
}
