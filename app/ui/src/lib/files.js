// Files on their way, and what the files page and the editor ask for. The page sends uploads itself, because only it can read what was dropped on it.
import { api, ask, get, set, showError, tell } from '@/lib/store';
import { num, plural } from '@/lib/format';
import { isCloud, kindOf } from '@/lib/kinds';
import { followed, gone as lost } from '@/lib/kept';

export const join = (folder, name) => (folder ? `${folder}/${name}` : name);
export const parent = (path) => path.split('/').slice(0, -1).join('/');
export const base = (path) => path.split('/').at(-1);

set({ transfers: [], uploads: [], touched: 0 });
const connection = (id) => get().saved.find((c) => c.id === id);
/** Something in a connection changed, so an open list looks again. */
export const touch = () => set({ touched: get().touched + 1 });

// ---------- the list of transfers ----------
const going = (t) => ['waiting', 'running'].includes(t.state);
/** Uploads that wait or were refused are only known here, and everything else by the service. */
export function allTransfers({ transfers, uploads }) {
  const known = new Map(transfers.map((t) => [t.key, t]));
  const mine = uploads.map((u) => { const t = known.get(u.key); known.delete(u.key); return { ...u, done: u.state === 'done' ? u.size : u.state === 'running' ? t?.done ?? 0 : 0, again: u.tries > 1 && u.state === 'running' }; });
  return [...mine, ...known.values()];
}
let timer;
const copies = new Set(); // Copies that are still on their way.
let since = 0; // When the files that are on their way now started.
const batch = new Set(); // Those files.
export async function loadTransfers() {
  clearTimeout(timer);
  try { set({ transfers: await api('transfers') }); } catch { /* The rest of the page says so. */ }
  let landed = false;
  for (const t of get().transfers.filter((x) => x.kind === 'copy')) if (going(t)) copies.add(t.key); else if (copies.delete(t.key) && t.state === 'done') landed = true;
  if (landed) touch();
  clearTimeout(timer);
  const all = allTransfers(get());
  const busy = all.some(going);
  if (busy && !since) since = Date.now();
  for (const t of all) if (going(t)) batch.add(t.key);
  if (since && !busy) {
    const count = (state) => all.filter((t) => batch.has(t.key) && t.state === state).length;
    const [done, failed] = [count('done'), count('failed')];
    if (failed || done) tell(failed ? `${plural(failed, 'file')} didn't come through` : 'All files are through');
    api('finished', { done, failed, took: Date.now() - since }).catch(() => {}); // It may tell Windows.
    since = 0;
    batch.clear();
  }
  if (busy) timer = setTimeout(loadTransfers, 400);
}
export const download = async (id, items) => { set({ transfers: await api('transfers/download', { id, items: items.map(({ path, type, bytes, saveAs, old }) => ({ path, type, bytes, saveAs, old })) }) }); tell(items.length === 1 ? `Downloading ${items[0].name}` : `Downloading ${num(items.length)} things`); loadTransfers(); };

// ---------- up ----------
const AT_ONCE = 3;
const TRIES = 5;
const stops = new Map(); // key -> what stops its request
const files = new Map(); // key -> the file itself
const change = (key, patch) => set({ uploads: get().uploads.map((u) => (u.key === key ? { ...u, ...patch } : u)) });

export async function send(file, { key = crypto.randomUUID(), id, path, conflict = 'fail', version, quiet, signal } = {}) {
  const query = new URLSearchParams({ key, id, path, conflict, ...(version && { version }), ...(quiet && { quiet: 1 }) });
  const res = await fetch(`/api/transfers/upload?${query}`, { method: 'PUT', headers: { 'x-devdrop': '1', 'Content-Type': 'application/octet-stream' }, body: file, signal }).catch((err) => { throw signal?.aborted ? err : { title: 'The file couldn\'t be read', detail: 'It may have been moved, or changed while it was being sent.', fix: 'Choose it again.' }; });
  const answer = await res.json().catch(() => ({ title: 'Something went wrong' }));
  if (!res.ok) throw answer;
  return answer;
}
async function run(u) {
  const stop = new AbortController();
  stops.set(u.key, stop);
  for (let tries = 1; ; tries++) {
    change(u.key, { state: 'running', tries, problem: null });
    try {
      await send(files.get(u.key), { ...u, signal: stop.signal });
      change(u.key, { state: 'done' });
      files.delete(u.key);
      touch();
      break;
    } catch (err) {
      if (stop.signal.aborted) { change(u.key, { state: 'cancelled' }); break; }
      if (err.code !== 'lost' || tries === TRIES) { change(u.key, { state: 'failed', problem: err }); break; }
      await new Promise((r) => { const t = setTimeout(r, 2000 * tries); stop.signal.addEventListener('abort', () => { clearTimeout(t); r(); }); });
      if (stop.signal.aborted) { change(u.key, { state: 'cancelled' }); break; }
    }
  }
  stops.delete(u.key);
  next();
}
function next() {
  const { uploads } = get();
  const free = AT_ONCE - uploads.filter((u) => u.state === 'running').length;
  for (const u of uploads.filter((x) => x.state === 'waiting').slice(0, Math.max(0, free))) run(u);
  loadTransfers();
}

