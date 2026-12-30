// The saved connections. The list holds no secrets: those are in the vault, tied to the connection and its address.
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { readList, writeList } from '../shared/list-file.js';
import { Problem } from '../shared/problem.js';
import * as google from './clouds/google-drive.js';
import * as onedrive from './clouds/onedrive.js';
import { signIn } from './clouds/sign-in.js';
import { remember } from './clouds/web.js';
import * as server from './own-server.js';
import { Vault } from './vault.js';

/** What each kind of connection can do, all in the same shape. The ones with a `service` are signed in to in the browser. */
const KINDS = { server, google, onedrive };
const ID = /^[0-9a-f-]{36}$/;

const cleaned = (text, most) => String(text ?? '').replace(/[\s\p{Cc}\p{Cf}]+/gu, ' ').trim().slice(0, most);
const same = (a, b) => a.localeCompare(b, undefined, { sensitivity: 'accent' }) === 0;

const plain = (err) => { const { title = 'Something went wrong', detail = err.message, fix = '' } = err instanceof Problem ? err : {}; return { title, detail, fix }; };
/** On its own row, a connection already has the button that a sign-in needs. */
const refused = (kind, err) => ({ status: 'locked', about: null, problem: { ...plain(err), ...(kind.service && { fix: '' }) }, at: Date.now() });

export class Connections {
  #live = new Map(); // id -> { status, about, problem, at }
  #checks = new Map(); // id -> { stop, done } while one is on its way
  #memory = new Map(); // id -> what a kind remembers about a connection until DevDrop closes
  #signing = new Map(); // key -> { stop, done } for a sign-in in the browser

  constructor({ dataDir, vault = new Vault(dataDir), kinds = KINDS, log = () => {} }) {
    Object.assign(this, { file: path.join(dataDir, 'connections.json'), vault, kinds, log });
  }

  #read() { return readList(this.file).filter((c) => c && typeof c.id === 'string' && typeof c.address === 'string' && Object.hasOwn(this.kinds, c.kind)); }
  #find(id) { const c = this.#read().find((x) => x.id === id); if (!c) throw new Problem('This connection isn\'t there any more'); return c; }

