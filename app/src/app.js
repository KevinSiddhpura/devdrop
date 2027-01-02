// Answers the interface. Only the window that was started together with this process gets an answer.
import { createHash, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Captures, LARGEST } from './captures.js';
import { Connections } from './connections/connections.js';
import { LinkPasswords } from './connections/link-passwords.js';
import { Media } from './files/media.js';
import { Transfers } from './files/transfers.js';
import { officeFile } from './office/files.js';
import { DOWNLOADS, PUBLIC } from './paths.js';
import { Notices } from './notices.js';
import { Problem } from './shared/problem.js';
import { allNews } from './update/news.js';
import { SMALL, Updater } from './update/update.js';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.cjs': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.txt': 'text/plain', '.woff': 'font/woff', '.woff2': 'font/woff2', '.wasm': 'application/wasm' };
/** The window's process knows these words too. */
const UNSAVED = 'a document with unsaved changes';
export const COOKIE = 'devdrop-session';
const digest = (text) => createHash('sha256').update(String(text)).digest();
/** The largest file that can be opened in the window. */
const OPENED = 50 * 1024 * 1024;
const HEADERS = {
  // Nobody else learns the address of the page. With "no-referrer", Chromium blocks files that are dragged out, because it adds the address itself.
  'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'Cross-Origin-Resource-Policy': 'same-origin',
  // Together these let the page use several threads, which reading documents needs.
  'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp',
  'Content-Security-Policy': "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; connect-src 'self'; media-src 'self'; worker-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
};

/**
 * `session` is made new at every start and known only to the window's process, which gives it to the page as a cookie that
 * scripts can't read. Without it, any program on this computer could use the connections.
 */
