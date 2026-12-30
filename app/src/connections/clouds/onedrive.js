// OneDrive, in the same shape as own-server.js. It knows things by their path, just like the rest of the app.
import { Problem } from '../../shared/problem.js';
import { readClients } from './clients.js';
import { ask, askJson, fetchFile, fetchPicture, REASONS, receive, sendParts } from './web.js';

const API = 'https://graph.microsoft.com/v1.0';
const DRIVE = `${API}/me/drive`;
const LOGIN = 'https://login.microsoftonline.com/common/oauth2/v2.0';
export const service = {
  name: 'OneDrive', origin: 'https://graph.microsoft.com', client: () => readClients().onedrive,
  signInUrl: `${LOGIN}/authorize`, tokenUrl: `${LOGIN}/token`,
  // Microsoft takes any port for this name, but not for 127.0.0.1.
  loopback: 'localhost', scope: 'offline_access User.Read Files.ReadWrite', asking: { response_mode: 'query', prompt: 'select_account' },
};
/** What the page has to know about this kind. Microsoft gives apps no way to look into the recycle bin. */
export const does = { computers: false, trash: false, versions: true, history: true };

const FIELDS = 'id,name,size,file,folder,package,remoteItem,lastModifiedDateTime,webUrl,cTag,parentReference';
const CONFLICT = '@microsoft.graph.conflictBehavior';
const up = (path) => path.split('/').slice(0, -1).join('/');
const last = (path) => path.split('/').at(-1);
const join = (folder, name) => (folder ? `${folder}/${name}` : name);
/** The address of something. `more` is what's asked about it, such as its children. */
function at(path, more = '') {
  if (!path) return `${DRIVE}/root${more && `/${more}`}`;
  const parts = path.split('/');
  // An address with these would lead somewhere else.
  if (parts.some((p) => !p || p === '.' || p === '..')) throw REASONS.bad_name();
  return `${DRIVE}/root:/${parts.map(encodeURIComponent).join('/')}${more && `:/${more}`}`;
}
const elsewhere = (i) => Boolean(i.remoteItem || i.package); // A folder that somebody shared, or a notebook.
function describe(i, path) {
  const folder = Boolean(i.folder) && !elsewhere(i);
  return {
    name: last(path), path, type: folder ? 'folder' : 'file', bytes: i.file && !elsewhere(i) ? i.size ?? null : null, modified: i.lastModifiedDateTime ?? null,
    version: i.file && !elsewhere(i) ? i.cTag ?? null : null, url: null, web: /^https:\/\//.test(i.webUrl ?? '') ? i.webUrl : null, ...(elsewhere(i) && { online: true }),
  };
}
const get = (to, path, more) => askJson(service, to, `${at(path)}?$select=${FIELDS}`, more);
const maybe = (asked) => asked.catch((err) => { if (err.code !== 'not_found') throw err; return null; });