/** Every file in what was dropped, also in folders. `folders` are the ones that have to be made, outermost first. */
export async function unpackDrop(data) {
  // They have to be asked for right away. After the first wait, the browser has forgotten the drop.
  const entries = [...data.items].filter((i) => i.kind === 'file').map((i) => i.webkitGetAsEntry?.() ?? i.getAsFile()).filter(Boolean);
  const [found, folders] = [[], []];
  const look = async (entry, into) => {
    if (entry instanceof File) { found.push({ file: entry, path: entry.name }); return; }
    const path = join(into, entry.name);
    if (entry.isFile) { found.push({ file: await new Promise((r, no) => entry.file(r, no)), path }); return; }
    folders.push(path);
    const reader = entry.createReader();
    for (;;) { // It gives a hundred at a time.
      const some = await new Promise((r, no) => reader.readEntries(r, no));
      if (!some.length) break;
      for (const inside of some) await look(inside, path);
    }
  };
  for (const entry of entries) await look(entry, '');
  return { found, folders };
}
export function fromPicker(list) {
  const found = [...list].map((file) => ({ file, path: file.webkitRelativePath || file.name }));
  // A folder that was chosen comes as its files, which know where they are in it.
  const folders = new Set(found.flatMap(({ path }) => path.split('/').slice(0, -1).map((_, i, all) => all.slice(0, i + 1).join('/'))));
  return { found, folders: [...folders] };
}

/** Puts files on their way to a folder. If there's something with the same name already, it asks first. */
export async function upload(id, folder, { found, folders }) {
  if (!found.length && !folders.length) return;
  const { items } = await api('files/list', { id, path: folder });
  const there = new Map(items.map((i) => [i.name.toLowerCase(), i]));
  const to = connection(id);
  const largest = to?.about?.largest;
  const start = async (conflict) => {
    for (const path of folders) await api('files/folder', { id, path: join(folder, path) }).catch((err) => { if (err.code !== 'exists') throw err; });
    const uploads = [];
    for (const { file, path } of found) {
      const taken = there.has(path.toLowerCase());
      if (taken && conflict === 'skip') continue;
      const key = crypto.randomUUID();
      files.set(key, file);
      const tooLarge = largest && file.size > largest;
      // Inside a folder that was there already, names can be taken too.
      uploads.push({ key, id, kind: 'upload', name: file.name, path: join(folder, path), size: file.size, conflict: conflict ?? (path.includes('/') ? 'keep' : 'fail'), tries: 0, state: tooLarge ? 'failed' : 'waiting', problem: tooLarge ? { title: 'This file is too large for the server', fix: 'Raise MAX_FILE_SIZE in the .env file on the server, then restart DevDrop there.' } : null });
    }
    if (folders.length) touch();
    set({ uploads: [...get().uploads, ...uploads] });
    next();
  };
  const same = found.filter((f) => there.has(f.path.toLowerCase()));
  if (!same.length) return start();
  set({ dialog: {
    title: same.length === 1 ? `${same[0].path} is there already` : `${num(same.length)} of these files are there already`,
    text: to?.does.versions ? `Replacing makes a new version. ${kindOf(to).name} keeps the one before for a while.` : 'Replacing moves the old one to the trash, so you can get it back.',
    choices: [['Replace', () => start('replace')], ['Keep both', () => start('keep')], ...(same.length < found.length ? [['Skip', () => start('skip')]] : [])],
  } });
}
export function cancel(t) {
  if (t.kind !== 'upload') return api('transfers/cancel', { key: t.key }).then(loadTransfers);
  if (stops.has(t.key)) stops.get(t.key).abort(); else { change(t.key, { state: 'cancelled' }); files.delete(t.key); }
  return loadTransfers();
}
export function retry(t) {
  if (t.kind !== 'upload') return api('transfers/retry', { key: t.key }).then(loadTransfers);
  if (!files.has(t.key)) throw { title: 'This file has to be chosen again' };
  change(t.key, { state: 'waiting', problem: null });
  return next();
}
export const canRetry = (t) => ['failed', 'cancelled'].includes(t.state) && (t.kind !== 'upload' || files.has(t.key));
export const show = (t) => api('transfers/show', { key: t.key }).catch(showError);
export async function clearFinished() {
  for (const u of get().uploads) if (!going(u)) files.delete(u.key);
  set({ uploads: get().uploads.filter(going) });
  await api('transfers/clear', {});
  await loadTransfers();
}