export function createApp({ dataDir, session, desktop, connections, updates, downloads = DOWNLOADS, window, log = () => {}, onQuit = () => {}, lookup, publicDir = PUBLIC }) {
  if (!session || session.length < 32) throw new Error('A session secret is needed');
  fs.mkdirSync(dataDir, { recursive: true });
  const links = connections ?? new Connections({ dataDir, log });
  const transfers = new Transfers({ links, dataDir, downloads, window, log });
  const media = new Media({ links, log });
  const captures = new Captures({ links, transfers, dataDir, window, log });
  const passwords = new LinkPasswords({ vault: links.vault, log });
  const notices = new Notices({ links, desktop, dataDir, window, log });
  notices.watch();
  const expected = digest(session);
  const known = (text) => timingSafeEqual(digest(text), expected);
  let asked = 0; // Requests being answered that an update has to wait for.
  let leaving = false;
  let unsaved = false; // Whether something in the window was changed and isn't saved yet.
  const busy = () => transfers.busy() ?? (unsaved ? UNSAVED : null);
  const updater = updates && new Updater({ dataDir, log, ...updates, restart: updates.restart && (async () => { leaving = true; await shutdown(); await updates.restart(); }), working: () => busy() ?? (asked ? SMALL : null) });
  if (updater) updater.watch(updates.first);

  const needUpdater = (run) => (body) => { if (!updater) throw new Problem('This copy can\'t update itself'); return run(body); };
  /** Something about the files of one connection. */
  const files = (run) => ({ id, ...body }) => links.use(id, (kind, to) => run(kind, to, body));
  const shares = (run) => files((kind, to, body) => { if (!kind.shares) throw new Problem('Only files on your own servers can be shared here'); return run(kind, to, body); });
  /** The same for a link that may have got a new password, which is kept for copying it later. */
  const locking = (run, wishOf = (body) => body) => async (body) => {
    const made = await run(body);
    const { password, address } = wishOf(body) ?? {};
    const mark = made && (made.limit ?? made).passwordMark;
    if (made?.url && typeof password === 'string') await passwords.keep(body.id, made.url, password, mark);
    else if (made?.url && address !== undefined) await passwords.follow(body.id, made.url, mark);
    return made;
  };
  const about = () => ({ ...desktop?.settings ?? { tray: true }, able: desktop?.able ?? false, busy: busy() });
  const routes = {
    'POST /api/files/list': files((kind, to, { path: at }) => kind.list(to, at ?? '')),
    'POST /api/files/open': files(async (kind, to, { path: at, preview, old }) => {
      const parts = [];
      let about;
      await kind.download(to, { path: at, preview: preview === true, old: typeof old === 'string' ? old : undefined, sink: () => new Writable({ write(part, _, next) { parts.push(part); next(); } }), onStart: (a) => { if (a.size > OPENED) throw new Problem('This file is too large to open here', '', 'Download it instead.'); about = a; } });
      return { bytes: Buffer.concat(parts), edition: about.edition };
    }),
    // Films and music are played while they come in, however large they are.
    'POST /api/files/play': ({ id, path: at }) => ({ url: media.add(id, String(at ?? '')) }),
    // Own servers have none. The page makes them itself then.
    'POST /api/files/thumbnail': files(async (kind, to, { path: at }) => { const bytes = await kind.thumbnail?.(to, at ?? '').catch(() => null); return bytes ? { bytes } : {}; }),
    'POST /api/files/search': files((kind, to, { text }) => kind.search(to, text ?? '')),
    'POST /api/files/folder': files((kind, to, { path: at }) => kind.createFolder(to, at ?? '')),
    'POST /api/files/move': files((kind, to, { from, into }) => kind.move(to, from, into)),
    'POST /api/files/link': locking(files((kind, to, { path: at, wish }) => { if (!kind.changeLink) throw new Problem('Only links of your own servers can be changed here'); return kind.changeLink(to, at ?? '', wish ?? null); }), (body) => body.wish),
    'POST /api/files/versions': files((kind, to, { path: at }) => kind.versions(to, at ?? '')),
    'POST /api/files/use-version': files((kind, to, { path: at, old }) => { if (typeof old !== 'string' || !old) throw new Problem('Choose a version'); return kind.useVersion(to, at ?? '', old); }),
    'POST /api/shares/list': async (body) => {
      const asked = Date.now();
      const all = await shares((kind, to) => kind.shares(to))(body);
      passwords.tidy(body.id, [...all.items, ...all.requests, ...all.links].map((one) => one.url), asked);
      return all;
    },
    'POST /api/shares/password': async ({ id, url, mark }) => ({ password: await passwords.get(id, url, mark) }),
    'POST /api/shares/add': locking(shares((kind, to, { paths, name, expires, password, address }) => kind.addShare(to, { paths, name, expires, password, address }))),
    'POST /api/shares/ask': locking(shares((kind, to, { path: at, ...wish }) => kind.addRequest(to, { path: at ?? '', ...wish }))),
    'POST /api/shares/change': locking(shares((kind, to, { share, wish }) => kind.changeShare(to, share, wish)), (body) => body.wish),
    'POST /api/shares/remove': shares((kind, to, { share }) => kind.removeShare(to, share)),
    'POST /api/files/remove': files(async (kind, to, { path: at }) => { const trashed = await kind.remove(to, at ?? ''); return typeof trashed === 'string' ? { trashed } : {}; }),
    'POST /api/files/trash': files((kind, to) => kind.trash(to)),
    'POST /api/files/restore': files((kind, to, { item }) => kind.restore(to, item)),
    'POST /api/files/purge': files(async (kind, to, { item, all }) => { if (!item && all !== true) throw new Problem('Choose something to delete'); await kind.purge(to, item); return {}; }),
    'POST /api/address': files((kind, to) => kind.address(to)),
    'POST /api/address/use': files((kind, to, { domain, token, duck }) => (domain === null ? kind.usualAddress(to) : kind.useDomain(to, domain, { lookup, token, duck }))),
    'POST /api/computers/list': files((kind, to) => kind.devices(to)),
    'POST /api/computers/remove': files(async (kind, to, { computer }) => { await kind.removeDevice(to, computer); return {}; }),
    'GET /api/transfers': () => transfers.list(),
    'POST /api/transfers/download': async (body) => { await transfers.download(body); return transfers.list(); },
    'POST /api/transfers/copy': async (body) => { await transfers.copy(body); return transfers.list(); },
    'POST /api/transfers/retry': ({ key }) => { transfers.retry(key); return transfers.list(); },
    'POST /api/transfers/cancel': ({ key }) => { transfers.cancel(key); return transfers.list(); },
    'POST /api/transfers/clear': ({ key }) => { transfers.clear(key); return transfers.list(); },
    'POST /api/transfers/show': ({ key }) => { transfers.show(key); return {}; },
    'GET /api/captures': () => captures.view(),
    'POST /api/captures/change': (body) => { captures.change(body); return captures.view(); },
    'POST /api/captures/take': ({ way }) => { captures.take(way); return {}; },
    'POST /api/captures/open': ({ key }) => ({ bytes: captures.open(key) }),
    'POST /api/captures/play': ({ key }) => ({ url: media.addFile(captures.film(key)) }),
    'POST /api/captures/discard': ({ key }) => { captures.discard(key); return captures.view(); },
    'POST /api/captures/forget': ({ item }) => { captures.forget(item); return captures.view(); },
    'GET /api/downloads': () => ({ folder: transfers.folder }),
    'POST /api/downloads/choose': () => transfers.choose(),
    'POST /api/downloads/usual': () => transfers.usual(),
    'GET /api/connections': () => links.list(),
    'POST /api/connections/add': async (body) => ({ id: await links.add(body) }),
    'GET /api/connections/kinds': () => links.ready(),
    'POST /api/connections/sign-in': (body) => links.signIn(body),
    'POST /api/connections/sign-in/wait': ({ key }) => links.signedIn(key),
    'POST /api/connections/sign-in/cancel': ({ key }) => { links.cancelSignIn(key); return {}; },
    'POST /api/connections/edit': async (body) => { await links.edit(body); return {}; },
    'POST /api/connections/group': (body) => { links.renameGroup(body); return {}; },
    'POST /api/connections/remove': async ({ id }) => { await links.remove(id); await passwords.forget(id); return {}; },
    'POST /api/connections/check': async ({ id }) => { await (id ? links.check(id) : links.checkAll()); return links.list(); },
    'GET /api/update': () => updater?.view() ?? null,
    'POST /api/update/check': needUpdater(async () => { await updater.check(); return updater.view(); }),
    'POST /api/update/start': needUpdater(() => { updater.start(); return updater.view(); }),
    'POST /api/update/cancel': needUpdater(() => { updater.cancel(); return updater.view(); }),
    'POST /api/update/later': needUpdater(() => { updater.later(); return updater.view(); }),
    'POST /api/update/turn': needUpdater(({ on }) => { updater.turn(on); return updater.view(); }),
    'POST /api/update/seen': needUpdater(() => { updater.seen(); return updater.view(); }),
    'GET /api/news': () => allNews(),
    'GET /api/desktop': about,
    'POST /api/desktop': (body) => { desktop?.change(body); return about(); },
    'POST /api/finished': (body) => { notices.finished(body); return {}; },
    'POST /api/unsaved': ({ on }) => { unsaved = on === true; return {}; },
    'POST /api/quit': () => { setTimeout(async () => { await shutdown(); onQuit(); }, 100); return {}; },
  };

  async function shutdown() { updater?.stop(); notices.stop(); transfers.stop(); links.stop(); }

  function send(res, status, type, body, extra) {
    res.writeHead(status, { 'Content-Type': type === 'application/wasm' ? type : `${type}; charset=utf-8`, ...HEADERS, ...extra });
    res.end(body);
  }
  const readBody = async (req) => {
    let text = '';
    req.setEncoding('utf8'); // A letter can be split between two chunks.
    for await (const chunk of req) { text += chunk; if (text.length > 1e6) throw new Problem('That request is too large'); }
    try { const body = text ? JSON.parse(text) : {}; if (body && typeof body === 'object' && !Array.isArray(body)) return body; } catch { /* handled below */ }
    throw new Problem('That request couldn\'t be read');
  };
  /** What comes as a file and not as JSON. */
  const puts = {
    'PUT /api/transfers/upload': (req, about) => transfers.upload(req, about),
    'PUT /api/captures/keep': async (req) => captures.keep(await readBytes(req)),
    'PUT /api/captures/recorded': async (req) => { await readBytes(req); return captures.recorded(); },
    'PUT /api/captures/send': async (req, about) => captures.send(await readBytes(req), about),
  };
  async function readBytes(req) {
    const parts = [];
    let size = 0;
    for await (const chunk of req) { size += chunk.length; if (size > LARGEST) throw new Problem('That\'s too large'); parts.push(chunk); }
    return Buffer.concat(parts);
  }
  /** A file that's dragged out of the window. Windows asks for it once it's dropped, with nothing but this address. */
  async function dragged(res, asked) {
    const stop = new AbortController();
    res.on('close', () => stop.abort());
    try {
      await links.use(asked.get('id'), (kind, to) => kind.download(to, {
        path: asked.get('path') ?? '', signal: stop.signal, sink: () => res,
        onStart: ({ size }) => { res.writeHead(200, { ...HEADERS, 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment', ...(size > 0 && { 'Content-Length': size }) }); },
      }));
    } catch (err) {
      if (stop.signal.aborted && !res.writable) return;
      log(`A file that was dragged out couldn't be downloaded. ${err.title ?? err.message}`, { bad: true });
      if (res.headersSent) res.destroy(); else send(res, 502, 'text/plain', '');
    }
  }
  /** The page sends the cookie by itself. The window's process sends the secret in a header. */
  function allowed(req) {
    const header = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
    if (header) return known(header);
    const cookie = (req.headers.cookie ?? '').split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`));
    return Boolean(cookie) && known(cookie.slice(COOKIE.length + 1));
  }

  const server = http.createServer(async (req, res) => {
    try {
      const { port } = server.address();
      // The first check stops websites that pretend to be this address, the second every other program and page.
      if (req.headers.host !== `127.0.0.1:${port}` || !allowed(req)) return send(res, 403, 'text/plain', 'Forbidden');
      const url = new URL(req.url, 'http://127.0.0.1');
      if (url.pathname.startsWith('/api/')) {
        const name = `${req.method} ${url.pathname}`;
        const upload = Object.hasOwn(puts, name);
        if (!upload && !Object.hasOwn(routes, name)) return send(res, 404, 'application/json', '{}');
        // A page elsewhere can't add this header without being asked first, and that is never allowed.
        if (req.headers['x-devdrop'] !== '1') return send(res, 403, 'text/plain', 'Forbidden');
        const counts = !upload && req.method === 'POST' && !url.pathname.startsWith('/api/update/');
        if (counts) asked++;
        try {
          if ((counts || upload) && leaving) throw new Problem('DevDrop is being updated', '', 'Wait a moment, then try again.');
          if (upload) return send(res, 200, 'application/json', JSON.stringify(await puts[name](req, Object.fromEntries(url.searchParams))));
          const body = req.method === 'POST' ? await readBody(req) : {};
          const answer = await routes[name](body);
          if (Buffer.isBuffer(answer?.bytes)) { res.setHeader('X-Version', answer.edition ?? ''); return send(res, 200, 'application/octet-stream', answer.bytes); }
          return send(res, 200, 'application/json', JSON.stringify(answer));
        } catch (err) {
          if (upload) req.resume(); // The page only listens once everything is sent.
          const { title, detail, fix, code } = err instanceof Problem ? err : { title: 'Something went wrong', detail: err.message, fix: '' };
          log(`${title}${detail ? `. ${detail}` : ''}`, { bad: true });
          return send(res, 400, 'application/json', JSON.stringify({ title, detail, fix, code }));
        } finally { if (counts) asked--; }
      }
      if (req.method === 'GET' && url.pathname.startsWith('/media/')) return await media.answer(req, res, url.pathname.slice(7), HEADERS);
      if (req.method === 'GET' && url.pathname === '/drag') return await dragged(res, url.searchParams);
      if (req.method === 'GET' && url.pathname.startsWith('/office/')) {
        const part = officeFile(url.pathname.slice(8));
        if (!part) return send(res, 404, 'text/plain', 'Not found');
        // LibreOffice writes small pieces of code for itself. In return it only gets its own files: not the page, the connections or the internet.
        const own = `http://${req.headers.host}/office/`;
        const rules = `default-src 'none'; script-src ${own} 'unsafe-eval'; connect-src ${own}; worker-src ${own}; frame-ancestors 'none'`;
        res.writeHead(200, { ...HEADERS, 'Content-Security-Policy': rules, 'Cache-Control': 'private, no-cache', 'Content-Type': TYPES[path.extname(part)] ?? 'application/octet-stream', 'Content-Length': fs.statSync(part).size });
        return await pipeline(fs.createReadStream(part), res).catch(() => {}); // The page may not wait for all of it.
      }
      const file = path.join(publicDir, url.pathname === '/' ? 'index.html' : path.normalize(url.pathname));
      if (req.method !== 'GET' || !file.startsWith(publicDir + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return send(res, 404, 'text/plain', 'Not found');
      // The names of these change with what is in them. Kept ones start faster, because the browser keeps them compiled as well.
      const kept = url.pathname.startsWith('/assets/') && { 'Cache-Control': 'private, max-age=31536000, immutable' };
      return send(res, 200, TYPES[path.extname(file)] ?? 'application/octet-stream', fs.readFileSync(file), kept);
    } catch {
      if (!res.headersSent) send(res, 400, 'text/plain', 'Bad request');
    }
  });
  return { server, shutdown, captures, notices };
}
