// The real window around the page, taking pictures of a real screen. Run "npm run ui:build" and "npm run desktop:install" first,
// then "npm run test:desktop". On Linux, it needs a screen, such as the one of xvfb-run.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { _electron } from 'playwright-core';
import { FULL, freePort, realBackend, skipReal, waitFor } from '../helpers/harness.js';

const root = path.join(import.meta.dirname, '../..');
const electron = createRequire(path.join(root, 'desktop/package.json'))('electron');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'devdrop-test-')); // Removed below, once nothing uses it: Windows can't do it sooner.
let app;
let page;
let other;
before(async () => {
  app = await _electron.launch({
    executablePath: electron, cwd: root, args: [...(process.platform === 'linux' ? ['--no-sandbox'] : []), path.join(root, 'desktop/main.js')],
    env: { ...process.env, DEVDROP_HOME: home, PORT: String(await freePort()) },
  });
  page = await app.firstWindow();
  page.setDefaultTimeout(15_000);
  await page.waitForURL(/127\.0\.0\.1/);
  // A window of a known size and colour to look at.
  await app.evaluate(async ({ BrowserWindow }) => {
    const w = new BrowserWindow({ x: 40, y: 40, width: 420, height: 320, title: 'Something green', autoHideMenuBar: true });
    await w.loadURL('data:text/html,<title>Something green</title><body style="background:rgb(0,170,60)">');
  });
}, { timeout: 60_000 });
after(async () => {
  other?.kill();
  const closed = app?.waitForEvent('close', { timeout: 15_000 }).catch(() => app.process().kill());
  await page?.evaluate(() => fetch('/api/quit', { method: 'POST', body: '{}', headers: { 'x-devdrop': '1' } })).catch(() => {});
  await closed;
  fs.rmSync(home, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 });
});

