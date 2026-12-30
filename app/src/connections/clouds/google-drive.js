// Google Drive, in the same shape as own-server.js. Drive knows everything by an id, and lets two things in a folder have the same name.
// The rest of the app knows things by their path, so this keeps which path belongs to which id.
import { Readable } from 'node:stream';
import { Problem } from '../../shared/problem.js';
import { readClients } from './clients.js';
import { ask, askJson, fetchPicture, REASONS, receive, sendParts } from './web.js';

const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const DRIVE = 'https://www.googleapis.com/auth/drive';
export const service = {
  name: 'Google Drive', origin: 'https://www.googleapis.com', client: () => readClients().google,
  signInUrl: 'https://accounts.google.com/o/oauth2/v2/auth', tokenUrl: 'https://oauth2.googleapis.com/token',
  loopback: '127.0.0.1', scope: `openid email ${DRIVE}`,
  // Without asking for consent, Google only gives a lasting sign-in the first time.
  asking: { access_type: 'offline', prompt: 'select_account consent' },
};
/** What the page has to know about this kind. */
export const does = { computers: false, trash: true, versions: true, history: true };

const FOLDER = 'application/vnd.google-apps.folder';
const SHORTCUT = 'application/vnd.google-apps.shortcut';
const FIELDS = 'id,name,mimeType,size,modifiedTime,createdTime,md5Checksum,webViewLink,parents,trashed,shortcutDetails(targetId,targetMimeType)';
/** Google's own documents aren't files, so they're downloaded as the Office files they come closest to. */
const OFFICE = 'application/vnd.openxmlformats-officedocument';
const EXPORTS = {
  'application/vnd.google-apps.document': ['docx', `${OFFICE}.wordprocessingml.document`],
  'application/vnd.google-apps.spreadsheet': ['xlsx', `${OFFICE}.spreadsheetml.sheet`],
  'application/vnd.google-apps.presentation': ['pptx', `${OFFICE}.presentationml.presentation`],
  'application/vnd.google-apps.drawing': ['png', 'image/png'],
};
const online = (type) => type.startsWith('application/vnd.google-apps.') && ![FOLDER, SHORTCUT].includes(type);
const typeOf = (f) => f.shortcutDetails?.targetMimeType ?? f.mimeType;

const up = (path) => path.split('/').slice(0, -1).join('/');
const last = (path) => path.split('/').at(-1);
const join = (folder, name) => (folder ? `${folder}/${name}` : name);
/** A name in Drive can have a slash in it, which a path can't. This one looks the same. */
const part = (name) => name.replaceAll('/', '\u2215') || 'Untitled';
const split = (name) => { const dot = name.lastIndexOf('.'); return dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, '']; };
const quoted = (text) => `'${text.replace(/[\\']/g, '\\$&')}'`;
const fileUrl = (id, params) => `${API}/files/${encodeURIComponent(id)}?${new URLSearchParams({ supportsAllDrives: 'true', ...params })}`;

/** Changes whenever what's in the file does. */
const versionOf = (f) => `${f.id}-${f.md5Checksum ?? f.modifiedTime}`;
function describe(f, path) {
  const type = typeOf(f);
  const folder = type === FOLDER;
  return {
    name: last(path), path, type: folder ? 'folder' : 'file', bytes: folder || f.size === undefined || online(type) ? null : Number(f.size), modified: f.modifiedTime ?? null,
    version: folder || online(type) ? null : versionOf(f), url: null, web: /^https:\/\//.test(f.webViewLink ?? '') ? f.webViewLink : null,
    ...(online(type) && { online: true, saveAs: `${last(path)}${EXPORTS[type] ? `.${EXPORTS[type][0]}` : ''}` }), ...(f.mimeType === SHORTCUT && { link: true }),
  };
}

