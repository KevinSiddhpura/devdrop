// The Windows app: a window around the page, an icon next to the clock, and the server behind both.
// This part and DevDrop.exe aren't replaced by updates. When it changes in a way the server relies on,
// raise SHELL here and "desktop" in the main package.json together. When the server can also do without it,
// raise only SHELL, so nobody has to download everything again.
import { app, BrowserWindow, dialog, Menu, nativeImage, screen, session, shell, Tray } from 'electron';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { supervise } from '../src/update/supervise.js';
import { makeCaptures } from './capture.js';

const SHELL = 5;
/** The folder somebody unzipped, or this project while it's being worked on. */
const HOME = app.isPackaged ? path.dirname(process.execPath) : process.env.DEVDROP_HOME ?? path.join(import.meta.dirname, '..');
const ROOT = app.isPackaged ? path.join(HOME, 'app') : path.join(import.meta.dirname, '..');
const DATA = path.join(HOME, 'data');
const LOG = path.join(DATA, 'devdrop.log');
const ICON = nativeImage.createFromPath(path.join(import.meta.dirname, process.platform === 'win32' ? 'icon.ico' : 'icon.png'));
/** Made new at every start. The page gets it as a cookie and the local service as a message, so no other program can use your connections. */
const SESSION = process.env.DEVDROP_TEST_SESSION ?? randomBytes(32).toString('base64url');

let win = null;
let tray = null;
let child = null;
let url = null;
let loaded = false; // Whether the window shows the page, and not nothing or an error.
let up = false; // Whether the server answers.
let updating = false;
let leaving = false;
let asking = false;
let again = false; // Somebody opened DevDrop while it was closing.
let wake = []; // Waiting for an update to be over, one way or the other.
let lines = null;
let captures = null;
let sharing = {}; // Whether captures are uploaded by themselves, and whether there is a place for them.

// ---------- small things to remember ----------
const NOTES = path.join(DATA, 'window.json');
let notes = {};
function note(patch) { notes = { ...notes, ...patch }; try { fs.writeFileSync(NOTES, JSON.stringify(notes)); } catch { /* Only the size of the window is lost. */ } }

/** Data stays next to DevDrop.exe, so that has to be a place where this person may save files. */
function prepare() {
  try {
    fs.mkdirSync(DATA, { recursive: true });
    const probe = path.join(DATA, `.probe-${process.pid}`);
    fs.writeFileSync(probe, ''); fs.rmSync(probe);
  } catch {
    dialog.showErrorBox('DevDrop can\'t save anything here', `It keeps your connections in its own folder, and Windows doesn't allow saving in:\n\n${HOME}\n\nMove the whole DevDrop folder somewhere else, such as Documents, and open it again.`);
    return false;
  }
  app.setPath('userData', path.join(DATA, 'window'));
  return true;
}

const free = (port) => new Promise((done) => { const s = net.createServer().once('error', () => done(false)).listen({ port, host: '127.0.0.1', exclusive: true }, () => s.close(() => done(true))); });
/** Colours and text size belong to the address of the page, so the same port is used every time if possible. */
async function choosePort() {
  const first = Number(process.env.PORT) || notes.port || 4841;
  for (let port = first; port < first + 50; port++) if (await free(port)) { if (!notes.port && !process.env.PORT) note({ port }); return port; }
  throw new Error(`Ports ${first} to ${first + 49} are all in use.`);
}

const write = (text) => { try { fs.writeSync(lines, `\n  ${text}\n\n`); } catch { /* The app matters more than its log. */ } };