/** The window over the screen, to choose something in. Another window that opened before can be told about only now, so any window won't do. */
const nextOverlay = () => app.waitForEvent('window', { predicate: (w) => w.waitForURL(/overlay\.html$/, { timeout: 5000 }).then(() => true, () => false) });
/** The four that are used most have a button, and the others are in the menu next to them. */
const begin = async (name) => {
  await page.evaluate(() => { window.location.hash = '#/captures'; });
  if (['Area', 'Window', 'Whole screen', 'Record'].includes(name)) return page.getByRole('button', { name, exact: true }).click();
  await page.getByRole('button', { name: 'More', exact: true }).click();
  return page.getByRole('menuitem', { name }).click();
};
/** The picture that's open for editing: its size, and the share of it that's green. */
async function taken() {
  await page.waitForURL(/#\/capture\/[0-9a-f]{32}$/, { timeout: 20_000 });
  await page.getByRole('img', { name: 'Your capture' }).waitFor();
  return page.evaluate(() => {
    const c = document.querySelector('canvas');
    const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
    let green = 0;
    for (let i = 0; i < data.length; i += 4) if (Math.abs(data[i]) < 40 && Math.abs(data[i + 1] - 170) < 40 && Math.abs(data[i + 2] - 60) < 40) green++;
    return { width: c.width, height: c.height, green: green / (c.width * c.height) };
  });
}
const display = () => app.evaluate(({ screen }) => { const d = screen.getPrimaryDisplay(); return { scale: d.scaleFactor, width: Math.round(d.size.width * d.scaleFactor), height: Math.round(d.size.height * d.scaleFactor) }; });

test('the whole screen is captured in its real size', { timeout: 60_000 }, async () => {
  await begin('Whole screen');
  const { width, height, green } = await taken();
  const real = await display();
  assert.deepEqual([width, height], [real.width, real.height]);
  assert.ok(green > 0.02, 'the green window is in it');
});

test('the whole screen can be chosen where an area is, and sharing by itself uploads it and copies its link', { timeout: 60_000, skip: skipReal }, async (t) => {
  if (process.platform === 'linux' && spawnSync('secret-tool').error) return t.skip('There is no keyring here to keep the sign-in');
  const s = await realBackend();
  const call = (name, body) => page.evaluate(([n, b]) => fetch(`/api/${n}`, { method: 'POST', body: JSON.stringify(b), headers: { 'x-devdrop': '1' } }).then((r) => r.json()), [name, body]);
  const { id } = await call('connections/add', { address: s.address, secret: FULL, name: 'Mine' });
  assert.ok(id, fs.readFileSync(path.join(home, 'data/devdrop.log'), 'utf8'));
  await call('captures/change', { id, folder: 'Screens' });
  await page.reload();
  await page.evaluate(() => { window.location.hash = '#/captures'; });
  await page.getByText('Mine, in Screens').waitFor();
  const toggle = page.getByRole('switch', { name: 'Share automatically' });
  await toggle.click();
  await page.getByText('Every capture is uploaded').waitFor();
  if (process.env.SCREENS) await page.screenshot({ path: path.join(process.env.SCREENS, 'desktop-share.png') });
  await app.evaluate(({ clipboard }) => clipboard.writeText('before'));
  const coming = nextOverlay();
  await begin('Area');
  const over = await coming;
  await over.locator('#area').waitFor();
  if (process.env.SCREENS) await over.screenshot({ path: path.join(process.env.SCREENS, 'desktop-area.png') });
  await over.getByRole('button', { name: 'Whole screen' }).click().catch(() => {}); // It closes at that moment.
  let link;
  await waitFor(async () => /^http/.test(link = await app.evaluate(({ clipboard }) => clipboard.readText())), 'the copied link');
  const res = await fetch(link);
  assert.deepEqual([res.status, res.headers.get('content-type')], [200, 'image/png']);
  await toggle.click();
  await page.getByText('Off, so you can edit a capture').waitFor();
  return undefined;
});

test('an area is chosen by dragging, and Esc cancels', { timeout: 60_000 }, async () => {
  const { scale } = await display();
  let coming = nextOverlay();
  await begin('Area');
  let over = await coming;
  await over.locator('#area').waitFor();
  const gone = over.waitForEvent('close');
  await over.keyboard.press('Escape').catch(() => {}); // It closes at that moment.
  await gone;
  await page.getByRole('button', { name: 'Area', exact: true }).waitFor();
  coming = nextOverlay();
  await begin('Area');
  over = await coming;
  await over.locator('#area').waitFor();
  await over.mouse.move(150, 150);
  await over.mouse.down();
  await over.mouse.move(350, 250, { steps: 4 });
  await over.mouse.up().catch(() => {}); // It closes at that moment.
  const { width, height, green } = await taken();
  assert.ok(Math.abs(width - 200 * scale) <= 2 && Math.abs(height - 100 * scale) <= 2, `${width} x ${height}`);
  assert.ok(green > 0.95, `${green} of it is green`);
});

/** Chooses the window with this name in the picker, and says why if no picture comes of it. */
async function pick(name) {
  const coming = nextOverlay();
  await begin('Window');
  const over = await coming;
  await over.getByRole('button', { name }).click();
  return taken().catch((err) => { throw new Error(`${err.message}\n${fs.readFileSync(path.join(home, 'data/devdrop.log'), 'utf8')}`); });
}
test('a window is chosen from the open ones', { timeout: 60_000 }, async (t) => {
  const listed = await app.evaluate(async ({ desktopCapturer }) => (await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 50, height: 50 } })).map((s) => s.name));
  if (process.platform === 'linux' && !listed.includes('Something green')) return t.skip('Nothing here manages windows');
  const { width, height, green } = await pick('Something green');
  assert.ok(width > 350 && height > 250 && width < 1400, `${width} x ${height}`);
  assert.ok(green > 0.6, `${green} of it is green`);
  return undefined;
});

test('a window of another program is captured too', { timeout: 60_000 }, async (t) => {
  if (process.platform === 'linux') return t.skip('Nothing here manages windows');
  const file = path.join(home, 'other.cjs');
  fs.writeFileSync(file, `const { app, BrowserWindow } = require('electron');
    app.setPath('userData', ${JSON.stringify(path.join(home, 'other'))});
    app.whenReady().then(() => new BrowserWindow({ x: 60, y: 60, width: 420, height: 320, autoHideMenuBar: true }).loadURL('data:text/html,<title>Another program</title><body style="background:rgb(0,170,60)">'));`);
  other = spawn(electron, [file], { stdio: 'ignore' });
  await waitFor(() => app.evaluate(async ({ desktopCapturer }) => (await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 50, height: 50 } })).some((s) => s.name === 'Another program' && !s.thumbnail.isEmpty())), 'the other window', 20_000);
  const { width, height, green } = await pick('Another program');
  assert.ok(width > 350 && height > 250 && width < 1400, `${width} x ${height}`);
  assert.ok(green > 0.6, `${green} of it is green`);
  return undefined;
});

