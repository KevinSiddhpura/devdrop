// Films and music, which the window plays while they come in. It asks for them by an address that nobody can guess, and jumps to any place in them.
import { randomBytes } from 'node:crypto';
import path from 'node:path';

const KEPT = 20;
/** Only these are ever given out with a type of their own. Everything else could be a page. */
const TYPES = { '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/mp4', '.webm': 'video/webm', '.mkv': 'video/webm', '.ogv': 'video/ogg', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.flac': 'audio/flac', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.opus': 'audio/ogg' };

export class Media {
  #open = new Map(); // key -> { id, path, version }

  constructor({ links, log }) { this.links = links; this.log = log; }

  add(id, at) {
    const key = randomBytes(16).toString('hex');
    this.#open.set(key, { id, path: at });
    for (const old of this.#open.keys()) { if (this.#open.size <= KEPT) break; this.#open.delete(old); }
    return `/media/${key}`;
  }

  async answer(req, res, key, headers) {
    const one = this.#open.get(key);
    const type = one && TYPES[path.extname(one.path).toLowerCase()];
    if (!type) { res.writeHead(404, headers); res.end(); return; }
    const from = Number(/^bytes=(\d+)-/.exec(req.headers.range ?? '')?.[1] ?? 0);
    const stop = new AbortController();
    res.on('close', () => stop.abort()); // The player ends a request as soon as it jumps, and starts another one.
    try {
      await this.links.use(one.id, (kind, to) => kind.download(to, {
        path: one.path, from, version: one.version, signal: stop.signal, sink: () => res,
        onStart: ({ start, size, version }) => {
          one.version = version;
          const part = Boolean(req.headers.range) && size > 0 && start === from;
          res.writeHead(part ? 206 : 200, { ...headers, 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': size - start, ...(part && { 'Content-Range': `bytes ${start}-${size - 1}/${size}` }) });
        },
      }));
    } catch (err) {
      if (stop.signal.aborted) return;
      this.log(`${path.basename(one.path)} couldn't be played. ${err.title ?? err.message}`, { bad: true });
      if (res.headersSent) res.destroy(); else { res.writeHead(502, headers); res.end(); }
    }
  }
}