// ---------- the server ----------
function start(port) {
  const { DEVDROP_TEST_SESSION, NODE_OPTIONS, ...rest } = process.env;
  child = spawn(process.execPath, [path.join(ROOT, 'src', 'server.js')], {
    cwd: ROOT, windowsHide: true, stdio: ['ignore', lines, lines, 'ipc'],
    env: { ...rest, PORT: String(port), ELECTRON_RUN_AS_NODE: '1', DEVDROP_HOME: HOME, DEVDROP_DESKTOP: String(SHELL) },
  });
  child.once('exit', () => { up = false; });
  child.on('message', (m) => {
    if (typeof m?.show === 'string') shell.showItemInFolder(m.show);
    if (typeof m?.choose === 'string') pick(m.choose, child);
    if (m?.say) notify(m.say);
    if (typeof m?.starting === 'boolean') startWithWindows(m.starting);
    if (m?.capturing) { sharing = m.capturing; menu(); const refused = captures.apply(m.capturing); if (child.connected) child.send({ refused }, () => {}); }
    if (typeof m?.capture === 'string' && captures.can(m.capture)) captures.take(m.capture, { away: true }); // From a button in the window.
  });
  child.send({ session: SESSION }, () => {}); // Not in its environment, where other programs could look. If it closed already, that's noticed anyway.
  return child;
}
/** Whether Windows opens DevDrop after signing in. It's said again at every start, because the folder may have been moved. */
function startWithWindows(on) {
  if (process.platform !== 'win32' || !app.isPackaged) return;
  const how = { path: process.execPath, args: ['--hidden'] };
  // Another copy of DevDrop may have put itself there, and that one isn't touched.
  if (on || app.getLoginItemSettings(how).openAtLogin) app.setLoginItemSettings({ ...how, openAtLogin: on });
}
/** Lets somebody choose a folder for downloads. */
async function pick(defaultPath, from) {
  const { filePaths } = await dialog.showOpenDialog(win, { title: 'Where should downloads go?', defaultPath, properties: ['openDirectory', 'createDirectory'] }).catch(() => ({ filePaths: [] }));
  if (from.connected) from.send({ chosen: filePaths[0] ?? null }, () => {});
}
/** The setting for closing the window, and what's running now. */
async function status() {
  if (up) try {
    const res = await fetch(`${url}/api/desktop`, { headers: { 'x-devdrop': '1', Authorization: `Bearer ${SESSION}` }, signal: AbortSignal.timeout(3000) });
    if (res.ok) return await res.json();
  } catch { /* It may be too busy to answer, so that counts as running. */ }
  let tray = true;
  try { tray = JSON.parse(fs.readFileSync(path.join(DATA, 'desktop.json'), 'utf8')).tray !== false; } catch { /* Nobody changed it. */ }
  return { tray, busy: up ? 'unknown' : null };
}
const settled = () => { updating = false; for (const go of wake) go(); wake = []; };

async function serve(port) {
  for (;;) {
    const { code } = await supervise({
      root: ROOT, say: write, start: () => start(port),
      onUpdate: () => { updating = true; },
      onReady: () => {
        up = true;
        settled();
        if (leaving) { if (child.connected) child.disconnect(); } // Somebody quit while this version was starting.
        else if (win.isVisible() && !loaded) load();
      },
    });
    settled();
    if (leaving || code === 0) return;
    // It stopped by itself, so nobody should be left with a window that does nothing.
    let choice;
    while ((choice = await tell({ type: 'error', message: 'DevDrop stopped working', detail: 'Your connections are kept. The log says what happened.', buttons: ['Start again', 'Show log', 'Close DevDrop'], defaultId: 0, cancelId: 2 })) === 1) await shell.openPath(LOG);
    if (choice === 2) return;
    loaded = false;
  }
}