  /** For the page. There's nothing secret in it. */
  list() {
    return this.#read().map(({ id, kind, name, group, address, account }) => {
      const { status = 'unknown', about = null, problem = null, at = null } = this.#live.get(id) ?? {};
      return { id, kind, name, group: group ?? '', ...(account ? { account } : { address }), does: this.kinds[kind].does, status, about, problem, at, busy: this.#checks.has(id) };
    });
  }

  /** What a kind gets to work with. `keep` saves a new sign-in in place of the old one. */
  #to({ id, address }, secret) {
    if (!this.#memory.has(id)) this.#memory.set(id, {});
    const memory = this.#memory.get(id);
    return { address, secret, memory, keep: async (next) => { if (this.#memory.get(id) === memory) await this.vault.save(id, address, next); } };
  }
  /** The saved secret couldn't be opened, so it has to be given again. */
  #shut({ kind, name }) {
    const { service } = this.kinds[kind];
    const why = 'It was saved by another Windows account or on another computer, so it can\'t be opened here.';
    return service ? new Problem(`Sign in to ${name} again`, why, 'Go to Files, open it there and choose Sign in.') : new Problem(`Type the token of ${name} again`, why, 'Go to Files, open it there and choose Type token.');
  }

  #name(name, usual, list, id) {
    const wanted = cleaned(name, 60) || usual;
    if (list.some((c) => c.id !== id && same(c.name, wanted))) throw new Problem('You already have a connection with this name', wanted, 'Choose another name, so you can tell them apart.');
    return wanted;
  }
  #once(address, list, id) {
    const other = list.find((c) => c.id !== id && c.address === address);
    if (other) throw new Problem('This server is already connected', `It's in your list as ${other.name}.`);
  }
  #secret(text) {
    const secret = String(text ?? '').trim();
    if (!/^[\x21-\x7e]{1,4096}$/.test(secret)) throw new Problem(secret ? 'This token can\'t be right' : 'Fill in the token of your server', secret ? 'It has spaces or letters in it that a token never has.' : '', 'Copy AUTH_TOKEN from the .env file on your server.');
    return secret;
  }
  #kind(kind) { if (!Object.hasOwn(this.kinds, kind)) throw new Problem('This version can\'t connect to that yet'); return this.kinds[kind]; }

  /** Only saved once it works, so a typing mistake never ends up in the list. */
  async add({ kind = 'server', name, group, address: typed, secret: given }) {
    const to = this.#kind(kind);
    const link = to.parseLink?.(typed);
    if (link) ({ address: typed, secret: given } = link);
    const address = to.parseAddress(typed);
    const secret = this.#secret(given);
    this.#once(address, this.#read());
    const usual = new URL(address).hostname;
    this.#name(name, usual, this.#read());
    const { secret: own, about } = await to.connect({ address, secret }, { name: os.hostname() });
    // Something may have been added while the server was answering.
    const list = this.#read();
    this.#once(address, list);
    const entry = { id: randomUUID(), kind, name: this.#name(name, usual, list), group: cleaned(group, 40), address };
    await this.vault.save(entry.id, address, own);
    writeList(this.file, [...this.#read(), entry]);
    this.#live.set(entry.id, { status: 'ok', about, problem: null, at: Date.now() });
    this.log(`Connected to ${entry.name}`);
    return entry.id;
  }

  // ---------- signing in in the browser ----------
  /** Which kinds this copy can connect to. The clouds need an id that the maker of the app gets from Google and Microsoft. */
  ready() { return Object.fromEntries(Object.entries(this.kinds).map(([kind, { service }]) => [kind, !service || Boolean(service.client().id)])); }

  /** Starts a sign-in, for a new connection or, with `id`, for one that has to sign in again. The page opens `url` in the browser. */
  async signIn({ kind, id, name, group }) {
    const old = id === undefined ? null : this.#find(id);
    const to = this.#kind(old?.kind ?? kind);
    if (!to.service) throw new Problem('This isn\'t signed in to in a browser');
    if (!to.service.client().id) throw new Problem(`This copy of DevDrop can't connect to ${to.service.name} yet`, `DevDrop still has to be registered with ${to.service.name}.`, 'Look for a newer version.');
    if (!old && cleaned(name, 60)) this.#name(name, '', this.#read());
    for (const other of this.#signing.values()) other.stop.abort(); // Only one window can ask for it at a time.
    const [key, stop] = [randomUUID(), new AbortController()];
    const { url, done } = await signIn(to.service, { signal: stop.signal, finish: (tokens) => this.#signedIn(to, { kind: old?.kind ?? kind, old, name, group }, tokens, stop.signal) });
    this.#signing.set(key, { stop, done });
    return { key, url };
  }
  /** Waits until it's over. */
  async signedIn(key) {
    const going = ID.test(key ?? '') && this.#signing.get(key);
    if (!going) throw new Problem('This sign-in is over', '', 'Start again.');
    try { return await going.done; } finally { this.#signing.delete(key); }
  }
  cancelSignIn(key) { this.#signing.get(key)?.stop.abort(); }

  async #signedIn(to, { kind, old, name, group }, tokens, signal) {
    const { service } = to;
    if (!tokens.refresh_token) throw new Problem(`${service.name} only allowed access for an hour`, '', 'Try again.');
    const memory = {};
    remember({ memory }, tokens);
    const session = { secret: tokens.refresh_token, memory, keep: async () => {} };
    const { subject, name: account } = await to.account(session, tokens);
    const about = await to.inspect(session, { signal });
    signal.throwIfAborted();
    const address = `${kind}:${subject}`;
    const list = this.#read();
    if (old && old.address !== address) throw new Problem('That\'s another account', `This connection is for ${old.account}, but you signed in as ${account}.`, 'Try again with the right account, or make a new connection for this one.');
    // The same account twice would be the same files twice, so it's only signed in again.
    const there = list.find((c) => c.address === address);
    const id = there?.id ?? randomUUID();
    const usual = list.some((c) => same(c.name, account)) ? `${account}, ${service.name}` : account;
    const entry = there ? { ...there, account } : { id, kind, name: this.#name(name, usual, list), group: cleaned(group, 40), address, account };
    this.#checks.get(id)?.stop.abort();
    await this.vault.save(id, address, tokens.refresh_token);
    const now = this.#read();
    writeList(this.file, there ? now.map((c) => (c.id === id ? { ...c, account } : c)) : [...now, entry]);
    this.#memory.set(id, memory);
    this.#live.set(id, { status: 'ok', about, problem: null, at: Date.now() });
    this.log(`Connected to ${entry.name}`);
    return { id, name: entry.name, again: Boolean(there) };
  }

  /** A new address always needs the token again, so changing the list can't send the old one somewhere else. */
  async edit({ id, name, group, address: typed, secret: given }) {
    const old = this.#find(id);
    const to = this.#kind(old.kind);
    if (to.service) [typed, given] = []; // Those only change by signing in.
    const link = to.parseLink?.(given) ?? to.parseLink?.(typed);
    if (link) ({ address: typed, secret: given } = link);
    const address = typed === undefined ? old.address : to.parseAddress(typed);
    const moved = address !== old.address;
    if (moved && !given) throw new Problem('Type the token again', 'It was saved for the old address, so it isn\'t sent to the new one by itself.');
    const list = this.#read();
    this.#once(address, list, id);
    this.#name(name ?? old.name, old.name, list, id);
    if (given) {
      const secret = this.#secret(given);
      const { secret: own, about } = await to.connect({ address, secret }, { name: os.hostname() });
      this.#find(id); // It may have been removed meanwhile.
      this.#checks.get(id)?.stop.abort();
      await this.#leave(old);
      await this.vault.save(id, address, own);
      this.#live.set(id, { status: 'ok', about, problem: null, at: Date.now() });
    }
    const now = this.#read();
    writeList(this.file, now.map((c) => (c.id === id ? { ...c, address, name: this.#name(name ?? c.name, c.name, now, id), group: group === undefined ? c.group : cleaned(group, 40) } : c)));
  }

  renameGroup({ from, to }) {
    const wanted = cleaned(to, 40);
    if (!wanted) throw new Problem('Fill in a name for the group');
    writeList(this.file, this.#read().map((c) => (c.group === from ? { ...c, group: wanted } : c)));
  }

  /** Tells a server that this computer's token isn't used any more. It's fine if it can't be reached: then somebody can still do that from another computer. */
  async #leave(entry) {
    const { id, kind, name, address } = entry;
    const secret = await this.vault.load(id, address).catch(() => null);
    if (secret) this.kinds[kind].disconnect(this.#to(entry, secret)).catch((err) => { if (!['not_found', 'old', 'token'].includes(err.code)) this.log(`${name} wasn't told that this computer is disconnected: ${err.title ?? err.message}`); });
  }

  async remove(id) {
    const entry = this.#find(id);
    const { name } = entry;
    this.#checks.get(id)?.stop.abort();
    await this.#leave(entry);
    this.#memory.delete(id); // So a question that's still going on can't save a new sign-in any more.
    this.vault.remove(id); // First, so a list that can't be saved never leaves a secret behind.
    writeList(this.file, this.#read().filter((c) => c.id !== id));
    this.#live.delete(id);
    this.log(`Removed ${name}`);
  }

  /** Runs something on a connection: `run(kind, to)`. A token that isn't accepted any more is noted, so the page asks for it. */
  async use(id, run) {
    const entry = this.#find(id);
    const { kind, address } = entry;
    const secret = await this.vault.load(id, address);
    if (secret === null) throw this.#shut(entry);
    try { return await run(this.kinds[kind], this.#to(entry, secret)); } catch (err) {
      if (err.code === 'token' && this.#live.get(id)) this.#live.set(id, refused(this.kinds[kind], err));
      throw err;
    }
  }

  /** Looks whether a connection still works. What it found is in list(). Pressing twice asks once. */
  check(id) {
    const running = this.#checks.get(id);
    if (running) return running.done;
    const entry = this.#find(id);
    const stop = new AbortController();
    const done = this.#check(entry, stop.signal).finally(() => { if (this.#checks.get(id)?.stop === stop) this.#checks.delete(id); });
    this.#checks.set(id, { stop, done });
    return done;
  }
  async #check(entry, signal) {
    const { id, kind, name, address } = entry;
    let next;
    try {
      const secret = await this.vault.load(id, address);
      if (secret === null) next = { status: 'locked', about: null, problem: { ...plain(this.#shut(entry)), fix: '' } };
      else next = { status: 'ok', about: await this.kinds[kind].inspect(this.#to(entry, secret), { signal }), problem: null };
    } catch (err) {
      next = err.code === 'token' ? refused(this.kinds[kind], err) : { status: 'problem', about: this.#live.get(id)?.about ?? null, problem: plain(err) };
    }
    if (signal.aborted) return; // It was removed or changed meanwhile, so this says nothing about it any more.
    const before = this.#live.get(id)?.status;
    this.#live.set(id, { ...next, at: Date.now() });
    if (before !== next.status) this.log(next.status === 'ok' ? `Connected to ${name}` : `${name}: ${next.problem.title}`, { bad: next.status !== 'ok' });
  }
  /** Leaves out a token that was refused. Trying it again and again would make the server block this computer. */
  checkAll() { return Promise.all(this.#read().filter((c) => this.#live.get(c.id)?.status !== 'locked').map((c) => this.check(c.id))); }

  stop() { for (const { stop } of [...this.#checks.values(), ...this.#signing.values()]) stop.abort(); }
}
