// Takes pictures of the screen: the shortcuts, choosing an area or a window, and what happens with the picture then.
import { BrowserWindow, clipboard, desktopCapturer, globalShortcut, ipcMain, nativeImage, screen, session } from 'electron';
import path from 'node:path';

const PAGE = path.join(import.meta.dirname, 'overlay.html');
const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });

/**
 * `ask(name, bytes)` sends something to the service and gives its answer. `edit(key)` shows a picture in the main window, `say` shows a
 * message next to the clock, `hidden(run)` puts the main window away while `run` works, and `log` writes a line for the log.
 */
export function makeCaptures({ ask, edit, say, hidden, log }) {
  let after = 'edit';
  let busy = false;
  let shown = []; // The windows that lie over the screens now.
  let answer = null; // What waits for a choice in them.

  // ---------- choosing ----------
  // Only our own windows may talk here, and only while something is being chosen.
  const from = (e) => shown.find((w) => !w.isDestroyed() && w.webContents === e.sender);
  ipcMain.handle('about', (e) => from(e)?.about ?? null);
  ipcMain.on('ready', (e) => { const w = from(e); if (w) { w.show(); if (w.first) w.focus(); } });
  ipcMain.on('choose', (e, choice) => { const w = from(e); if (w) answer?.(choice && { ...choice, display: w.display }); });

  function own() {
    const mine = session.fromPartition('capture'); // Kept in memory. What's allowed here isn't allowed for the main window.
    mine.setPermissionRequestHandler((page, permission, done) => done(permission === 'display-capture' && page.getURL().startsWith('file:')));
    mine.setPermissionCheckHandler((page, permission) => permission === 'media' && Boolean(page?.getURL().startsWith('file:')));
    return mine;
  }
  function cover(display, about, first) {
    const { x, y, width, height } = display.bounds;
    const w = new BrowserWindow({
      x, y, width, height, show: false, frame: false, resizable: false, movable: false, minimizable: false, maximizable: false, skipTaskbar: true, hasShadow: false, enableLargerThanScreen: true, backgroundColor: '#12151b', title: 'DevDrop',
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, session: own(), preload: path.join(import.meta.dirname, 'overlay-preload.cjs') },
    });
    Object.assign(w, { about, first, display });
    w.setAlwaysOnTop(true, 'screen-saver');
    w.setBounds({ x, y, width, height }); // On a screen with another scale, the first size can be off.
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    w.webContents.on('will-navigate', (e) => e.preventDefault());
    w.on('closed', () => answer?.(null));
    w.loadFile(PAGE);
    return w;
  }
  /** Shows a page over the screens until something is chosen there. Null when it was cancelled. */
  async function choose(all) {
    const chosen = new Promise((done) => { answer = done; });
    shown = all.map(({ display, about, first }) => cover(display, about, first));
    try { return await chosen; } finally { answer = null; for (const w of shown) if (!w.isDestroyed()) w.destroy(); shown = []; }
  }

  // ---------- looking ----------
  const under = () => screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  /** A whole screen, in its real size. */
  async function look(display) {
    const size = { width: Math.round(display.size.width * display.scaleFactor), height: Math.round(display.size.height * display.scaleFactor) };
    const all = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size });
    const one = all.find((s) => s.display_id === String(display.id)) ?? (all.length === 1 ? all[0] : null);
    if (!one || one.thumbnail.isEmpty()) throw new Error('The screen can\'t be read.');
    return one.thumbnail;
  }
  const WAYS = {
    screen: async () => (await look(under())).toPNG(),
    async area() {
      const now = under();
      const all = [];
      for (const display of screen.getAllDisplays()) all.push({ display, image: await look(display), first: display.id === now.id });
      const chosen = await choose(all.map(({ display, image, first }) => ({ display, first, about: { way: 'area', picture: `data:image/jpeg;base64,${image.toJPEG(92).toString('base64')}` } })));
      if (!chosen) return null;
      const { image, display } = all.find((a) => a.display.id === chosen.display.id);
      const size = image.getSize();
      const [sx, sy] = [size.width / display.bounds.width, size.height / display.bounds.height];
      const x = Math.max(0, Math.round(chosen.x * sx));
      const y = Math.max(0, Math.round(chosen.y * sy));
      return image.crop({ x, y, width: Math.max(1, Math.min(size.width - x, Math.round(chosen.width * sx))), height: Math.max(1, Math.min(size.height - y, Math.round(chosen.height * sy))) }).toPNG();
    },
    async window() {
      const all = (await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 480, height: 300 } })).filter((s) => !s.thumbnail.isEmpty() && s.name);
      if (!all.length) throw new Error('No window is open, or all of them are minimized.');
      const chosen = await choose([{ display: under(), first: true, about: { way: 'window', windows: all.map((s) => ({ id: s.id, name: s.name, picture: s.thumbnail.toDataURL() })) } }]);
      if (!chosen) return null;
      if (chosen.failed) log(`A window couldn't be captured. ${chosen.failed}`);
      const image = nativeImage.createFromBuffer(Buffer.from(chosen.bytes ?? []));
      if (image.isEmpty()) throw new Error('That window can\'t be read.');
      return image.toPNG();
    },
  };

  // ---------- after that ----------
  const copy = (url) => clipboard.writeText(url);
  const sent = async (one) => { if (one.url) await copy(one.url); say(one.url ? 'The link is copied' : 'It\'s uploaded', one.open || !one.url ? one.name : `${one.name}\nOnly people who can open it in your drive can use the link.`); };
  async function deliver(bytes) {
    if (after === 'send') {
      try { return await sent(await ask('send?kind=picture', bytes)); } catch (err) { say('The capture wasn\'t sent', `${err.message}\nIt's kept in DevDrop.`); }
    }
    const { key } = await ask('keep', bytes);
    if (after !== 'send') edit(key);
    return undefined;
  }
  async function paste() {
    const items = await clipboard.read();
    const has = (type) => items.find((i) => i.types.includes(type));
    const bytes = async (type) => Buffer.from(await (await has(type).getType(type)).arrayBuffer());
    if (has('image/png')) return sent(await ask('send?kind=picture', await bytes('image/png')));
    const text = has('text/plain') ? await bytes('text/plain') : null;
    if (text?.length) return sent(await ask('send?kind=text', text));
    return say('There is nothing to send', 'Copy a picture or a text first. Copied files can be pasted into a folder in DevDrop.');
  }

  async function take(way, { away = false } = {}) {
    if (busy) return;
    busy = true;
    try {
      if (way === 'paste') await paste();
      else {
        const run = async () => { if (away) await wait(300); return WAYS[way](); }; // Windows fades our window out.
        const bytes = await (away ? hidden(run) : run());
        if (bytes) await deliver(bytes);
      }
    } catch (err) { say(way === 'paste' ? 'It wasn\'t sent' : 'The screen wasn\'t captured', err.message); } finally { busy = false; }
  }
  /** Sets the shortcuts, and returns the ways whose shortcut another program has. */
  function apply({ keys = {}, after: next }) {
    after = next;
    globalShortcut.unregisterAll();
    return Object.entries(keys).filter(([way, key]) => { if (!key) return false; try { return !globalShortcut.register(key, () => take(way)); } catch { return true; } }).map(([way]) => way);
  }
  return { take, apply, stop: () => { globalShortcut.unregisterAll(); answer?.(null); } };
}