// ---------- the window ----------
async function tell(options) {
  const all = { title: 'DevDrop', noLink: true, ...options };
  return (await (win?.isVisible() ? dialog.showMessageBox(win, all) : dialog.showMessageBox(all))).response;
}
function load() { loaded = true; win.loadURL(url).catch(() => { loaded = false; }); }
function open() {
  if (leaving) return;
  if (!win) return;
  if (up && !loaded) load();
  if (win.isMinimized()) win.restore();
  if (notes.maximized && !win.isVisible()) win.maximize();
  win.show();
  win.focus();
}
/** The page's top bar is the top of the window, so Windows draws its three buttons there in the same colours. */
const BAR = 48;
const bar = (color) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)); return { color, symbolColor: r * 0.3 + g * 0.6 + b * 0.1 > 128 ? '#12151b' : '#f1f2f4', height: BAR }; };
const ours = (address) => { try { return new URL(address).origin === url; } catch { return false; } };
/** Links to other places open in the normal browser. Without HTTPS, only a server on this computer does. */
const outside = (address) => { try { const { protocol, hostname } = new URL(address); if (protocol === 'https:' || (protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(hostname))) shell.openExternal(address); } catch { /* Not a link. */ } };

function makeWindow() {
  const { bounds } = notes;
  const area = bounds && screen.getDisplayMatching(bounds).workArea;
  const seen = area && bounds.x < area.x + area.width - 100 && bounds.x + bounds.width > area.x + 100 && bounds.y >= area.y - 10 && bounds.y < area.y + area.height - 50;
  const color = /^#[0-9a-f]{6}$/i.test(notes.color) ? notes.color : '#12151b';
  win = new BrowserWindow({
    width: 1280, height: 820, ...(seen ? bounds : {}), minWidth: 720, minHeight: 520, show: false, title: 'DevDrop', icon: ICON, backgroundColor: color, titleBarStyle: 'hidden', titleBarOverlay: bar(color),
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false, spellcheck: false },
  });
  win.setMenuBarVisibility(false);
  const page = win.webContents;
  const allowed = (permission) => ['clipboard-sanitized-write', 'fullscreen'].includes(permission); // Copying, and films in full screen.
  page.session.setPermissionRequestHandler((_, permission, answer, about) => answer(allowed(permission) && ours(about.requestingUrl)));
  page.session.setPermissionCheckHandler((_, permission, origin) => allowed(permission) && ours(origin));
  page.setWindowOpenHandler((about) => { if (!ours(about.url)) outside(about.url); return { action: 'deny' }; });
  page.on('will-attach-webview', (e) => e.preventDefault());
  for (const event of ['will-navigate', 'will-redirect']) page.on(event, (e) => { if (!ours(e.url)) { e.preventDefault(); outside(e.url); } });
  page.on('did-change-theme-color', (_, next) => { if (!/^#[0-9a-f]{6}/i.test(next ?? '')) return; const now = next.slice(0, 7); win.setTitleBarOverlay(bar(now)); win.setBackgroundColor(now); if (now !== notes.color) note({ color: now }); });
  page.on('render-process-gone', (_, { reason }) => { if (!leaving && reason !== 'clean-exit') { loaded = false; if (up && win.isVisible()) load(); } });
  // The page has its own menu for everything else. This one is here because the page may not read the clipboard, so it couldn't paste.
  page.on('context-menu', (_, { isEditable, selectionText, editFlags: can }) => {
    const items = isEditable ? [['Undo', 'undo', can.canUndo], null, ['Cut', 'cut', can.canCut], ['Copy', 'copy', can.canCopy], ['Paste', 'paste', can.canPaste], null, ['Select all', 'selectAll', can.canSelectAll]] : selectionText.trim() ? [['Copy', 'copy', can.canCopy]] : [];
    if (items.length) Menu.buildFromTemplate(items.map((x) => (x ? { label: x[0], role: x[1], enabled: x[2] } : { type: 'separator' }))).popup({ window: win });
  });
  win.on('close', (e) => { remember(); if (!leaving) { e.preventDefault(); close(); } });
  // Windows is really shutting down. It doesn't wait for long, and must not be held up.
  win.on('session-end', () => { leaving = true; if (child?.connected) child.disconnect(); });
}
function remember() { if (win.isVisible() && !win.isMinimized()) note({ bounds: win.getNormalBounds(), maximized: win.isMaximized() }); }

// ---------- pictures of the screen ----------
/** Sends a picture or a text to the server, which keeps or uploads it. */
async function hand(name, bytes) {
  if (!up) throw new Error('DevDrop is still starting. Try again in a moment.');
  const res = await fetch(`${url}/api/captures/${name}`, { method: 'PUT', body: bytes, headers: { 'x-devdrop': '1', Authorization: `Bearer ${SESSION}` } });
  const answer = await res.json();
  if (!res.ok) throw new Error([answer.title, answer.fix].filter(Boolean).join('. '));
  return answer;
}
/** Turns uploading by itself on or off. The first time, somebody has to choose where captures go. */
async function share() {
  if (!sharing.ready) { menu(); open(); loaded = true; win.loadURL(`${url}/#/captures`).catch(() => {}); return; }
  try {
    const res = await fetch(`${url}/api/captures/change`, { method: 'POST', body: JSON.stringify({ after: sharing.after === 'send' ? 'edit' : 'send' }), headers: { 'x-devdrop': '1', Authorization: `Bearer ${SESSION}` } });
    if (!res.ok) throw new Error('DevDrop couldn\'t save that.');
  } catch (err) { say('Nothing was changed', err.message); }
  menu();
}
let told = null; // The page that belongs to the last message next to the clock.
const say = (title, content, to = null) => { told = to; if (process.platform === 'win32') tray?.displayBalloon({ title, content: content || ' ', icon: ICON, iconType: 'custom' }); };
/** Something that happened while nobody may be looking. With `quiet`, it isn't said when the window is in front. */
function notify({ title, text, to, quiet }) { if (!(quiet && win.isVisible() && win.isFocused())) say(String(title), String(text ?? ''), to === 'shared' ? '#/shared' : null); }
/** Opens the window, and the page that the message was about. The page itself asks before anything unsaved is lost. */
function openTold() {
  const to = told;
  if (to && up && !loaded) { loaded = true; win.loadURL(`${url}/${to}`).catch(() => { loaded = false; }); }
  open();
  if (to && up) win.webContents.executeJavaScript(`window.location.hash = ${JSON.stringify(to)}`).catch(() => {});
}
/** Puts the window away while `run` works, so it isn't in the picture. */
async function hidden(run) {
  const seen = win.isVisible() && !win.isMinimized();
  if (seen) win.hide();
  try { return await run(); } finally { if (seen && !leaving) win.show(); }
}
function edit(key) {
  open();
  loaded = true;
  win.loadURL(`${url}/#/capture/${key}`).catch(() => {}); // The page is there already, so only its address changes.
}

// ---------- closing ----------
function hide() {
  remember();
  win.hide();
  if (notes.told) return;
  note({ told: true });
  say('DevDrop is still running', 'Click this icon to open it again. You can change this under Settings.');
}
const about = (work) => (work.includes('unsaved') ? { type: 'warning', message: 'A document isn\'t saved yet', detail: 'If you quit now, your changes to it are lost.' } : work === 'unknown' ? { type: 'question', message: 'DevDrop isn\'t answering right now', detail: 'It may still be working. If you stop it now, that work may have to be started again.' } : { type: 'question', message: `${work[0].toUpperCase()}${work.slice(1)} is still running`, detail: 'If you stop it now, it has to be started again.' });

/** The window's own close button. */
async function close() {
  if (asking || leaving) return;
  asking = true;
  try {
    const now = await status();
    if (updating || now.tray) return hide();
    if (now.busy) {
      const choice = await tell({ ...about(now.busy), buttons: ['Keep running', 'Quit anyway', 'Cancel'], defaultId: 0, cancelId: 2 });
      if (choice === 0) return hide();
      if (choice === 2) return;
    }
    quit();
  } finally { asking = false; }
}
/** Quit in the menu next to the clock. */
async function askQuit() {
  if (asking || leaving) return;
  asking = true;
  try {
    const now = await status();
    if (now.busy && await tell({ ...about(now.busy), buttons: ['Quit anyway', 'Cancel'], defaultId: 1, cancelId: 1 }) === 1) return;
    quit();
  } finally { asking = false; }
}
async function quit() {
  if (leaving) return;
  leaving = true;
  win?.hide();
  // Stopping halfway through an update would look like the new version doesn't work.
  if (updating) await new Promise((go) => { wake.push(go); });
  if (child?.connected) child.disconnect(); // The server saves its progress and closes.
  setTimeout(() => child?.kill(), 60_000).unref();
}

// ---------- start ----------
function menus() {
  // Never shown. It's what makes the usual keys for zooming and full screen work.
  Menu.setApplicationMenu(Menu.buildFromTemplate([{ label: 'View', submenu: [{ role: 'reload' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomIn', accelerator: 'CommandOrControl+=' }, { role: 'zoomOut' }, { role: 'togglefullscreen' }] }]));
  tray = new Tray(ICON);
  tray.setToolTip('DevDrop');
  menu();
  tray.on('click', open);
  tray.on('balloon-click', openTold);
}
/** The menu of the icon next to the clock. It's made again when something in it changes. */
function menu() {
  tray?.setContextMenu(Menu.buildFromTemplate([{ label: 'Open DevDrop', click: open }, { type: 'separator' }, { label: 'Capture an area', click: () => captures.take('area') }, { label: 'Capture a window', click: () => captures.take('window') }, { label: 'Capture the screen', click: () => captures.take('screen') }, { label: 'Record the screen, or stop recording', click: () => captures.take('record') }, { label: 'Copy text or a QR code from the screen', click: () => captures.take('text') }, { label: 'Pin a part of the screen', click: () => captures.take('pin') }, { label: 'Pick a colour', click: () => captures.take('color') }, { label: 'Upload what\'s copied', click: () => captures.take('paste') }, { label: 'Share captures automatically', type: 'checkbox', checked: sharing.after === 'send', click: share }, { type: 'separator' }, { label: 'Show log', click: () => shell.openPath(LOG) }, { type: 'separator' }, { label: 'Quit', click: askQuit }]));
}

async function main() {
  if (!prepare()) return app.exit(1);
  // Only one per folder. Opening it again shows the window that's already there.
  if (!app.requestSingleInstanceLock()) return app.exit(0);
  app.on('second-instance', (_, argv) => { if (leaving) again = true; else if (!argv.includes('--hidden')) open(); });
  app.on('before-quit', (e) => { if (!leaving) { e.preventDefault(); quit(); } });
  app.on('window-all-closed', () => {});
  app.setAppUserModelId('DevDrop');
  await app.whenReady();
  try { notes = JSON.parse(fs.readFileSync(NOTES, 'utf8')) ?? {}; } catch { /* The first time. */ }
  try {
    lines = fs.openSync(LOG, fs.existsSync(LOG) && fs.statSync(LOG).size > 1e6 ? 'w' : 'a', 0o600);
    const port = await choosePort();
    url = `http://127.0.0.1:${port}`;
    await session.defaultSession.cookies.set({ url, name: 'devdrop-session', value: SESSION, httpOnly: true, sameSite: 'strict' });
    captures = makeCaptures({ ask: hand, edit, say, hidden, log: write, part: path.join(DATA, 'captures', 'recording.part') });
    menus();
    makeWindow();
    // Together with Windows, it only takes its place next to the clock.
    if (!process.argv.includes('--hidden')) open();
    await serve(port);
  } catch (err) {
    dialog.showErrorBox('DevDrop couldn\'t start', err.message);
    return app.exit(1);
  }
  leaving = true;
  captures.stop();
  tray?.destroy();
  if (again) app.relaunch({ args: process.argv.slice(1).filter((a) => a !== '--hidden') });
  return app.exit(0);
}
main();