test('a part of the screen is recorded, until it\'s stopped', { timeout: 90_000 }, async () => {
  const { scale } = await display();
  /** Chooses 300 x 200 of the green window, and gives the bar that records it. */
  const start = async () => {
    let coming = nextOverlay();
    await begin('Record');
    const over = await coming;
    await over.locator('#area').waitFor();
    const bar = app.waitForEvent('window', { predicate: (w) => w.url().endsWith('recorder.html') || w.waitForURL(/recorder\.html$/, { timeout: 5000 }).then(() => true, () => false) });
    await over.mouse.move(100, 120);
    await over.mouse.down();
    await over.mouse.move(400, 320, { steps: 4 });
    await over.mouse.up().catch(() => {}); // It closes at that moment.
    return bar;
  };
  const film = () => fs.readdirSync(path.join(home, 'data/captures')).filter((n) => !n.endsWith('.png'));
  let bar = await start();
  await bar.getByText('0:01').waitFor();
  const thrown = bar.waitForEvent('close');
  await bar.getByRole('button', { name: 'Throw away' }).click().catch(() => {});
  await thrown;
  await page.getByRole('button', { name: 'Record', exact: true }).waitFor();
  await waitFor(() => !film().length, 'the recording to be gone');

  bar = await start();
  await bar.getByText('0:02').waitFor();
  if (process.env.SCREENS) { fs.mkdirSync(process.env.SCREENS, { recursive: true }); await bar.screenshot({ path: path.join(process.env.SCREENS, 'desktop-recorder.png') }); }
  // As the shortcut does it.
  await page.evaluate(() => fetch('/api/captures/take', { method: 'POST', body: '{"way":"record"}', headers: { 'x-devdrop': '1' } }));
  await page.waitForURL(/#\/capture\/[0-9a-f]{32}$/, { timeout: 20_000 }).catch((err) => { throw new Error(`${err.message}\n${fs.readFileSync(path.join(home, 'data/devdrop.log'), 'utf8')}`); });
  const video = page.getByLabel('Your recording', { exact: true });
  await video.waitFor();
  await waitFor(() => video.evaluate((v) => v.readyState >= 2), 'the film');
  const seen = await video.evaluate(async (v) => {
    v.currentTime = 1;
    await new Promise((done) => { v.onseeked = done; });
    const c = new OffscreenCanvas(v.videoWidth, v.videoHeight);
    const ctx = c.getContext('2d');
    ctx.drawImage(v, 0, 0);
    const { data } = ctx.getImageData(0, 0, c.width, c.height);
    let green = 0;
    for (let i = 0; i < data.length; i += 4) if (Math.abs(data[i]) < 45 && Math.abs(data[i + 1] - 170) < 45 && Math.abs(data[i + 2] - 60) < 45) green++;
    return { width: c.width, height: c.height, long: v.duration, green: green / (c.width * c.height) };
  });
  assert.ok(Math.abs(seen.width - 300 * scale) <= 2 && Math.abs(seen.height - 200 * scale) <= 2, `${seen.width} x ${seen.height}`);
  assert.ok(seen.long > 1.5 && seen.long < 15, `${seen.long} seconds`);
  assert.ok(seen.green > 0.95, `${seen.green} of it is green`);
  await page.evaluate((key) => fetch('/api/captures/discard', { method: 'POST', body: JSON.stringify({ key }), headers: { 'x-devdrop': '1' } }), page.url().slice(-32));
});

test('text on the screen is copied', { timeout: 90_000 }, async () => {
  const opened = app.waitForEvent('window'); // It may only be told after the next one is waited for.
  await app.evaluate(async ({ BrowserWindow }) => {
    const w = new BrowserWindow({ x: 40, y: 40, width: 520, height: 320, title: 'Some text', autoHideMenuBar: true });
    await w.loadURL('data:text/html,<title>Some text</title><body style="font:16px sans-serif;background:white;color:black;padding:60px 40px">The invoice 7391 is due on Friday.');
  });
  await opened;
  const coming = nextOverlay();
  await begin('Copy text or a QR code');
  const over = await coming;
  await over.locator('#area').waitFor();
  await over.mouse.move(50, 90);
  await over.mouse.down();
  await over.mouse.move(540, 340, { steps: 4 });
  await over.mouse.up().catch(() => {}); // It closes at that moment.
  const text = page.getByRole('textbox', { name: 'Text' });
  await text.waitFor({ timeout: 40_000 });
  assert.match(await text.inputValue(), /The invoice 7391 is due on Friday\./);
  await waitFor(async () => /invoice 7391/.test(await app.evaluate(({ clipboard }) => clipboard.readText())), 'the copied text');
  await page.keyboard.press('Escape');
});

test('a part of the screen is pinned on top, moved, made larger and closed', { timeout: 60_000 }, async () => {
  let coming = nextOverlay();
  await begin('Pin to the screen');
  const over = await coming;
  await over.locator('#area').waitFor();
  coming = app.waitForEvent('window', { predicate: (w) => w.waitForURL(/pin\.html$/, { timeout: 5000 }).then(() => true, () => false) });
  await over.mouse.move(60, 100);
  await over.mouse.down();
  await over.mouse.move(360, 300, { steps: 4 });
  await over.mouse.up().catch(() => {}); // It closes at that moment.
  const pin = await coming;
  const about = () => app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows().find((one) => one.webContents.getURL().endsWith('pin.html')); return w && { ...w.getBounds(), top: w.isAlwaysOnTop(), seen: w.isVisible() }; });
  await waitFor(async () => (await about())?.seen, 'the pinned picture');
  assert.deepEqual(await about(), { x: 60, y: 100, width: 300, height: 200, top: true, seen: true });
  await pin.keyboard.press('ArrowRight');
  await waitFor(async () => (await about()).x === 70, 'it to move');
  await pin.mouse.move(100, 120);
  await pin.mouse.wheel(0, -100);
  await waitFor(async () => (await about()).width === 330, 'it to grow');
  assert.equal((await about()).height, 220);
  if (process.env.SCREENS) await pin.screenshot({ path: path.join(process.env.SCREENS, 'desktop-pin.png') });
  await app.evaluate(({ clipboard }) => clipboard.writeText(''));
  await pin.getByRole('button', { name: 'Copy' }).click();
  await waitFor(() => app.evaluate(({ clipboard }) => clipboard.has('image/png')), 'the copied picture');
  const gone = pin.waitForEvent('close');
  await pin.keyboard.press('Escape').catch(() => {}); // It closes at that moment.
  await gone;
  assert.equal(await about(), undefined);
});

