// Uploads, downloads and copies on their way. A file always goes straight through, so its size doesn't matter for memory. A copy to another
// connection waits in a file of its own in between, so that each half can go on where its line broke.
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { replaceFile } from '../shared/list-file.js';
import { Problem } from '../shared/problem.js';
import { freePlace, safeName } from './names.js';

const AT_ONCE = 3;
const TRIES = 5; // A connection that breaks is picked up again this many times.
const KEPT = 500; // How many finished ones stay in the list.
const DEPTH = 32;
const last = (at) => at.split('/').at(-1);
const join = (folder, name) => (folder ? `${folder}/${name}` : name);
const KEY = /^[0-9a-f-]{36}$/;

export class Transfers {
  #all = new Map(); // key -> transfer
  #used = new Set(); // Places on this computer that a download is going to.

  /** `window` is what only the window's process can do: show(file) and choose(folder). */
  constructor({ links, dataDir, downloads, window = {}, pause = 2000, log = () => {} }) {
    Object.assign(this, { links, standard: downloads, window, pause, log, file: path.join(dataDir, 'files.json'), between: path.join(dataDir, 'copying') });
    fs.rmSync(this.between, { recursive: true, force: true }); // What an unexpected end left there.
  }

  // ---------- the folder for downloads ----------
  get folder() { try { const { downloads } = JSON.parse(fs.readFileSync(this.file, 'utf8')); if (typeof downloads === 'string' && path.isAbsolute(downloads)) return downloads; } catch { /* Nobody chose one. */ } return this.standard; }
  /** Only a folder that somebody picks in the window of Windows itself, so the page can't write just anywhere. */
  async choose() {
    if (!this.window.choose) throw new Problem('A folder can only be chosen in the DevDrop window');
    const folder = await this.window.choose(this.folder);
    if (folder) replaceFile(this.file, JSON.stringify({ downloads: folder }));
    return { folder: this.folder };
  }
  usual() { fs.rmSync(this.file, { force: true }); return { folder: this.folder }; }

