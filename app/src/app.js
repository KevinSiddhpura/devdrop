// Answers the interface. Only the window that was started together with this process gets an answer.
import { createHash, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { Connections } from './connections/connections.js';
import { PUBLIC } from './paths.js';
import { Problem } from './shared/problem.js';
import { allNews } from './update/news.js';
import { SMALL, Updater } from './update/update.js';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.txt': 'text/plain', '.woff': 'font/woff', '.woff2': 'font/woff2' };
export const COOKIE = 'devdrop-session';
const digest = (text) => createHash('sha256').update(String(text)).digest();
const HEADERS = {
  'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cross-Origin-Resource-Policy': 'same-origin',
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
};

/**
 * `session` is made new at every start and known only to the window's process, which gives it to the page as a cookie that
 * scripts can't read. Without it, any program on this computer could use the connections.
 */
export function createApp({ dataDir, session, desktop, connections, updates, log = () => {}, onQuit = () => {}, publicDir = PUBLIC }) {
  if (!session || session.length < 32) throw new Error('A session secret is needed');
  fs.mkdirSync(dataDir, { recursive: true });
  const links = connections ?? new Connections({ dataDir, log });
  const expected = digest(session);
  const known = (text) => timingSafeEqual(digest(text), expected);
  let asked = 0; // Requests being answered that an update has to wait for.
  let leaving = false;
  const updater = updates && new Updater({ dataDir, log, ...updates, restart: updates.restart && (async () => { leaving = true; await shutdown(); await updates.restart(); }), working: () => (asked ? SMALL : null) });
  if (updater) updater.watch(updates.first);

  const needUpdater = (run) => (body) => { if (!updater) throw new Problem('This copy can\'t update itself'); return run(body); };
  const routes = {
    'GET /api/connections': () => links.list(),
    'POST /api/connections/add': async (body) => ({ id: await links.add(body) }),
    'POST /api/connections/edit': async (body) => { await links.edit(body); return {}; },
    'POST /api/connections/group': (body) => { links.renameGroup(body); return {}; },
    'POST /api/connections/remove': ({ id }) => { links.remove(id); return {}; },
    'POST /api/connections/check': async ({ id }) => { await (id ? links.check(id) : links.checkAll()); return links.list(); },
    'GET /api/update': () => updater?.view() ?? null,
    'POST /api/update/check': needUpdater(async () => { await updater.check(); return updater.view(); }),
    'POST /api/update/start': needUpdater(() => { updater.start(); return updater.view(); }),
    'POST /api/update/cancel': needUpdater(() => { updater.cancel(); return updater.view(); }),
    'POST /api/update/later': needUpdater(() => { updater.later(); return updater.view(); }),
    'POST /api/update/turn': needUpdater(({ on }) => { updater.turn(on); return updater.view(); }),
    'POST /api/update/seen': needUpdater(() => { updater.seen(); return updater.view(); }),
    'GET /api/news': () => allNews(),
    'GET /api/desktop': () => ({ tray: desktop?.tray ?? true, busy: null }),
    'POST /api/desktop': ({ tray }) => { desktop?.turn(tray === true); return { tray: desktop?.tray ?? true, busy: null }; },
    'POST /api/quit': () => { setTimeout(async () => { await shutdown(); onQuit(); }, 100); return {}; },
  };

  async function shutdown() { updater?.stop(); links.stop(); }

  function send(res, status, type, body) {
    res.writeHead(status, { 'Content-Type': `${type}; charset=utf-8`, ...HEADERS });
    res.end(body);
  }
  const readBody = async (req) => {
    let text = '';
    req.setEncoding('utf8'); // A letter can be split between two chunks.
    for await (const chunk of req) { text += chunk; if (text.length > 1e6) throw new Problem('That request is too large'); }
    try { const body = text ? JSON.parse(text) : {}; if (body && typeof body === 'object' && !Array.isArray(body)) return body; } catch { /* handled below */ }
    throw new Problem('That request couldn\'t be read');
  };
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
        if (!Object.hasOwn(routes, name)) return send(res, 404, 'application/json', '{}');
        // A page elsewhere can't add this header without being asked first, and that is never allowed.
        if (req.headers['x-devdrop'] !== '1') return send(res, 403, 'text/plain', 'Forbidden');
        const counts = req.method === 'POST' && !url.pathname.startsWith('/api/update/');
        if (counts) asked++;
        try {
          if (counts && leaving) throw new Problem('DevDrop is being updated', '', 'Wait a moment, then try again.');
          const body = req.method === 'POST' ? await readBody(req) : {};
          return send(res, 200, 'application/json', JSON.stringify(await routes[name](body)));
        } catch (err) {
          const { title, detail, fix } = err instanceof Problem ? err : { title: 'Something went wrong', detail: err.message, fix: '' };
          log(`${title}${detail ? `. ${detail}` : ''}`, { bad: true });
          return send(res, 400, 'application/json', JSON.stringify({ title, detail, fix }));
        } finally { if (counts) asked--; }
      }
      const file = path.join(publicDir, url.pathname === '/' ? 'index.html' : path.normalize(url.pathname));
      if (req.method !== 'GET' || !file.startsWith(publicDir + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return send(res, 404, 'text/plain', 'Not found');
      return send(res, 200, TYPES[path.extname(file)] ?? 'application/octet-stream', fs.readFileSync(file));
    } catch {
      if (!res.headersSent) send(res, 400, 'text/plain', 'Bad request');
    }
  });
  return { server, shutdown };
}