test('the colour of a dot is copied', { timeout: 60_000 }, async () => {
  await app.evaluate(async ({ BrowserWindow }) => {
    const w = new BrowserWindow({ x: 40, y: 40, width: 420, height: 320, title: 'One colour', autoHideMenuBar: true });
    await w.loadURL('data:text/html,<title>One colour</title><body style="background:rgb(46,111,233)">');
  });
  const coming = nextOverlay();
  await begin('Pick a colour');
  const over = await coming;
  await over.locator('#area.color').waitFor();
  const isBlue = (text) => [46, 111, 233].every((n, i) => Math.abs(parseInt(text.slice(1 + 2 * i, 3 + 2 * i), 16) - n) < 6); // A screen can have colours of its own.
  // Windows also tells a new window where the real pointer is, and that can come after ours.
  let shown = '';
  let x = 200;
  await waitFor(async () => { await over.mouse.move(x = 401 - x, 220); return isBlue(shown = await over.locator('#code').textContent()); }, 'the blue under the pointer').catch((err) => { throw new Error(`${err.message}, it showed ${shown}`); });
  if (process.env.SCREENS) await over.screenshot({ path: path.join(process.env.SCREENS, 'desktop-color.png') });
  await over.mouse.down();
  await over.mouse.up().catch(() => {}); // It closes at that moment.
  let copied;
  await waitFor(async () => (copied = await app.evaluate(({ clipboard }) => clipboard.readText())) === shown, 'the copied colour').catch((err) => { throw new Error(`${err.message}: ${shown} was shown, and "${copied}" copied`); });
});