// ---------- across ----------
/** What's being dragged inside the app, so it isn't taken for a file from the computer. */
export const MINE = 'application/x-devdrop';
/** Starts a drag of things in the app. One file can also be dropped outside of it, such as onto the desktop. */
export function carryOut(e, id, items) {
  const [one] = items;
  e.dataTransfer.setData(MINE, JSON.stringify({ id, items: brief(items) }));
  e.dataTransfer.effectAllowed = 'move';
  if (items.length > 1 || one.type === 'folder' || one.online) return;
  e.dataTransfer.effectAllowed = 'copyMove';
  e.dataTransfer.setData('DownloadURL', `application/octet-stream:${(one.saveAs ?? one.name).replaceAll(':', '_')}:${window.location.origin}/drag?${new URLSearchParams({ id, path: one.path })}`);
}
/** What the page needs to know about things later, on another page or in another connection. */
const brief = (items) => items.map(({ path, name, type, bytes, saveAs }) => ({ path, name, type, bytes, saveAs }));
/** Copies things to a folder of any connection. If a name is taken there, it asks first. */
export async function copyTo(id, items, to, folder) {
  const { items: there } = await api('files/list', { id: to, path: folder });
  const taken = new Set(there.map((i) => i.name.toLowerCase()));
  const same = items.filter((i) => taken.has((i.saveAs || i.name).toLowerCase()));
  const start = async (conflict) => {
    for (const t of await api('transfers/copy', { id, items: brief(items), to, into: folder, conflict })) if (t.kind === 'copy') copies.add(t.key);
    touch(); // Its folders are there already.
    tell(`Copying ${items.length === 1 ? items[0].name : `${num(items.length)} things`} to ${folder ? base(folder) : connection(to)?.name}`);
    await loadTransfers();
  };
  // A copy next to the thing itself can only get another name.
  if (id === to && same.every((i) => parent(i.path) === folder)) { await start('keep'); return; }
  if (!same.length) { await start('fail'); return; }
  set({ dialog: {
    title: same.length === 1 ? `${same[0].name} is there already` : `${num(same.length)} of these are there already`,
    text: `${same.some((i) => i.type === 'folder') ? 'Replacing puts folders with the same name together. ' : ''}${connection(to)?.does.versions ? `Replacing a file makes a new version. ${kindOf(connection(to)).name} keeps the one before for a while.` : 'A file that\'s replaced goes to the trash, so you can get it back.'}`,
    choices: [['Replace', () => start('replace')], ['Keep both', () => start('keep')], ...(same.length < items.length ? [['Skip', () => start('skip')]] : [])],
  } });
}