// ---------- paths ----------
const known = (to) => (to.memory.paths ??= new Map()); // path -> the file as Drive describes it
function forget(to, path) { for (const p of known(to).keys()) if (p === path || p.startsWith(`${path}/`)) known(to).delete(p); }
/** Remembers a file under a path. When another one has that path, this one gets a number, because Drive allows equal names. */
function place(to, folder, f) {
  const paths = known(to);
  const [stem, ext] = split(part(f.name));
  for (let n = 1; ; n++) {
    const path = join(folder, n === 1 ? stem + ext : `${stem} (${n})${ext}`);
    const there = paths.get(path);
    if (!there || there.id === f.id) { paths.set(path, f); return path; }
  }
}
const ROOT = { id: 'root', name: '', mimeType: FOLDER };

async function everything(to, q, { most = Infinity, ...params } = {}, more = {}) {
  const files = [];
  let page = null;
  do {
    const got = await askJson(service, to, `${API}/files?${new URLSearchParams({ q, pageSize: '1000', fields: `nextPageToken,files(${FIELDS})`, supportsAllDrives: 'true', includeItemsFromAllDrives: 'true', ...params, ...(page && { pageToken: page }) })}`, more);
    files.push(...got.files);
    page = got.nextPageToken;
  } while (page && files.length < most);
  return { files, more: Boolean(page) };
}
const idOf = (f) => f.shortcutDetails?.targetId ?? f.id;
async function children(to, path, folder, more) {
  const { files } = await everything(to, `${quoted(idOf(folder))} in parents and trashed = false`, {}, more);
  files.sort((a, b) => (a.createdTime ?? '').localeCompare(b.createdTime ?? '') || a.id.localeCompare(b.id)); // So the same one gets the number every time.
  // What was here before may have another name now, or be gone.
  const ids = new Map(files.map((f) => [f.id, f]));
  for (const [p, f] of [...known(to)]) if (up(p) === path && ids.get(f.id)?.name !== f.name) forget(to, p);
  return files.map((f) => [place(to, path, f), f]);
}
/** The file at a path. What the page showed is what counts, also when it has another name by now. */
async function find(to, path, more) {
  if (path === '') return ROOT;
  if (!known(to).has(path)) await children(to, up(path), await folderAt(to, up(path), more), more);
  const f = known(to).get(path);
  if (!f) throw REASONS.not_found();
  return f;
}
/** The same, as it is right now. Something in the trash still answers, so that has to be looked at. */
async function fresh(to, path, more) {
  if (path === '') return ROOT;
  for (let tries = 0; ; tries++) {
    const { id } = await find(to, path, more);
    const f = await askJson(service, to, fileUrl(id, { fields: FIELDS }), more).catch((err) => { if (err.code !== 'not_found') throw err; return null; });
    if (f && !f.trashed) { known(to).set(path, f); return f; }
    forget(to, path);
    if (tries) throw REASONS.not_found(); // The first time, another one may have taken its place.
  }
}
async function folderAt(to, path, more) {
  const f = await fresh(to, path, more);
  if (typeOf(f) !== FOLDER) throw REASONS.not_found();
  return f;
}
const named = async (to, folder, name, more) => (await everything(to, `${quoted(idOf(folder))} in parents and name = ${quoted(name)} and trashed = false`, {}, more)).files.filter((f) => f.name === name);