test('a file is dragged out of the window, as onto the desktop', { timeout: 90_000, skip: skipReal || (process.platform !== 'win32' && 'It needs Windows') }, async () => {
  const s = await realBackend();
  fs.writeFileSync(path.join(s.files, 'For you, 1.txt'), 'Dragged out');
  const { id } = await page.evaluate((body) => fetch('/api/connections/add', { method: 'POST', body: JSON.stringify(body), headers: { 'x-devdrop': '1' } }).then((r) => r.json()), { address: s.address, secret: FULL, name: 'Dragged' });
  await page.evaluate((to) => { window.location.hash = to; }, `#/files/${id}`);
  await page.reload();
  const name = page.locator('[data-open="For you, 1.txt"]');
  await name.waitFor();
  // In front of what the other tests opened, and at a known place.
  const main = await app.browserWindow(page);
  await main.evaluate((w) => { w.setAlwaysOnTop(true); w.setBounds({ x: 0, y: 0, width: 900, height: 700 }); w.show(); w.focus(); });
  await page.waitForTimeout(500);
  const box = await name.boundingBox();
  const from = await app.evaluate(({ screen, BrowserWindow }, [x, y]) => { const { x: left, y: top } = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('#/files/')).getContentBounds(); return screen.dipToScreenPoint({ x: Math.round(left + x), y: Math.round(top + y) }); }, [box.x + 40, box.y + box.height / 2]);
  // What Windows asked DevDrop for, so that a failure says where it went wrong.
  await app.evaluate(({ session }) => {
    globalThis.carried = [];
    session.defaultSession.on('will-download', (_e, item) => { carried.push(`download ${item.getState()} to ${item.getSavePath()}`); item.on('done', (_d, state) => carried.push(`download ${state}`)); });
    session.defaultSession.webRequest.onCompleted((to) => { if (to.url.includes('/drag?')) carried.push(`answered ${to.statusCode}`); });
    session.defaultSession.webRequest.onErrorOccurred((to) => { if (to.url.includes('/drag?')) carried.push(`stopped ${to.error}`); });
  });
  const target = spawn('powershell.exe', ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', path.join(import.meta.dirname, 'drop-here.ps1'), '-FromX', String(from.x), '-FromY', String(from.y)]);
  let said = '';
  for (const out of [target.stdout, target.stderr]) out.on('data', (part) => { said += part; });
  await new Promise((done) => { target.on('close', done); });
  await main.evaluate((w) => w.setAlwaysOnTop(false));
  const carried = await app.evaluate(({ BrowserWindow }) => [...globalThis.carried, ...BrowserWindow.getAllWindows().map((w) => `window ${w.getTitle()}`)]);
  assert.match(said, /got For you, 1\.txt\|Dragged out/, `${said}\n${carried.join('\n')}\n${fs.readFileSync(path.join(home, 'data/devdrop.log'), 'utf8').split('\n').slice(-8).join('\n')}`);
});

test('shortcuts are only taken once they are turned on', { timeout: 60_000 }, async () => {
  const held = () => app.evaluate(({ globalShortcut }) => ['Control+Shift+F9', 'Control+Alt+V'].map((k) => globalShortcut.isRegistered(k)));
  const change = (body) => page.evaluate((b) => fetch('/api/captures/change', { method: 'POST', body: JSON.stringify(b), headers: { 'x-devdrop': '1' } }).then((r) => r.status), body);
  assert.deepEqual(await held(), [false, false]);
  assert.equal(await change({ on: true, keys: { area: 'Control+Shift+F9' } }), 200);
  await page.waitForTimeout(500);
  assert.deepEqual(await held(), [true, true]);
  if (process.env.SCREENS) { await page.waitForTimeout(500); await page.screenshot({ path: path.join(process.env.SCREENS, 'desktop-captures.png') }); }
  assert.equal(await change({ on: false }), 200);
  await page.waitForTimeout(500);
  assert.deepEqual(await held(), [false, false]);
});