  // ---------- what the page sees ----------
  list() { return [...this.#all.values()].filter((t) => !t.quiet).map(({ key, id, kind, name, path: at, into, size, done, sent, state, problem, tries }) => ({ key, id, kind, name, path: into ?? at, size, done: kind === 'copy' ? Math.floor((done + sent) / 2) : done, state, problem, again: tries > 1 && state === 'running' })); }
  /** What an update or quitting would cut off, in words, or null. */
  busy() {
    const going = [...this.#all.values()].filter((t) => ['waiting', 'running'].includes(t.state));
    if (!going.length) return null;
    return [['upload', 'an upload', 'uploads'], ['download', 'a download', 'downloads'], ['copy', 'a copy', 'copies']].map(([kind, one, more]) => {
      const n = going.filter((t) => t.kind === kind).length;
      return n > 1 ? `${n} ${more}` : n ? one : '';
    }).filter(Boolean).join(' and ');
  }
  /** Something is shown in its folder, never opened, because it came from somewhere else. */
  show(key) {
    const t = this.#all.get(key);
    if (!t?.place || t.state !== 'done' || !fs.existsSync(t.place)) throw new Problem('This file isn\'t there any more', 'It was moved or deleted after it was downloaded.');
    this.window.show?.(t.place);
  }
  cancel(key) {
    for (const t of key ? [this.#all.get(key)] : this.#all.values()) if (t && ['waiting', 'running'].includes(t.state)) { t.state = 'cancelled'; t.stop.abort(); if (!t.going) this.#tidy(t); }
    this.#next();
  }
  /** Takes finished ones off the list. */
  clear(key) { for (const t of key ? [this.#all.get(key)] : this.#all.values()) if (t && !['waiting', 'running'].includes(t.state)) { this.#tidy(t); this.#all.delete(t.key); } }
  stop() { this.stopped = true; this.cancel(); }

  #add(t) {
    this.#all.set(t.key, t);
    for (const old of this.#all.values()) { if (this.#all.size <= KEPT) break; if (['done', 'cancelled'].includes(old.state)) this.#all.delete(old.key); }
    return t;
  }

  // ---------- up ----------
  /** The page sends the file itself, and tries again itself, because only it can read the file. `key` is one the page made up. */
  async upload(body, { key, id, path: at, conflict = 'fail', version, quiet }) {
    const size = Number(body.headers['content-length']);
    if (!KEY.test(key ?? '') || !Number.isSafeInteger(size) || size < 0 || typeof at !== 'string') throw new Problem('That upload can\'t be done');
    if (['waiting', 'running'].includes(this.#all.get(key)?.state)) throw new Problem('This file is on its way already');
    const t = this.#add({ key, id, kind: 'upload', name: at.split('/').at(-1), path: at, size, done: 0, state: 'running', problem: null, tries: 1, quiet: Boolean(quiet), stop: new AbortController(), going: true });
    const gone = () => t.stop.abort(); // The page was closed or stopped sending.
    body.once('aborted', gone);
    try {
      const made = await this.links.use(id, (kind, to) => kind.upload(to, { path: at, body, size, conflict, version, signal: t.stop.signal, onBytes: (n) => { t.done += n; } }));
      t.state = 'done';
      return made;
    } catch (err) {
      if (t.stop.signal.aborted) { t.state = 'cancelled'; throw new Problem('The upload was cancelled'); }
      this.#fail(t, err);
      throw err;
    } finally { t.going = false; body.off('aborted', gone); }
  }

  // ---------- down ----------
  /** Puts files, and everything in folders, on the list. */
  async download({ id, items }) {
    if (!Array.isArray(items) || !items.length) throw new Problem('Choose something to download');
    const folder = this.folder;
    fs.mkdirSync(folder, { recursive: true });
    for (const { path: at, type, bytes, saveAs, old } of items) {
      if (typeof at !== 'string' || !at) throw new Problem('Choose something to download');
      if (type === 'folder') await this.#folder(id, at, this.#claim(folder, safeName(at.split('/').at(-1)), true), 0);
      else this.#queue(id, at, bytes, folder, saveAs, typeof old === 'string' ? old : undefined);
    }
    this.#next();
  }
  #claim(folder, name, make = false) {
    const place = freePlace(folder, name, this.#used);
    if (make) fs.mkdirSync(place, { recursive: true }); else this.#used.add(place.toLowerCase());
    return place;
  }
  async #folder(id, at, into, depth) {
    if (depth > DEPTH || this.stopped) return;
    const { items } = await this.links.use(id, (kind, to) => kind.list(to, at));
    for (const item of items) {
      // A shortcut to a folder can lead back to where it is, and that would never end.
      if (item.type === 'folder') { if (!item.link) await this.#folder(id, item.path, this.#claim(into, safeName(item.name), true), depth + 1); } else this.#queue(id, item.path, item.bytes, into, item.saveAs);
    }
    this.#next();
  }
  /** `as` is another name for the file, for a document that becomes a file only by downloading it, and `old` an older version. */
  #queue(id, at, size, folder, as, old) {
    const name = as || at.split('/').at(-1);
    const place = this.#claim(folder, safeName(name));
    const key = randomUUID();
    this.#add({ key, id, kind: 'download', name, path: at, old, size: Number(size) || 0, done: 0, state: 'waiting', problem: null, tries: 0, place, part: `${place}.${key.slice(0, 8)}.part`, stop: new AbortController(), going: false });
  }

  // ---------- across ----------
  /** Copies files, and everything in folders, to a folder of the same or another connection. `conflict` says what happens to a name that's
   *  taken there: 'replace', 'keep' for both, 'skip' or 'fail'. Folders with the same name are put together, except with 'keep'. */
  async copy({ id, items, to, into = '', conflict = 'fail' }) {
    if (!Array.isArray(items) || !items.length || items.some((i) => typeof i?.path !== 'string' || !i.path) || typeof into !== 'string') throw new Problem('Choose something to copy');
    if (!['replace', 'keep', 'skip', 'fail'].includes(conflict)) throw new Problem('That copy can\'t be made');
    if (id === to && items.some((i) => i.type === 'folder' && `${into}/`.startsWith(`${i.path}/`))) throw new Problem('A folder can\'t be copied into itself', '', 'Choose another folder.');
    const taken = new Set((await this.links.use(to, (kind, t) => kind.list(t, into))).items.map((i) => i.name.toLowerCase()));
    for (const item of items) {
      let name = this.#nameAt(to, item);
      const again = taken.has(name.toLowerCase());
      if (again && conflict === 'skip') continue;
      const itself = id === to && join(into, name) === item.path;
      if (item.type === 'folder') {
        if (again && (itself || conflict === 'keep')) { const stem = name; for (let n = 1; taken.has(name.toLowerCase()); n++) name = `${stem} (${n})`; }
        taken.add(name.toLowerCase());
        await this.#copyFolder(id, item.path, to, join(into, name), conflict === 'replace' ? 'replace' : 'keep', 0);
      } else this.#queueCopy(id, item, to, join(into, name), itself ? 'keep' : conflict === 'skip' ? 'fail' : conflict);
    }
    this.#next();
  }
  /** What something is called in another connection. Google Drive takes every name, and the others don't. */
  #nameAt(to, { path: at, saveAs }) { const name = saveAs || last(at); return this.links.list().find((c) => c.id === to)?.kind === 'google' ? name : safeName(name); }
  async #copyFolder(id, at, to, into, conflict, depth) {
    if (depth > DEPTH || this.stopped) return;
    await this.links.use(to, (kind, t) => kind.createFolder(t, into)).catch((err) => { if (err.code !== 'exists') throw err; });
    const { items } = await this.links.use(id, (kind, t) => kind.list(t, at));
    for (const item of items) {
      const place = join(into, this.#nameAt(to, item));
      if (item.type === 'folder') { if (!item.link) await this.#copyFolder(id, item.path, to, place, conflict, depth + 1); } else this.#queueCopy(id, item, to, place, conflict);
    }
    this.#next();
  }
  #queueCopy(from, { path: at, bytes }, to, into, conflict) {
    const key = randomUUID();
    const size = Number(bytes) || 0;
    const largest = this.links.list().find((c) => c.id === to)?.about?.largest;
    const t = this.#add({ key, id: to, from, kind: 'copy', name: last(into), path: at, into, conflict, size, done: 0, sent: 0, state: 'waiting', problem: null, tries: 0, part: path.join(this.between, key), stop: new AbortController(), going: false });
    if (largest && size > largest) this.#fail(t, new Problem('This file is too large for the server', `Its limit is ${Math.floor(largest / 1048576) || '<1'} MB.`, 'Raise MAX_FILE_SIZE in the .env file on the server, then restart DevDrop there.'));
  }

  retry(key) {
    const t = this.#all.get(key);
    if (!['download', 'copy'].includes(t?.kind) || !['failed', 'cancelled'].includes(t.state) || t.going) throw new Problem('This can\'t be started again');
    // Something else may have taken its name in the meantime.
    if (t.place && !this.#used.has(t.place.toLowerCase())) { t.place = this.#claim(path.dirname(t.place), path.basename(t.place)); t.part = `${t.place}.${key.slice(0, 8)}.part`; }
    Object.assign(t, { state: 'waiting', problem: null, tries: 0, stop: new AbortController() });
    this.#next();
  }
  #next() {
    if (this.stopped) return;
    const all = [...this.#all.values()].filter((t) => t.kind !== 'upload');
    let free = AT_ONCE - all.filter((t) => t.going).length;
    for (const t of all) if (t.state === 'waiting' && free-- > 0) this.#run(t).finally(() => this.#next());
  }
  async #run(t) {
    Object.assign(t, { state: 'running', going: true });
    const { signal } = t.stop;
    try {
      for (;;) {
        t.tries++;
        try { if (!t.here) await this.#fetch(t, signal); if (t.kind === 'copy') await this.#pass(t, signal); break; } catch (err) {
          if (signal.aborted || err.code !== 'lost' || t.tries >= TRIES) throw err;
          await sleep(this.pause * t.tries, null, { signal });
        }
      }
      if (t.place) fs.renameSync(t.part, t.place);
      t.state = 'done';
    } catch (err) {
      if (signal.aborted) t.state = 'cancelled'; else this.#fail(t, err);
    } finally {
      t.going = false;
      if (t.state !== 'failed') this.#tidy(t); // What a failed one has is kept, so trying again goes on from there.
    }
  }
  async #fetch(t, signal) {
    let from = 0;
    if (t.version) try { from = fs.statSync(t.part).size; } catch { /* It starts at the beginning. */ }
    fs.mkdirSync(path.dirname(t.part), { recursive: true });
    const size = await this.links.use(t.from ?? t.id, (kind, to) => kind.download(to, {
      path: t.path, old: t.old, from, version: t.version, signal,
      onStart: ({ start, size: all, version }) => { Object.assign(t, { done: start, size: all, version }); },
      sink: (start) => fs.createWriteStream(t.part, { flags: start ? 'a' : 'w' }),
      onBytes: (n) => { t.done += n; },
    }));
    t.size = size;
    if (fs.statSync(t.part).size !== size) { t.version = null; throw new Problem('The download isn\'t complete', '', 'Try again.'); }
    if (t.kind === 'copy') { t.here = true; return; }
    // Windows then warns before it runs a program that came from somewhere else, as it does in a browser.
    if (process.platform === 'win32') try { fs.writeFileSync(`${t.part}:Zone.Identifier`, '[ZoneTransfer]\r\nZoneId=3\r\n'); } catch { /* Not every disk can keep that. */ }
  }
  /** The second half of a copy. */
  async #pass(t, signal) {
    t.sent = 0;
    const body = fs.createReadStream(t.part);
    try {
      const made = await this.links.use(t.id, (kind, to) => kind.upload(to, { path: t.into, body, size: t.size, conflict: t.conflict, signal, onBytes: (n) => { t.sent += n; } }));
      if (made?.name) t.name = made.name;
    } finally { body.destroy(); }
  }
  #tidy(t) {
    if (t.kind === 'copy') {
      Object.assign(t, { here: false, version: null, ...(t.state === 'done' && { done: t.size, sent: t.size }) });
      fs.rmSync(t.part, { force: true });
      try { fs.rmdirSync(this.between); } catch { /* Others are still on their way, or none was. */ }
      return;
    }
    if (t.kind !== 'download') return;
    this.#used.delete(t.place.toLowerCase());
    if (t.state !== 'done') { t.version = null; fs.rmSync(t.part, { force: true }); }
  }
  #fail(t, err) {
    const { title = 'Something went wrong', detail = err.message, fix = '' } = err instanceof Problem ? err : {};
    Object.assign(t, { state: 'failed', problem: { title, detail, fix } });
    this.log(`The ${t.kind} of a file didn't work: ${title}`, { bad: true });
  }
}