export async function inspect(to, more) {
  const { quota: q = {}, webUrl } = await askJson(service, to, `${DRIVE}?$select=quota,webUrl`, more);
  return { files: null, size: Number(q.used ?? 0), limit: q.total ? Number(q.total) : null, largest: null, manage: true, web: /^https:\/\//.test(webUrl ?? '') ? webUrl : null };
}
export async function account(to) {
  const user = await askJson(service, to, `${API}/me?$select=id,displayName,mail,userPrincipalName`);
  return { subject: user.id, name: user.mail ?? user.userPrincipalName ?? user.displayName ?? 'OneDrive' };
}
/** Microsoft has no way for an app to hand its access back. The saved sign-in is deleted either way. */
export async function disconnect() {}

async function pages(to, first, { most = Infinity, ...more } = {}) {
  const items = [];
  let url = first;
  while (url && items.length < most) { const page = await askJson(service, to, url, more); items.push(...page.value); url = page['@odata.nextLink']; }
  return { items, more: Boolean(url) };
}
export async function list(to, path, more) {
  const { items } = await pages(to, `${at(path, 'children')}?${new URLSearchParams({ $select: FIELDS, $top: '200' })}`, more);
  return { path, items: items.map((i) => describe(i, join(path, i.name))) };
}

/** A small picture of a file, or null. Its address is made for this once, and gets no token. */
export async function thumbnail(to, path, more) {
  const { value: [sizes] = [] } = await askJson(service, to, `${at(path, 'thumbnails')}?$select=large`, more);
  return sizes?.large?.url ? fetchPicture(service, sizes.large.url, more) : null;
}

/** The folder of something, from "/drive/root:/Photos/Summer". */
const folderOf = (i) => { const found = /\/root:\/?(.*)$/.exec(i?.parentReference?.path ?? ''); if (!found) return null; try { return decodeURIComponent(found[1]); } catch { return found[1]; } };
export async function search(to, text, more) {
  const wanted = text.trim();
  if (!wanted) return { items: [], more: false };
  const { items, more: rest } = await pages(to, `${DRIVE}/root/search(q='${encodeURIComponent(wanted.replaceAll('\'', '\'\''))}')?${new URLSearchParams({ $select: FIELDS, $top: '100' })}`, { ...more, most: 100 });
  const found = [];
  for (let n = 0; n < items.length; n += 8) {
    found.push(...await Promise.all(items.slice(n, n + 8).map(async (i) => {
      // For work accounts, only asking for the thing itself says where it is.
      const folder = folderOf(i) ?? folderOf(await maybe(askJson(service, to, `${DRIVE}/items/${encodeURIComponent(i.id)}?$select=id,parentReference`, more)));
      return folder === null ? null : describe(i, join(folder, i.name));
    })));
  }
  return { items: found.filter(Boolean), more: rest };
}

export async function createFolder(to, path, more) {
  const name = last(path).trim();
  if (!name) throw REASONS.bad_name();
  const made = await askJson(service, to, at(up(path), 'children'), { ...more, json: { name, folder: {}, [CONFLICT]: 'fail' } });
  return describe(made, join(up(path), made.name));
}
export async function move(to, from, into, more) {
  const name = last(into)?.trim();
  if (!from || !name) throw REASONS.bad_name();
  if (into.startsWith(`${from}/`)) throw REASONS.into_itself();
  const folder = up(from) === up(into) ? null : await get(to, up(into), more);
  const moved = await askJson(service, to, `${at(from)}?$select=${FIELDS}`, { ...more, method: 'PATCH', json: { ...(name !== last(from) && { name }), ...(folder && { parentReference: { id: folder.id } }) } });
  return describe(moved, join(up(into), moved.name));
}
export async function remove(to, path, more) { if (!path) throw REASONS.bad_name(); await ask(service, to, at(path), { ...more, method: 'DELETE' }); }
const BIN = () => new Problem('The recycle bin of OneDrive can only be opened on its website', '', 'Open OneDrive in your browser and choose Recycle bin.');
export const trash = async () => { throw BIN(); };
export const restore = trash;
export const purge = trash;

const WAY = { fail: 'fail', keep: 'rename', replace: 'replace' };
/** `replace` puts a new version into the same file, and OneDrive keeps the one before. */
export async function upload(to, { path, body, size, conflict, version, signal, onBytes }) {
  const way = WAY[conflict];
  const name = last(path).trim();
  if (!name || !way) throw REASONS.bad_name();
  const place = join(up(path), name);
  // Looked at before the transfer, so nobody waits for an upload that is refused in the end.
  const there = await maybe(get(to, place, { signal }));
  if (version !== undefined && there?.cTag !== version) throw REASONS.changed();
  if (there && conflict !== 'keep' && !there.file) throw REASONS.folder_exists();
  if (there && conflict === 'fail') throw REASONS.exists();
  let made;
  if (size) {
    const { uploadUrl } = await askJson(service, to, at(place, 'createUploadSession'), { signal, json: { item: { [CONFLICT]: way } }, ...(version !== undefined && { headers: { 'If-Match': version } }) });
    made = await sendParts(service, uploadUrl, { body, size, signal, onBytes, asks: () => ({ method: 'GET' }) });
  } else made = await askJson(service, to, `${at(place, 'content')}?${CONFLICT}=${way}`, { signal, method: 'PUT', body: '', headers: { 'Content-Type': 'application/octet-stream' } });
  return describe(made, join(up(path), made.name));
}

// ---------- older versions ----------
/** The newest one first, without the file as it is now. */
export async function versions(to, path, more) {
  const { items } = await pages(to, at(path, 'versions'), more);
  return { days: null, items: items.slice(1).map((v) => ({ id: v.id, bytes: v.size, modified: v.lastModifiedDateTime })) };
}
const oldAt = (path, old, more) => at(path, `versions/${encodeURIComponent(old)}/${more}`);
export async function useVersion(to, path, old, more) {
  await ask(service, to, oldAt(path, old, 'restoreVersion'), { ...more, method: 'POST' });
  return describe(await get(to, path, more), path);
}

export async function download(to, { path, old, from = 0, version, sink, signal, onStart = () => {}, onBytes }) {
  const i = await get(to, path, { signal });
  if (!i.file || elsewhere(i)) throw new Problem('This can\'t be downloaded', 'It only exists in OneDrive itself.', 'Open it there.');
  const wanted = !old && from > 0 && version === i.cTag && from < i.size ? from : 0;
  // It answers with another address, made for this one download. The token stays here.
  const about = await ask(service, to, old ? oldAt(path, old, 'content') : at(path, 'content'), { signal, fine: (status) => status === 302 });
  const res = about.status === 302 ? await fetchFile(service, about.headers.get('location'), { signal, from: wanted }) : about;
  const start = res.status === 206 ? wanted : 0;
  const all = res.headers.has('content-length') ? start + Number(res.headers.get('content-length')) : old ? 0 : i.size;
  onStart({ start, size: all, version: i.cTag, edition: i.cTag });
  const size = await receive(service, res, { sink, start, signal, onBytes });
  if (size !== all && !(old && !all)) throw new Problem('The download isn\'t complete', '', 'Try again.');
  return size;
}
