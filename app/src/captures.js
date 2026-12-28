// Pictures and films of the screen: the keys that take one, where they go, the ones that aren't sent yet, and the links of those that are.
// Taking them is the window's work, because only it can see the screen.
import { randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { replaceFile } from './shared/list-file.js';
import { Problem } from './shared/problem.js';

export const WAYS = ['area', 'window', 'screen', 'record', 'text', 'pin', 'color', 'paste'];
const USUAL = { on: false, keys: { area: 'Control+PrintScreen', window: 'Control+Alt+PrintScreen', screen: 'Control+Shift+PrintScreen', record: 'Shift+PrintScreen', text: 'Control+Alt+T', pin: '', color: '', paste: 'Control+Alt+V' }, after: 'edit', ends: null, id: null, folder: 'Screenshots' };
const [DRAFTS, SENT] = [10, 100];
/** The largest picture or text that's taken. A picture of several large screens is far below it. */
export const LARGEST = 100 * 1024 * 1024;
const KEY = /^[0-9a-f]{32}$/;
/** At least one of these has to be held, or a letter couldn't be typed any more in any program. */
const HELD = ['Control', 'Alt', 'Shift', 'Super'];
const ALONE = /^(PrintScreen|F([1-9]|1\d|2[0-4]))$/;
const PRESSED = /^([A-Z0-9]|F([1-9]|1\d|2[0-4])|PrintScreen|Insert|Home|End|PageUp|PageDown)$/;
/** Whether something is a shortcut, such as Control+PrintScreen. An empty one is off. */
export function isShortcut(text) {
  if (text === '') return true;
  if (typeof text !== 'string') return false;
  const held = text.split('+');
  const key = held.pop();
  if (!PRESSED.test(key) || held.some((h) => !HELD.includes(h)) || new Set(held).size !== held.length) return false;
  return ALONE.test(key) || held.some((h) => h !== 'Shift');
}
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const isPicture = (bytes) => bytes.subarray(0, 8).equals(PNG);
/** Whether it really is what it's sent as, and what its file is called then. */
const KINDS = {
  picture: { is: isPicture, not: 'That isn\'t a picture', name: 'Screenshot', end: 'png' },
  gif: { is: (bytes) => /^GIF8[79]a/.test(bytes.toString('latin1', 0, 6)), not: 'That isn\'t a GIF', name: 'Recording', end: 'gif' },
  text: { is: () => true, name: 'Text', end: 'txt' },
};
/** The window writes a recording here while it goes on, however long it gets. The name is always the same, so nobody can point to another file. */
const RECORDING = 'recording.part';

export class Captures {
  #state;
  #taken = []; // The ways whose shortcut belongs to another program.
  /** `window` is what only the window's process can do. Without it, nothing can be taken. */
  constructor({ links, transfers, dataDir, window = {}, log = () => {} }) {
    Object.assign(this, { links, transfers, window, log, file: path.join(dataDir, 'captures.json'), drafts: path.join(dataDir, 'captures') });
    let kept = {};
    try { kept = JSON.parse(fs.readFileSync(this.file, 'utf8')) ?? {}; } catch { /* The first time. */ }
    // A shortcut that came with a newer version stays off where somebody chose the same one for something else before.
    const chosen = Object.values(kept.keys ?? {});
    const usual = Object.fromEntries(Object.entries(USUAL.keys).map(([way, key]) => [way, chosen.includes(key) ? '' : key]));
    this.#state = { ...USUAL, ...kept, keys: { ...usual, ...kept.keys }, sent: Array.isArray(kept.sent) ? kept.sent : [] };
    try { this.recorded(); } catch { /* None was cut off when DevDrop closed. */ }
  }

  #save(patch) { this.#state = { ...this.#state, ...patch }; replaceFile(this.file, JSON.stringify(this.#state)); }
  /** What the window has to know. Called at the start, and whenever it changes. */
  tell() { const { on, keys, after } = this.#state; this.window.capturing?.({ keys: on ? keys : {}, after: this.#ready() ? after : 'edit', ready: this.#ready() }); }
  /** The window says which shortcuts it couldn't get. */
  refused(ways) { this.#taken = WAYS.filter((w) => Array.isArray(ways) && ways.includes(w)); }
  #ready() { return this.links.list().some((c) => c.id === this.#state.id); }

  view() {
    const { sent, ...settings } = this.#state;
    return { ...settings, id: this.#ready() ? settings.id : null, can: Boolean(this.window.capture), taken: this.#taken, sent, drafts: this.#waiting() };
  }
  change({ on, keys, after, ends, id, folder }) {
    const patch = {};
    if (ends !== undefined) { if (![null, 1, 7, 30].includes(ends)) throw new Problem('That can\'t be chosen'); patch.ends = ends; }
    if (on !== undefined) patch.on = on === true;
    if (after !== undefined) { if (!['edit', 'send'].includes(after)) throw new Problem('That can\'t be chosen'); patch.after = after; }
    if (id !== undefined) { if (!this.links.list().some((c) => c.id === id)) throw new Problem('This connection isn\'t there any more'); patch.id = id; }
    if (folder !== undefined) { if (typeof folder !== 'string' || folder.length > 1000) throw new Problem('That folder can\'t be used'); patch.folder = folder; }
    if (keys !== undefined) {
      const all = { ...this.#state.keys };
      for (const way of WAYS) if (keys?.[way] !== undefined) all[way] = keys[way];
      if (!Object.values(all).every(isShortcut)) throw new Problem('That shortcut can\'t be used', '', 'Hold Ctrl or Alt and press a letter, a number, a function key or Print Screen.');
      const used = Object.values(all).filter(Boolean);
      if (new Set(used).size !== used.length) throw new Problem('Something else here has that shortcut already', '', 'Choose another one.');
      patch.keys = all;
    }
    this.#save(patch);
    this.tell();
  }
  /** Starts taking one, for the buttons on the page. */
  take(way) {
    if (!WAYS.includes(way) || !this.window.capture) throw new Problem('That only works in the DevDrop app');
    this.window.capture(way);
  }

  // ---------- not sent yet ----------
  #place(key, end = 'png') { if (!KEY.test(key ?? '')) throw new Problem('That capture isn\'t there any more'); return path.join(this.drafts, `${key}.${end}`); }
  #waiting() {
    let names = [];
    try { names = fs.readdirSync(this.drafts).filter((n) => KEY.test(n.slice(0, -4)) && /\.(png|mp4)$/.test(n)); } catch { /* None yet. */ }
    return names.map((n) => ({ key: n.slice(0, -4), kind: n.endsWith('.mp4') ? 'film' : 'picture', when: fs.statSync(path.join(this.drafts, n)).mtimeMs })).sort((a, b) => b.when - a.when);
  }
  #tidy() { for (const old of this.#waiting().slice(DRAFTS)) this.discard(old.key); }
  /** Keeps a picture until somebody has looked at it. Only the newest ones stay. */
  keep(bytes) {
    if (!isPicture(bytes)) throw new Problem('That isn\'t a picture');
    fs.mkdirSync(this.drafts, { recursive: true });
    const key = randomBytes(16).toString('hex');
    fs.writeFileSync(this.#place(key), bytes, { mode: 0o600 });
    this.#tidy();
    return { key };
  }
  /** Keeps what was recorded, in the same way. */
  recorded() {
    const part = path.join(this.drafts, RECORDING);
    if (!fs.statSync(part, { throwIfNoEntry: false })?.size) throw new Problem('Nothing was recorded');
    const key = randomBytes(16).toString('hex');
    fs.renameSync(part, this.#place(key, 'mp4'));
    this.#tidy();
    return { key };
  }
  /** Where a recording is, for playing it. */
  film(key) { const file = this.#place(key, 'mp4'); if (!fs.existsSync(file)) throw new Problem('That recording isn\'t there any more'); return file; }
  open(key) { try { return fs.readFileSync(this.#place(key)); } catch (err) { if (err instanceof Problem || err.code === 'ENOENT') throw new Problem('That capture isn\'t there any more', '', 'Take it again.'); throw err; } }
  discard(key) { for (const end of ['png', 'mp4']) fs.rmSync(this.#place(key, end), { force: true, maxRetries: 5, retryDelay: 100 }); }

  // ---------- sending ----------
  /** Uploads something, and gives its link. A film is read from where it's kept, everything else comes as `bytes`. The name can't be guessed, because on your own server the link is all somebody needs. */
  async send(bytes, { key, kind = 'picture' } = {}) {
    const film = kind === 'film' ? this.film(key) : null;
    const sort = film ? { name: 'Recording', end: 'mp4' } : Object.hasOwn(KINDS, kind) && KINDS[kind];
    if (!sort) throw new Problem('That can\'t be sent');
    if (!film && !bytes.length) throw new Problem('There is nothing to send');
    if (!film && !sort.is(bytes)) throw new Problem(sort.not);
    if (!this.#ready()) throw new Problem('Choose where captures go first', '', 'Open Captures in DevDrop and choose a connection.');
    const { id, folder, ends } = this.#state;
    const now = new Date();
    const two = (n) => String(n).padStart(2, '0');
    const name = `${sort.name} ${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}-${two(now.getMinutes())}-${two(now.getSeconds())} ${randomBytes(8).toString('hex')}.${sort.end}`;
    if (folder) await this.#folder(id, folder);
    const size = film ? fs.statSync(film).size : bytes.length;
    const body = Object.assign(film ? fs.createReadStream(film) : Readable.from([bytes]), { headers: { 'content-length': String(size) } });
    const made = await this.transfers.upload(body, { key: randomUUID(), id, path: folder ? `${folder}/${name}` : name, conflict: 'keep', quiet: true }).finally(() => body.destroy());
    // In a folder that's shared, a file only has a link when it gets one of its own.
    if ((ends || made.limit?.shared) && this.links.list().find((c) => c.id === id)?.does.links) {
      const expires = ends ? new Date(now.getTime() + ends * 24 * 60 * 60 * 1000).toISOString() : null;
      // A link that never ends isn't what was asked for, so nothing stays there then. The capture itself is still here.
      try { Object.assign(made, await this.links.use(id, (kind, to) => kind.changeLink(to, made.path, { expires }))); } catch (err) { await this.links.use(id, (kind, to) => kind.remove(to, made.path)).catch(() => {}); throw err; }
    }
    const url = made.url ?? made.web ?? null;
    const one = { id, path: made.path, name: made.name ?? name, type: 'file', bytes: size, modified: now.toISOString(), url, open: Boolean(made.url) };
    this.#save({ sent: [one, ...this.#state.sent].slice(0, SENT) });
    if (key) this.discard(key);
    return one;
  }
  /** Makes the folder with everything above it, if it isn't there. */
  async #folder(id, folder) {
    const parts = folder.split('/');
    for (let n = 1; n <= parts.length; n++) await this.links.use(id, (kind, to) => kind.createFolder(to, parts.slice(0, n).join('/'))).catch((err) => { if (err.code !== 'exists') throw err; });
  }
  /** Takes one off the list, or all of them. The files stay where they are. */
  forget(one) { this.#save({ sent: one ? this.#state.sent.filter((s) => !(s.id === one.id && s.path === one.path)) : [] }); }
}
