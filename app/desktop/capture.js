// Takes pictures and films of the screen: the shortcuts, choosing an area or a window, and what happens with the picture then.
import { BrowserWindow, clipboard, desktopCapturer, globalShortcut, ipcMain, nativeImage, screen, session } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

const PAGE = path.join(import.meta.dirname, 'overlay.html');
const RECORDER = path.join(import.meta.dirname, 'recorder.html');
/** The size of the bar with the time and the buttons, and how thick the frame around what's recorded is. */
const [BAR, FRAME] = [{ width: 320, height: 56 }, 3];
const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });

/**
 * `ask(name, bytes)` sends something to the service and gives its answer. `edit(key)` shows a picture in the main window, `say` shows a
 * message next to the clock, `hidden(run)` puts the main window away while `run` works, and `log` writes a line for the log.
 * `part` is the file that a recording is written to while it goes on. The service takes it from there.
 */
export function makeCaptures({ ask, edit, say, hidden, log, part }) {
  let after = 'edit';
  let busy = false;
  let shown = []; // The windows that lie over the screens now.
  let answer = null; // What waits for a choice in them.
  let recording = null; // The bar while something is recorded.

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
  /** Lets somebody choose a part of a screen, over a still picture of it. `way` says what it's for. */
  async function drag(way) {
    const now = under();
    const all = [];
    for (const display of screen.getAllDisplays()) all.push({ display, image: await look(display), first: display.id === now.id });
    const chosen = await choose(all.map(({ display, image, first }) => ({ display, first, about: { way, picture: `data:image/jpeg;base64,${image.toJPEG(92).toString('base64')}` } })));
    return chosen && { ...all.find((a) => a.display.id === chosen.display.id), part: chosen };
  }
  function cut(chosen) {
    if (!chosen) return null;
    const { image, display, part: box } = chosen;
    const size = image.getSize();
    const [sx, sy] = [size.width / display.bounds.width, size.height / display.bounds.height];
    const x = Math.max(0, Math.round(box.x * sx));
    const y = Math.max(0, Math.round(box.y * sy));
    return image.crop({ x, y, width: Math.max(1, Math.min(size.width - x, Math.round(box.width * sx))), height: Math.max(1, Math.min(size.height - y, Math.round(box.height * sy))) }).toPNG();
  }
  const WAYS = {
    screen: async () => (await look(under())).toPNG(),
    area: async () => cut(await drag('area')),
    text: async () => cut(await drag('text')),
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

  // ---------- recording ----------
  ipcMain.handle('recorder', (e) => (recording?.webContents === e.sender ? recording.about : null));
  ipcMain.on('recorded', (e, bytes) => {
    if (recording?.webContents !== e.sender) return;
    try { fs.appendFileSync(part, Buffer.from(bytes), { mode: 0o600 }); } catch (err) { recording.end(`It couldn't be saved. ${err.message}`); }
  });
  ipcMain.on('record-end', (e, problem) => { if (recording?.webContents === e.sender) recording.end(problem); });
  /** Next to what's recorded, so the bar isn't in the film. It's only on top of it when there is no other place. */
  function beside({ x, y, width, height }, area) {
    const left = Math.round(Math.min(Math.max(x + (width - BAR.width) / 2, area.x), area.x + area.width - BAR.width));
    const [below, above] = [y + height + 12, y - BAR.height - 12];
    return { ...BAR, x: left, y: Math.round(below + BAR.height <= area.y + area.height ? below : above >= area.y ? above : area.y + area.height - BAR.height - 12) };
  }
  /** Records a part of a screen until somebody stops it. False when it was thrown away. */
  async function film({ display, part: box }) {
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } });
    const source = sources.find((s) => s.display_id === String(display.id)) ?? (sources.length === 1 ? sources[0] : null);
    if (!source) throw new Error('The screen can\'t be read.');
    fs.mkdirSync(path.dirname(part), { recursive: true });
    fs.rmSync(part, { force: true });
    const { bounds } = display;
    const place = { x: bounds.x + box.x, y: bounds.y + box.y, width: box.width, height: box.height };
    const whole = box.width >= bounds.width && box.height >= bounds.height;
    const usual = { show: false, frame: false, resizable: false, minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true };
    const bar = new BrowserWindow({ ...usual, ...beside(place, display.workArea), backgroundColor: '#12151b', title: 'DevDrop is recording', webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, session: own(), preload: path.join(import.meta.dirname, 'overlay-preload.cjs') } });
    bar.about = { id: source.id, part: { x: box.x / bounds.width, y: box.y / bounds.height, width: box.width / bounds.width, height: box.height / bounds.height } };
    bar.setAlwaysOnTop(true, 'screen-saver');
    bar.setContentProtection(true); // Windows leaves it out of the film, where it has to lie on top.
    bar.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    bar.webContents.on('will-navigate', (e) => e.preventDefault());
    // A window that lets clicks through. Other systems can't always show what's behind it, and it would cover everything.
    const frame = whole || process.platform !== 'win32' ? null : new BrowserWindow({ ...usual, x: Math.round(place.x) - FRAME, y: Math.round(place.y) - FRAME, width: Math.round(place.width) + 2 * FRAME, height: Math.round(place.height) + 2 * FRAME, transparent: true, focusable: false, hasShadow: false, enableLargerThanScreen: true, webPreferences: { sandbox: true, session: own() } });
    if (frame) {
      frame.setIgnoreMouseEvents(true);
      frame.setAlwaysOnTop(true, 'screen-saver');
      frame.loadURL(`data:text/html,<body style="margin:0;height:100vh;box-sizing:border-box;border:${FRAME}px solid rgb(229,72,77)">`).then(() => frame.isDestroyed() || frame.showInactive(), () => {});
    }
    recording = bar;
    try {
      const problem = await new Promise((done) => { bar.end = done; bar.on('closed', () => done('gone')); bar.webContents.on('render-process-gone', () => done('It stopped by itself.')); bar.loadFile(RECORDER).then(() => bar.isDestroyed() || bar.showInactive(), () => done('It couldn\'t start.')); });
      if (problem === 'gone') return false;
      if (problem) { log(`Recording stopped. ${problem}`); if (!fs.statSync(part, { throwIfNoEntry: false })?.size) throw new Error(problem); say('The recording stopped', `${problem}\nWhat was recorded until then is kept.`); }
      return true;
    } catch (err) { fs.rmSync(part, { force: true }); throw err; } finally { recording = null; for (const w of [bar, frame]) if (w && !w.isDestroyed()) w.destroy(); }
  }
  async function record() {
    const chosen = await drag('record');
    if (!chosen) return;
    if (!await film(chosen)) { fs.rmSync(part, { force: true }); return; }
    const { key } = await ask('recorded', '');
    if (after === 'send') {
      try { await sent(await ask(`send?${new URLSearchParams({ kind: 'film', key })}`, '')); return; } catch (err) { say('The recording wasn\'t sent', `${err.message}\nIt's kept in DevDrop.`); return; }
    }
    edit(key);
  }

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
    if (way === 'record' && recording) { recording.webContents.send('stop'); return; } // The same shortcut ends it.
    if (busy) return;
    busy = true;
    try {
      if (way === 'paste') await paste();
      else {
        const run = async () => { if (away) await wait(300); return way === 'record' ? record() : WAYS[way](); }; // Windows fades our window out.
        const bytes = await (away ? hidden(run) : run());
        if (bytes && way === 'text') edit(`${(await ask('keep', bytes)).key}/text`);
        else if (bytes) await deliver(bytes);
      }
    } catch (err) { say(way === 'paste' ? 'It wasn\'t sent' : way === 'record' ? 'The screen wasn\'t recorded' : 'The screen wasn\'t captured', err.message); } finally { busy = false; }
  }
  /** Sets the shortcuts, and returns the ways whose shortcut another program has. */
  function apply({ keys = {}, after: next }) {
    after = next;
    globalShortcut.unregisterAll();
    return Object.entries(keys).filter(([way, key]) => { if (!key) return false; try { return !globalShortcut.register(key, () => take(way)); } catch { return true; } }).map(([way]) => way);
  }
  return { take, apply, stop: () => { globalShortcut.unregisterAll(); answer?.(null); } };
}