// ---------- changing things ----------
/** Does something to several things one after another. What didn't work is said once, and the rest still happens. */
async function each(items, run, said, action) {
  const wrong = [];
  for (const item of items) try { await run(item); } catch (err) { wrong.push([item, err]); if (err.code === 'token') break; }
  touch();
  if (!wrong.length) { tell(said, action?.()); return; }
  const [item, err] = wrong[0];
  showError(items.length === 1 ? err : { title: `${num(wrong.length)} of ${num(items.length)} didn't work`, detail: `${item.name}: ${err.title}. ${err.detail ?? ''}`, fix: err.fix });
}
export const makeFolder = async (id, folder, name) => { const made = await api('files/folder', { id, path: join(folder, name.trim()) }); touch(); tell('Folder made'); return made; };
/** Word and Excel files can't be empty, so a new one starts as a document with nothing in it. */
const blank = async (name) => { const kind = OFFICE[ending(name)]; return kind === 'word' ? [await (await import('./blank')).newDocument()] : kind === 'sheet' ? [await (await import('./workbook')).newWorkbook()] : []; };
export const makeFile = async (id, folder, name) => { const made = await send(new Blob(await blank(name.trim())), { id, path: join(folder, name.trim()), quiet: true }); touch(); return made; };
export const rename = async (id, item, name) => { const into = join(parent(item.path), name.trim()); await api('files/move', { id, from: item.path, into }); followed(id, item.path, into); touch(); tell('Renamed'); };
export const moveTo = (id, items, folder) => {
  const moving = items.filter((i) => parent(i.path) !== folder && i.path !== folder);
  return moving.length ? each(moving, async (i) => { await api('files/move', { id, from: i.path, into: join(folder, i.name) }); followed(id, i.path, join(folder, i.name)); }, `Moved to ${folder ? base(folder) : 'the top folder'}`) : undefined;
};
export const askRemove = (id, items, then) => ask(items.length === 1 ? `Delete ${items[0].name}?` : `Delete ${num(items.length)} things?`, `${items.length === 1 && items[0].type === 'folder' ? 'Everything in it goes along. ' : ''}${isCloud(connection(id)) ? `You can get it back from ${kindOf(connection(id)).bin}.` : 'You can get it back from the trash. Links to it stop working right away.'}`, 'Delete', async () => {
  then?.();
  const [gone, back] = [[], []];
  const undo = connection(id)?.does.trash ? () => ({ label: 'Undo', run: async () => { await putBack(id, gone); for (const again of back) again(); } }) : undefined;
  await each(items, async (i) => { gone.push({ ...i, id: (await api('files/remove', { id, path: i.path })).trashed }); back.push(lost(id, i.path)); }, undo ? 'Moved to the trash' : 'Moved to the recycle bin', undo);
}, true);
/** Undoes deleting. A server doesn't say what something is called in its trash, so that's looked up. */
async function putBack(id, items) {
  const { items: trash } = items.every((i) => i.id) ? { items: [] } : await api('files/trash', { id }); // The newest comes first.
  const found = items.map((i) => (i.id ? i : trash.find((t) => t.path === i.path))).filter(Boolean);
  if (found.length < items.length) throw { title: 'This can\'t be undone', detail: 'It isn\'t in the trash any more, or this server deletes everything for good right away.' };
  await restore(id, found);
}
export const restore = (id, items) => each(items, (i) => api('files/restore', { id, item: i.id }), items.length === 1 ? `${items[0].name} is back where it was` : 'They\'re back where they were');
export const purge = (id, items) => each(items, (i) => api('files/purge', { id, item: i.id }), 'Deleted for good');
export const emptyTrash = async (id) => { await api('files/purge', { id, all: true }); touch(); tell('The trash is empty'); };

// ---------- cut, copy and paste ----------
set({ clip: null });
/** Remembers things for pasting them into another folder. Nothing happens before that. With `copy`, they also stay where they are. */
export function cut(id, items, copy = false) {
  set({ clip: { id, items: brief(items), copy } });
  // Files that were copied on the computer earlier would be pasted instead otherwise.
  navigator.clipboard?.writeText(items.map((i) => i.name).join('\n')).catch(() => {});
  tell(`${items.length === 1 ? items[0].name : `${num(items.length)} things`} ${copy ? 'copied' : 'cut'}. Paste ${items.length === 1 ? 'it' : 'them'} into another folder${copy ? ' or connection' : ''}`);
}
/** Whether what was cut or copied can go to a folder: not into itself, and not to where it is already, unless it's a copy. */
export const canPaste = (id, folder) => {
  const { clip } = get();
  if (!clip) return false;
  if (clip.id !== id) return true;
  return (clip.copy || clip.items.some((i) => parent(i.path) !== folder)) && !clip.items.some((i) => i.type === 'folder' && (folder === i.path || folder.startsWith(`${i.path}/`)));
};
export async function paste(id, folder) {
  const { clip } = get();
  if (!clip) return;
  if (!canPaste(id, folder)) throw { title: 'This can\'t be pasted here', detail: 'It\'s in this folder already, or this folder is a part of it.' };
  if (clip.copy) { await copyTo(clip.id, clip.items, id, folder); return; }
  set({ clip: null });
  // Between connections things are only ever copied, so nothing is gone when one of them fails.
  if (clip.id !== id) await copyTo(clip.id, clip.items, id, folder); else await moveTo(id, clip.items, folder);
}