// ---------- what the app asks ----------
export async function inspect(to, more) {
  const { storageQuota: q = {} } = await askJson(service, to, `${API}/about?fields=storageQuota`, more);
  return { files: null, size: Number(q.usage ?? 0), limit: q.limit ? Number(q.limit) : null, largest: null, manage: true };
}
/** Who signed in, after checking that they allowed what's needed: Google lets people untick it. */
export async function account(to, { scope = '' }) {
  if (!scope.split(' ').includes(DRIVE)) throw new Problem('Google Drive wasn\'t allowed', 'The box for your files wasn\'t ticked, so DevDrop can\'t reach them.', 'Try again, and tick it.');
  const { user } = await askJson(service, to, `${API}/about?fields=user(permissionId,emailAddress,displayName)`);
  return { subject: user.permissionId, name: user.emailAddress ?? user.displayName ?? 'Google Drive' };
}
/** Takes DevDrop's access away. Google does that for every computer at once. */
export async function disconnect(to) { await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', body: new URLSearchParams({ token: to.memory.refresh ?? to.secret }), signal: AbortSignal.timeout(10_000) }); }

export async function list(to, path, more) {
  const all = await children(to, path, await folderAt(to, path, more), more);
  return { path, items: all.map(([p, f]) => describe(f, p)) };
}

/** A small picture of a file, or null. Google keeps those at an address of their own, which gets no token. */
export async function thumbnail(to, path, more) {
  const { thumbnailLink: url } = await askJson(service, to, fileUrl((await find(to, path, more)).id, { fields: 'thumbnailLink' }), more);
  return url && /^https:\/\/[\w.-]+\.googleusercontent\.com\//.test(url) ? fetchPicture(service, url.replace(/=s\d+$/, '=s480'), more) : null;
}

export async function search(to, text, more) {
  const wanted = text.trim();
  if (!wanted) return { items: [], more: false };
  const { files, more: rest } = await everything(to, `name contains ${quoted(wanted)} and trashed = false`, { pageSize: '200', most: 200 }, more);
  return { items: await located(to, files, more), more: rest };
}
/** The files of this person that were changed last. */
export async function recent(to, more) {
  const { files } = await everything(to, `'me' in owners and mimeType != ${quoted(FOLDER)} and mimeType != ${quoted(SHORTCUT)} and trashed = false`, { orderBy: 'modifiedTime desc', pageSize: '24', most: 24 }, more);
  return { items: await located(to, files, more) };
}
/** Drive finds things in every folder, but doesn't say where they are, so the folders above are looked up. What isn't in "My Drive" is left out. */
async function located(to, files, more) {
  to.memory.root ??= (await askJson(service, to, fileUrl('root', { fields: 'id' }), more)).id;
  const above = new Map(); // id -> the path of a folder, or null
  const pathOf = (id, depth = 0) => {
    if (id === to.memory.root) return '';
    if (!id || depth > 50) return null;
    if (!above.has(id)) above.set(id, (async () => {
      for (const [p, f] of known(to)) if (f.id === id) return p;
      const f = await askJson(service, to, fileUrl(id, { fields: FIELDS }), more).catch((err) => { if (err.code !== 'not_found') throw err; return null; });
      const over = f && await pathOf(f.parents?.[0], depth + 1);
      return over === null ? null : place(to, over, f);
    })());
    return above.get(id);
  };
  const items = [];
  for (const f of files) { const over = await pathOf(f.parents?.[0]); if (over !== null) items.push(describe(f, place(to, over, f))); }
  return items;
}

export async function createFolder(to, path, more) {
  const name = last(path).trim();
  if (!name) throw REASONS.bad_name();
  const folder = await folderAt(to, up(path), more);
  if ((await named(to, folder, name, more)).length) throw REASONS.exists();
  const made = await askJson(service, to, `${API}/files?${new URLSearchParams({ supportsAllDrives: 'true', fields: FIELDS })}`, { ...more, json: { name, mimeType: FOLDER, parents: [idOf(folder)] } });
  return describe(made, place(to, up(path), made));
}

export async function move(to, from, into, more) {
  if (!from || !last(into)?.trim()) throw REASONS.bad_name();
  if (into.startsWith(`${from}/`)) throw REASONS.into_itself();
  const f = await fresh(to, from, more);
  const folder = await folderAt(to, up(into), more);
  // The name on screen can differ from the real one. It's only changed when somebody asks for that.
  const name = last(into) === last(from) ? f.name : last(into).trim();
  if ((await named(to, folder, name, more)).some((x) => x.id !== f.id)) throw REASONS.exists();
  const elsewhere = up(from) !== up(into);
  const changed = await askJson(service, to, fileUrl(f.id, { fields: FIELDS, ...(elsewhere && { addParents: idOf(folder), ...(f.parents?.length && { removeParents: f.parents.join(',') }) }) }), { ...more, method: 'PATCH', json: name === f.name ? {} : { name } });
  forget(to, from);
  return describe(changed, place(to, up(into), changed));
}

/** Returns what it's called in the trash, so it can be put back. */
export async function remove(to, path, more) {
  if (!path) throw REASONS.bad_name();
  const f = await fresh(to, path, more);
  await ask(service, to, fileUrl(f.id), { ...more, method: 'PATCH', json: { trashed: true } });
  forget(to, path);
  return f.id;
}
/** Drive keeps the date to itself, so nothing here says when something was deleted. */
export async function trash(to, more) {
  const { files } = await everything(to, 'trashed = true and \'me\' in owners', { fields: `nextPageToken,files(${FIELDS},explicitlyTrashed)` }, more);
  return { days: 30, items: files.filter((f) => f.explicitlyTrashed).map((f) => ({ id: f.id, name: part(f.name), path: part(f.name), type: typeOf(f) === FOLDER ? 'folder' : 'file', bytes: f.size === undefined ? null : Number(f.size), deleted: null })) };
}
export async function restore(to, id, more) { await ask(service, to, fileUrl(String(id)), { ...more, method: 'PATCH', json: { trashed: false } }); return {}; }
export async function purge(to, id, more) { await ask(service, to, id === undefined ? `${API}/files/trash` : fileUrl(String(id)), { ...more, method: 'DELETE' }); }

/** `replace` puts a new version into the same file. Drive keeps the one before for 30 days. */
export async function upload(to, { path, body, size, conflict, version, signal, onBytes }) {
  const more = { signal };
  let name = last(path).trim();
  if (!name) throw REASONS.bad_name();
  const folder = await folderAt(to, up(path), more);
  let there = known(to).has(path) && conflict === 'replace' ? await fresh(to, path, more).catch((err) => { if (err.code !== 'not_found') throw err; return null; }) : null;
  there ??= (await named(to, folder, name, more))[0] ?? null;
  if (version !== undefined && !(there && versionOf(there) === version)) throw REASONS.changed();
  if (there && conflict !== 'keep' && typeOf(there) === FOLDER) throw REASONS.folder_exists();
  if (there && conflict === 'fail') throw REASONS.exists();
  if (there && conflict === 'replace' && (online(there.mimeType) || there.mimeType === SHORTCUT)) throw new Problem('This one can\'t be replaced', 'It\'s a document of Google itself, or a shortcut.', 'Choose another name.');
  if (there && conflict === 'keep') { const [stem, ext] = split(name); for (let n = 1; ; n++) { name = `${stem} (${n})${ext}`; if (!(await named(to, folder, name, more)).length) break; } }
  const target = there && conflict === 'replace' ? there.id : null;
  const about = target ? {} : { name, parents: [idOf(folder)] };
  const params = { supportsAllDrives: 'true', fields: FIELDS };
  let made;
  if (size) {
    const start = await ask(service, to, `${UPLOAD}/files${target ? `/${target}` : ''}?${new URLSearchParams({ uploadType: 'resumable', ...params })}`, { ...more, method: target ? 'PATCH' : 'POST', json: about, headers: { 'X-Upload-Content-Length': String(size) } });
    made = await sendParts(service, start.headers.get('location'), { body, size, signal, onBytes, asks: (all) => ({ method: 'PUT', headers: { 'Content-Range': `bytes */${all}` } }) });
  } else if (target) made = await askJson(service, to, `${UPLOAD}/files/${target}?${new URLSearchParams({ uploadType: 'media', ...params })}`, { ...more, method: 'PATCH', body: '', headers: { 'Content-Type': 'application/octet-stream' } });
  else made = await askJson(service, to, `${API}/files?${new URLSearchParams(params)}`, { ...more, json: { ...about, mimeType: 'application/octet-stream' } });
  if (target) { known(to).set(path, made); return describe(made, path); }
  return describe(made, place(to, up(path), made));
}

// ---------- older versions ----------
const revisionUrl = (f, id, params) => `${API}/files/${encodeURIComponent(f.id)}/revisions${id ? `/${encodeURIComponent(id)}` : ''}?${new URLSearchParams(params)}`;
/** The newest one first, without the file as it is now. Google's own documents only have theirs on its website. */
export async function versions(to, path, more) {
  const f = await fresh(to, path, more);
  if (online(f.mimeType) || f.shortcutDetails) return { days: 30, items: [] };
  const all = [];
  let page = null;
  do {
    const got = await askJson(service, to, revisionUrl(f, null, { pageSize: '1000', fields: 'nextPageToken,revisions(id,size,modifiedTime)', ...(page && { pageToken: page }) }), more);
    all.push(...got.revisions ?? []);
    page = got.nextPageToken;
  } while (page);
  return { days: 30, items: all.slice(0, -1).reverse().map((r) => ({ id: r.id, bytes: Number(r.size), modified: r.modifiedTime })) };
}
async function openVersion(to, f, old, signal) {
  const { size } = await askJson(service, to, revisionUrl(f, old, { fields: 'size' }), { signal });
  return { size: Number(size), res: await ask(service, to, revisionUrl(f, old, { alt: 'media' }), { signal, headers: { 'Accept-Encoding': 'identity' } }) };
}
/** Drive has no way to go back, so the older version is stored once more as the newest one. */
export async function useVersion(to, path, old, { signal } = {}) {
  const { size, res } = await openVersion(to, await fresh(to, path, { signal }), old, signal);
  const body = Readable.fromWeb(res.body);
  try { return await upload(to, { path, body, size, conflict: 'replace', signal }); } finally { body.destroy(); }
}

/** With `preview`, one of Google's own documents comes as a PDF, for looking at it. */
export async function download(to, { path, old, from = 0, version, preview, sink, signal, onStart = () => {}, onBytes }) {
  let f = await fresh(to, path, { signal });
  if (f.shortcutDetails) f = await askJson(service, to, fileUrl(idOf(f), { fields: FIELDS }), { signal });
  if (f.mimeType === FOLDER) throw REASONS.not_found();
  if (online(f.mimeType)) {
    if (!EXPORTS[f.mimeType]) throw new Problem('This can\'t be downloaded', 'It only exists in Google Drive itself.', 'Open it there.');
    const res = await ask(service, to, `${API}/files/${f.id}/export?${new URLSearchParams({ mimeType: preview ? 'application/pdf' : EXPORTS[f.mimeType][1] })}`, { signal });
    onStart({ start: 0, size: 0, version: null, edition: null }); // Nobody knows how large it gets.
    return receive(service, res, { sink, signal, onBytes });
  }
  if (old) {
    const { size, res } = await openVersion(to, f, old, signal);
    onStart({ start: 0, size, version: null, edition: null });
    return receive(service, res, { sink, signal, onBytes });
  }
  const edition = versionOf(f);
  const wanted = from > 0 && version === edition && from < Number(f.size) ? from : 0;
  const res = await ask(service, to, fileUrl(f.id, { alt: 'media' }), { signal, headers: { 'Accept-Encoding': 'identity', ...(wanted && { Range: `bytes=${wanted}-` }) } });
  const start = res.status === 206 ? wanted : 0;
  onStart({ start, size: Number(f.size), version: edition, edition });
  const size = await receive(service, res, { sink, start, signal, onBytes });
  if (size !== Number(f.size)) throw new Problem('The download isn\'t complete', '', 'Try again.');
  return size;
}
