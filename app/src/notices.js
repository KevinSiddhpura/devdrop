// Tells you when somebody opened one of your links or sent you files, and when something that took long is finished.
// Your servers count that. DevDrop looks at the numbers every few minutes, and remembers the last ones it saw.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { replaceFile } from './shared/list-file.js';

const EVERY = 2 * 60_000;
const LONG = 20_000; // Whoever waited for less is still looking at it.
const files = (n) => `${n} ${n === 1 ? 'file' : 'files'}`;
/** Links of single files are known by their path. It isn't written down, because it says what the file is. */
const keyOf = (at) => createHash('sha256').update(at).digest('base64url').slice(0, 16);
const last = (at) => at.split('/').at(-1);
const few = (names) => (names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', '));

export class Notices {
  #file;
  #seen = {}; // connection -> { link: [opened, received] }
  constructor({ links, desktop, dataDir, window = {}, log = () => {} }) {
    Object.assign(this, { links, desktop, window, log });
    this.#file = path.join(dataDir, 'notices.json');
    try { this.#seen = JSON.parse(fs.readFileSync(this.#file, 'utf8')) ?? {}; } catch { /* The first time. */ }
  }
  watch() { this.timer = setInterval(() => this.look().catch((err) => this.log(`Links couldn't be looked at. ${err.message}`, { bad: true })), EVERY); this.timer.unref(); }
  stop() { clearInterval(this.timer); }

  /** Asks every server of your own what happened since the last time. */
  async look() {
    const all = this.links.list();
    const next = Object.fromEntries(Object.entries(this.#seen).filter(([id]) => all.some((c) => c.id === id)));
    const [opened, arrived] = [[], []];
    for (const c of all.filter((x) => x.does.shares && x.status !== 'locked')) {
      const found = await this.links.use(c.id, (kind, to) => kind.shares(to)).catch(() => null);
      if (!found) continue; // It says so where its files are.
      const before = this.#seen[c.id];
      const now = {};
      const count = (key, name, open = 0, got = 0) => {
        now[key] = [open, got];
        if (!before) return; // Nothing is news the first time.
        const [was, had] = before[key] ?? [0, 0];
        if (open > was && !got) opened.push(name);
        if (got > had) arrived.push([name, got - had]);
      };
      for (const s of found.items) count(s.id, s.name, s.opened);
      for (const l of found.links) count(keyOf(l.path), last(l.path), l.opened);
      for (const r of found.requests) count(r.id, r.name, 0, r.received);
      next[c.id] = now;
    }
    if (JSON.stringify(next) !== JSON.stringify(this.#seen)) { this.#seen = next; replaceFile(this.#file, JSON.stringify(next)); }
    if (!this.desktop?.settings.links) return;
    if (arrived.length) this.#say(`${files(arrived.reduce((n, [, got]) => n + got, 0))} arrived`, few(arrived.map(([name]) => name)));
    if (opened.length) this.#say(opened.length === 1 ? 'Your link was opened' : `${opened.length} of your links were opened`, few(opened));
  }
  #say(title, text) { this.window.say?.({ title, text, to: 'shared' }); }

  /** The page says when everything that was on its way is through. It's only shown when the window isn't in front. */
  finished({ done, failed, took }) {
    if (!(took >= LONG) || !this.desktop?.settings.transfers) return;
    const [good, bad] = [Math.max(0, Math.floor(done) || 0), Math.max(0, Math.floor(failed) || 0)];
    if (good + bad) this.window.say?.({ title: bad ? `${files(bad)} didn't come through` : `${files(good)} ${good === 1 ? 'is' : 'are'} through`, text: bad && good ? `${files(good)} ${good === 1 ? 'is' : 'are'} through.` : bad ? 'DevDrop shows why.' : 'Everything is done.', quiet: true });
  }
}
