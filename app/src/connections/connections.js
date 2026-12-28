// The saved connections. The list holds no secrets: those are in the vault, tied to the connection and its address.
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { readList, writeList } from '../shared/list-file.js';
import { Problem } from '../shared/problem.js';
import * as server from './own-server.js';
import { Vault } from './vault.js';

/** What each kind of connection can do. Google Drive and OneDrive join here in the same shape. */
const KINDS = { server };

const cleaned = (text, most) => String(text ?? '').replace(/[\s\p{Cc}\p{Cf}]+/gu, ' ').trim().slice(0, most);
const same = (a, b) => a.localeCompare(b, undefined, { sensitivity: 'accent' }) === 0;

const plain = (err) => { const { title = 'Something went wrong', detail = err.message, fix = '' } = err instanceof Problem ? err : {}; return { title, detail, fix }; };

export class Connections {
  #live = new Map(); // id -> { status, about, problem, at }
  #checks = new Map(); // id -> { stop, done } while one is on its way

  constructor({ dataDir, vault = new Vault(dataDir), kinds = KINDS, log = () => {} }) {
    Object.assign(this, { file: path.join(dataDir, 'connections.json'), vault, kinds, log });
  }

  #read() { return readList(this.file).filter((c) => c && typeof c.id === 'string' && typeof c.address === 'string' && Object.hasOwn(this.kinds, c.kind)); }
  #find(id) { const c = this.#read().find((x) => x.id === id); if (!c) throw new Problem('This connection isn\'t there any more'); return c; }

  /** For the page. There's nothing secret in it. */
  list() {
    return this.#read().map(({ id, kind, name, group, address }) => {
      const { status = 'unknown', about = null, problem = null, at = null } = this.#live.get(id) ?? {};
      return { id, kind, name, group: group ?? '', address, status, about, problem, at, busy: this.#checks.has(id) };
    });
  }

  #name(name, address, list, id) {
    const wanted = cleaned(name, 60) || new URL(address).hostname;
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
    const address = to.parseAddress(typed);
    const secret = this.#secret(given);
    this.#once(address, this.#read());
    this.#name(name, address, this.#read());
    const { secret: own, about } = await to.connect({ address, secret }, { name: os.hostname() });
    // Something may have been added while the server was answering.
    const list = this.#read();
    this.#once(address, list);
    const entry = { id: randomUUID(), kind, name: this.#name(name, address, list), group: cleaned(group, 40), address };
    await this.vault.save(entry.id, address, own);
    writeList(this.file, [...this.#read(), entry]);
    this.#live.set(entry.id, { status: 'ok', about, problem: null, at: Date.now() });
    this.log(`Connected to ${entry.name}`);
    return entry.id;
  }

  /** A new address always needs the token again, so changing the list can't send the old one somewhere else. */
  async edit({ id, name, group, address: typed, secret: given }) {
    const old = this.#find(id);
    const to = this.#kind(old.kind);
    const address = typed === undefined ? old.address : to.parseAddress(typed);
    const moved = address !== old.address;
    if (moved && !given) throw new Problem('Type the token again', 'It was saved for the old address, so it isn\'t sent to the new one by itself.');
    const list = this.#read();
    this.#once(address, list, id);
    this.#name(name ?? old.name, address, list, id);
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
    writeList(this.file, now.map((c) => (c.id === id ? { ...c, address, name: this.#name(name ?? c.name, address, now, id), group: group === undefined ? c.group : cleaned(group, 40) } : c)));
  }

  renameGroup({ from, to }) {
    const wanted = cleaned(to, 40);
    if (!wanted) throw new Problem('Fill in a name for the group');
    writeList(this.file, this.#read().map((c) => (c.group === from ? { ...c, group: wanted } : c)));
  }

  /** Tells a server that this computer's token isn't used any more. It's fine if it can't be reached: then somebody can still do that from another computer. */
  async #leave({ id, kind, name, address }) {
    const secret = await this.vault.load(id, address).catch(() => null);
    if (secret) this.kinds[kind].disconnect({ address, secret }).catch((err) => { if (!['not_found', 'old', 'token'].includes(err.code)) this.log(`${name} wasn't told that this computer is disconnected: ${err.title ?? err.message}`); });
  }

  async remove(id) {
    const entry = this.#find(id);
    const { name } = entry;
    this.#checks.get(id)?.stop.abort();
    await this.#leave(entry);
    this.vault.remove(id); // First, so a list that can't be saved never leaves a secret behind.
    writeList(this.file, this.#read().filter((c) => c.id !== id));
    this.#live.delete(id);
    this.log(`Removed ${name}`);
  }

  /** Runs something on a connection: `run(kind, to)`. A token that isn't accepted any more is noted, so the page asks for it. */
  async use(id, run) {
    const { kind, name, address } = this.#find(id);
    const secret = await this.vault.load(id, address);
    if (secret === null) throw new Problem(`Type the token of ${name} again`, 'It was saved by another Windows account or on another computer, so it can\'t be opened here.', 'Go to Connections and choose Type token.');
    try { return await run(this.kinds[kind], { address, secret }); } catch (err) {
      if (err.code === 'token' && this.#live.get(id)) this.#live.set(id, { status: 'locked', about: null, problem: plain(err), at: Date.now() });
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
  async #check({ id, kind, name, address }, signal) {
    let next;
    try {
      const secret = await this.vault.load(id, address);
      if (secret === null) next = { status: 'locked', about: null, problem: { title: 'Type the token again', detail: 'It was saved by another Windows account or on another computer, so it can\'t be opened here.', fix: '' } };
      else next = { status: 'ok', about: await this.kinds[kind].inspect({ address, secret }, { signal }), problem: null };
    } catch (err) {
      next = err.code === 'token' ? { status: 'locked', about: null, problem: plain(err) } : { status: 'problem', about: this.#live.get(id)?.about ?? null, problem: plain(err) };
    }
    if (signal.aborted) return; // It was removed or changed meanwhile, so this says nothing about it any more.
    const before = this.#live.get(id)?.status;
    this.#live.set(id, { ...next, at: Date.now() });
    if (before !== next.status) this.log(next.status === 'ok' ? `Connected to ${name}` : `${name}: ${next.problem.title}`, { bad: next.status !== 'ok' });
  }
  /** Leaves out a token that was refused. Trying it again and again would make the server block this computer. */
  checkAll() { return Promise.all(this.#read().filter((c) => this.#live.get(c.id)?.status !== 'locked').map((c) => this.check(c.id))); }

  stop() { for (const { stop } of this.#checks.values()) stop.abort(); }
}
