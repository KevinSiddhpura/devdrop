// The passwords of links that were made on this computer, so they can be copied again. A server only keeps them in a way that
// nobody can read. Here they are in the vault, encrypted like the sign-ins, with one entry for each connection.
import { Problem } from '../shared/problem.js';

const entry = (id) => `links:${id}`;
/** The last part of a link's address stays the same when the domain changes. A link that was off gets another one. */
const codeOf = (url) => /\/s\/([\w-]+)$/.exec(url ?? '')?.[1];

export class LinkPasswords {
  #last = Promise.resolve();

  constructor({ vault, log = () => {} }) { Object.assign(this, { vault, log }); }

  async #read(id) {
    try { return JSON.parse(await this.vault.load(entry(id), 'links') ?? '{}'); } catch { return {}; }
  }
  /** One change after another, so none is lost. The link itself works without this, so a failure is only noted. */
  #change(id, change) {
    this.#last = this.#last.then(async () => {
      const known = await this.#read(id);
      const before = JSON.stringify(known);
      change(known);
      const after = JSON.stringify(known);
      if (after === before) return;
      if (after === '{}') this.vault.remove(entry(id));
      else await this.vault.save(entry(id), 'links', after);
    }).catch((err) => this.log(`The password of a link couldn't be kept: ${err.message}`, { bad: true }));
    return this.#last;
  }

  /** `mark` is what the server calls this password. It changes with the password, wherever that is done. */
  keep(id, url, password, mark = null) {
    const code = codeOf(url);
    return code ? this.#change(id, (known) => { known[code] = { password, mark, at: Date.now() }; }) : undefined;
  }
  /** The link with this password has another address now. */
  follow(id, url, mark) {
    return this.#change(id, (known) => {
      const [before] = Object.entries(known).find(([, one]) => mark && one.mark === mark) ?? [];
      const code = codeOf(url);
      if (!before || before === code) return;
      known[code] = { ...known[before], at: Date.now() };
      delete known[before];
    });
  }
  /** Forgets those of links that aren't there any more. `urls` are all that were at the time `asked`, so newer ones stay. */
  tidy(id, urls, asked) {
    const there = new Set(urls.map(codeOf));
    return this.#change(id, (known) => { for (const code of Object.keys(known)) if (!there.has(code) && known[code].at < asked) delete known[code]; });
  }
  forget(id) { return this.#change(id, (known) => { for (const code of Object.keys(known)) delete known[code]; }); }

  async get(id, url, mark = null) {
    await this.#last;
    const known = await this.#read(id);
    const code = codeOf(url);
    const found = code && Object.hasOwn(known, code) ? known[code] : null;
    // An older server gives no mark, so it can't tell.
    if (!found || (found.mark && mark && found.mark !== mark)) throw new Problem('DevDrop doesn\'t have this password', 'It only keeps those of links that were made on this computer, since the version that can copy them.', 'To get one you can copy, change the link and choose A new one.');
    return found.password;
  }
}
