// The real window around the page, taking pictures of a real screen. Run "npm run ui:build" and "npm run desktop:install" first,
// then "npm run test:desktop". On Linux, it needs a screen, such as the one of xvfb-run.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { _electron } from 'playwright-core';
import { freePort, waitFor } from '../helpers/harness.js';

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

const begin = async (name) => { await page.evaluate(() => { window.location.hash = '#/captures'; }); await page.getByRole('button', { name, exact: true }).click(); };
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
  await begin('The whole screen');
  const { width, height, green } = await taken();
  const real = await display();
  assert.deepEqual([width, height], [real.width, real.height]);
  assert.ok(green > 0.02, 'the green window is in it');
});

test('an area is chosen by dragging, and Esc cancels', { timeout: 60_000 }, async () => {
  const { scale } = await display();
  let coming = app.waitForEvent('window');
  await begin('An area');
  let over = await coming;
  await over.locator('#area').waitFor();
  const gone = over.waitForEvent('close');
  await over.keyboard.press('Escape').catch(() => {}); // It closes at that moment.
  await gone;
  await page.getByRole('button', { name: 'An area', exact: true }).waitFor();
  coming = app.waitForEvent('window');
  await begin('An area');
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
  const coming = app.waitForEvent('window');
  await begin('A window');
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

test('shortcuts are only taken once they are turned on', { timeout: 60_000 }, async () => {
  const held = () => app.evaluate(({ globalShortcut }) => ['Control+Shift+F9', 'Control+Alt+V'].map((k) => globalShortcut.isRegistered(k)));
  const change = (body) => page.evaluate((b) => fetch('/api/captures/change', { method: 'POST', body: JSON.stringify(b), headers: { 'x-devdrop': '1' } }).then((r) => r.status), body);
  assert.deepEqual(await held(), [false, false]);
  assert.equal(await change({ on: true, keys: { area: 'Control+Shift+F9' } }), 200);
  await page.waitForTimeout(500);
  assert.deepEqual(await held(), [true, true]);
  assert.equal(await change({ on: false }), 200);
  await page.waitForTimeout(500);
  assert.deepEqual(await held(), [false, false]);
});