// ---------- opening ----------
const TEXT = new Set('txt md markdown log csv tsv json jsonc json5 xml yaml yml toml ini cfg conf config env properties html htm css scss sass less js mjs cjs jsx ts mts cts tsx vue svelte astro py rb php java kt kts c h cpp cc hpp cs go rs swift dart lua r pl sh bash zsh fish ps1 bat cmd sql graphql gql proto diff patch tex srt vtt gitignore gitattributes editorconfig dockerfile makefile'.split(' '));
const PICTURE = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', ico: 'image/x-icon', svg: 'image/svg+xml' };
const OFFICE = { docx: 'word', docm: 'word', dotx: 'word', xlsx: 'sheet', xlsm: 'sheet', xltx: 'sheet' };
/** Documents that LibreOffice shows as pages, for reading. */
const PAGES = new Set('doc dot dotm odt ott fodt rtf wps wpd ppt pptx pptm pps ppsx ppsm pot potx potm odp otp fodp xls xlt xlsb xltm ods ots fods odg fodg vsd vsdx pub'.split(' '));
const VIDEO = new Set('mp4 m4v mov webm mkv ogv'.split(' '));
const AUDIO = new Set('mp3 wav flac m4a aac ogg oga opus'.split(' '));
const MOST = { pdf: 50 * 1024 * 1024, pages: 50 * 1024 * 1024, text: 5 * 1024 * 1024, picture: 50 * 1024 * 1024, word: 25 * 1024 * 1024, sheet: 25 * 1024 * 1024 };
export const ending = (name) => { const i = name.lastIndexOf('.'); return (i < 0 ? name : name.slice(i + 1)).toLowerCase(); };
export const pictureType = (name) => PICTURE[ending(name)];
/** What a file opens in here: 'text', 'word' and 'sheet' for editing, 'picture', 'pdf', 'video', 'audio', 'preview' and 'pages' for looking at, or null. */
export function opensIn({ name, type, bytes, online, saveAs }) {
  if (online && /\.(docx|xlsx|pptx)$/.test(saveAs)) return 'preview'; // Google's own documents can be had as a PDF.
  if (type === 'folder' || online) return null;
  const end = ending(name);
  const kind = OFFICE[end] ?? (PICTURE[end] ? 'picture' : end === 'pdf' ? 'pdf' : VIDEO.has(end) ? 'video' : AUDIO.has(end) ? 'audio' : TEXT.has(end) || /^\.(env\..+|\w+rc)$/i.test(name) ? 'text' : PAGES.has(end) ? 'pages' : null);
  if (bytes > MOST[kind]) return OFFICE[end] && !(bytes > MOST.pages) ? 'pages' : null; // Too large to edit, but not to read.
  return kind;
}
/** What a document that's only read here can be turned into, to edit it. Slides can't. */
export const editable = (name) => (/^(doc|dot|dotm|odt|ott|fodt|rtf|wps|wpd)$/.test(ending(name)) ? 'docx' : /^(xls|xlt|xlsb|xltm|ods|ots|fods)$/.test(ending(name)) ? 'xlsx' : null);
export const isView = (kind) => ['picture', 'pdf', 'video', 'audio', 'preview', 'pages'].includes(kind);
/** With `old`, it's that older version. */
export async function read(id, path, preview, old) {
  const res = await fetch('/api/files/open', { method: 'POST', headers: { 'x-devdrop': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ id, path, preview, old }) }).catch(() => { throw { title: 'DevDrop isn\'t running any more', fix: 'Open DevDrop again.' }; });
  if (!res.ok) throw await res.json().catch(() => ({ title: 'Something went wrong' }));
  return { bytes: new Uint8Array(await res.arrayBuffer()), version: res.headers.get('x-version') };
}

const MARK = '\ufeff'; // Some programs put this in front of a text. It's kept, but not shown.
/** Text as it can be edited, or null when it isn't UTF-8: saving that would damage it. */
export function toText(bytes) {
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); } catch { return null; }
  if (text.includes('\0')) return null;
  const mark = text.startsWith(MARK) ? MARK : '';
  text = text.slice(mark.length);
  // A file with both kinds of line ends keeps each of them where it is.
  const windows = text.includes('\r\n') && !/(^|[^\r])\n|\r(?!\n)/.test(text);
  return { text, mark, separator: windows ? '\r\n' : '\n' };
}
