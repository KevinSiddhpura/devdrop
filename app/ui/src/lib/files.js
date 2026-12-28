// Files on their way, and what the files page and the editor ask for. The page sends uploads itself, because only it can read what was dropped on it.
import { api, ask, get, set, showError, tell } from '@/lib/store';
import { num, plural } from '@/lib/format';
import { isCloud, kindOf } from '@/lib/kinds';

export const join = (folder, name) => (folder ? `${folder}/${name}` : name);
export const parent = (path) => path.split('/').slice(0, -1).join('/');
export const base = (path) => path.split('/').at(-1);

set({ transfers: [], uploads: [], touched: 0 });
const connection = (id) => get().saved.find((c) => c.id === id);
/** Something in a connection changed, so an open list looks again. */
const touch = () => set({ touched: get().touched + 1 });

// ---------- the list of transfers ----------
const going = (t) => ['waiting', 'running'].includes(t.state);
/** Uploads that wait or were refused are only known here, and everything else by the service. */
export function allTransfers({ transfers, uploads }) {
  const known = new Map(transfers.map((t) => [t.key, t]));
  const mine = uploads.map((u) => { const t = known.get(u.key); known.delete(u.key); return { ...u, done: u.state === 'done' ? u.size : u.state === 'running' ? t?.done ?? 0 : 0, again: u.tries > 1 && u.state === 'running' }; });
  return [...mine, ...known.values()];
}
let timer;
let quick = false;
export async function loadTransfers() {
  clearTimeout(timer);
  try { set({ transfers: await api('transfers') }); } catch { /* The rest of the page says so. */ }
  clearTimeout(timer);
  const busy = allTransfers(get()).some(going);
  if (quick && !busy) { const failed = allTransfers(get()).filter((t) => t.state === 'failed').length; tell(failed ? `${plural(failed, 'file')} didn't come through` : 'All files are through'); }
  quick = busy;
  if (busy) timer = setTimeout(loadTransfers, 400);
}
export const download = async (id, items) => { set({ transfers: await api('transfers/download', { id, items: items.map(({ path, type, bytes, saveAs }) => ({ path, type, bytes, saveAs })) }) }); tell(items.length === 1 ? `Downloading ${items[0].name}` : `Downloading ${num(items.length)} things`); loadTransfers(); };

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
export const fromPicker = (list) => ({ found: [...list].map((file) => ({ file, path: file.name })), folders: [] });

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
  if (t.kind === 'download') return api('transfers/cancel', { key: t.key }).then(loadTransfers);
  if (stops.has(t.key)) stops.get(t.key).abort(); else { change(t.key, { state: 'cancelled' }); files.delete(t.key); }
  return loadTransfers();
}
export function retry(t) {
  if (t.kind === 'download') return api('transfers/retry', { key: t.key }).then(loadTransfers);
  if (!files.has(t.key)) throw { title: 'This file has to be chosen again' };
  change(t.key, { state: 'waiting', problem: null });
  return next();
}
export const canRetry = (t) => ['failed', 'cancelled'].includes(t.state) && (t.kind === 'download' || files.has(t.key));
export const show = (t) => api('transfers/show', { key: t.key }).catch(showError);
export async function clearFinished() {
  for (const u of get().uploads) if (!going(u)) files.delete(u.key);
  set({ uploads: get().uploads.filter(going) });
  await api('transfers/clear', {});
  await loadTransfers();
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
export const rename = async (id, item, name) => { await api('files/move', { id, from: item.path, into: join(parent(item.path), name.trim()) }); touch(); tell('Renamed'); };
export const moveTo = (id, items, folder) => {
  const moving = items.filter((i) => parent(i.path) !== folder && i.path !== folder);
  return moving.length ? each(moving, (i) => api('files/move', { id, from: i.path, into: join(folder, i.name) }), `Moved to ${folder ? base(folder) : 'the top folder'}`) : undefined;
};
export const askRemove = (id, items, then) => ask(items.length === 1 ? `Delete ${items[0].name}?` : `Delete ${num(items.length)} things?`, `${items.length === 1 && items[0].type === 'folder' ? 'Everything in it goes along. ' : ''}${isCloud(connection(id)) ? `You can get it back from ${kindOf(connection(id)).bin}.` : 'You can get it back from the trash. Links to it stop working right away.'}`, 'Delete', async () => {
  then?.();
  const gone = [];
  const undo = connection(id)?.does.trash ? () => ({ label: 'Undo', run: () => putBack(id, gone) }) : undefined;
  await each(items, async (i) => gone.push({ ...i, id: (await api('files/remove', { id, path: i.path })).trashed }), undo ? 'Moved to the trash' : 'Moved to the recycle bin', undo);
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

// ---------- cut and paste ----------
set({ clip: null });
/** Remembers things for pasting them into another folder. Nothing moves before that. */
export function cut(id, items) {
  set({ clip: { id, items } });
  // Files that were copied on the computer earlier would be pasted instead otherwise.
  navigator.clipboard?.writeText(items.map((i) => i.name).join('\n')).catch(() => {});
  tell(`${items.length === 1 ? items[0].name : `${num(items.length)} things`} cut. Paste ${items.length === 1 ? 'it' : 'them'} into another folder`);
}
/** Whether what was cut can go to a folder: not to another connection, and not into itself. */
export const canPaste = (id, folder) => { const { clip } = get(); return Boolean(clip && clip.id === id && clip.items.some((i) => parent(i.path) !== folder) && !clip.items.some((i) => folder === i.path || folder.startsWith(`${i.path}/`))); };
export async function paste(id, folder) {
  const { clip } = get();
  if (!clip) return;
  if (clip.id !== id) throw { title: 'Things can\'t be moved to another connection yet', detail: `They are in ${connection(clip.id)?.name ?? 'another one'}.`, fix: 'Download them there, then upload them here.' };
  if (!canPaste(id, folder)) throw { title: 'This can\'t be pasted here', detail: 'It\'s in this folder already, or this folder is a part of it.' };
  set({ clip: null });
  await moveTo(id, clip.items, folder);
}

// ---------- opening ----------
const TEXT = new Set('txt md markdown log csv tsv json jsonc json5 xml yaml yml toml ini cfg conf config env properties html htm css scss sass less js mjs cjs jsx ts mts cts tsx vue svelte astro py rb php java kt kts c h cpp cc hpp cs go rs swift dart lua r pl sh bash zsh fish ps1 bat cmd sql graphql gql proto diff patch tex srt vtt gitignore gitattributes editorconfig dockerfile makefile'.split(' '));
const PICTURE = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', ico: 'image/x-icon', svg: 'image/svg+xml' };
const OFFICE = { docx: 'word', docm: 'word', dotx: 'word', xlsx: 'sheet', xlsm: 'sheet', xltx: 'sheet' };
const VIDEO = new Set('mp4 m4v mov webm mkv ogv'.split(' '));
const AUDIO = new Set('mp3 wav flac m4a aac ogg oga opus'.split(' '));
const MOST = { pdf: 50 * 1024 * 1024, text: 5 * 1024 * 1024, picture: 50 * 1024 * 1024, word: 25 * 1024 * 1024, sheet: 25 * 1024 * 1024 };
export const ending = (name) => { const i = name.lastIndexOf('.'); return (i < 0 ? name : name.slice(i + 1)).toLowerCase(); };
export const pictureType = (name) => PICTURE[ending(name)];
/** What a file opens in here: 'text', 'word' and 'sheet' for editing, 'picture', 'pdf', 'video', 'audio' and 'preview' for looking at, or null. */
export function opensIn({ name, type, bytes, online, saveAs }) {
  if (online && /\.(docx|xlsx|pptx)$/.test(saveAs)) return 'preview'; // Google's own documents can be had as a PDF.
  if (type === 'folder' || online) return null;
  const end = ending(name);
  const kind = OFFICE[end] ?? (PICTURE[end] ? 'picture' : end === 'pdf' ? 'pdf' : VIDEO.has(end) ? 'video' : AUDIO.has(end) ? 'audio' : TEXT.has(end) ? 'text' : null);
  return kind && !(bytes > MOST[kind]) ? kind : null;
}
export const isView = (kind) => ['picture', 'pdf', 'video', 'audio', 'preview'].includes(kind);
export async function read(id, path, preview) {
  const res = await fetch('/api/files/open', { method: 'POST', headers: { 'x-devdrop': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ id, path, preview }) }).catch(() => { throw { title: 'DevDrop isn\'t running any more', fix: 'Open DevDrop again.' }; });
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
