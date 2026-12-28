// Uses the built interface in a real browser, with pretend servers behind it. Run "npm run ui:build" first.
// With SCREENS set to a folder, it keeps a picture of every page there.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright-core';
import { COOKIE } from '../../src/app.js';
import { Connections } from '../../src/connections/connections.js';
import { Desktop } from '../../src/desktop.js';
import { backend, SESSION, startService, tempDir, TOKEN, vault } from '../helpers/harness.js';

let browser;
before(async () => { browser = await chromium.launch({ executablePath: process.env.BROWSER || undefined }); });
after(() => browser?.close());

/** Anything that goes wrong inside the page fails the test, also when nothing on screen shows it. */
const inBrowser = (name, run, { width = 1280, height = 820, ...options } = {}) => test(name, async () => {
  const dataDir = tempDir();
  const links = new Connections({ dataDir, vault: vault(dataDir) });
  const { url, stop } = await startService({ dataDir, connections: links, desktop: new Desktop(dataDir), ...options });
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, reducedMotion: 'reduce' });
  context.setDefaultTimeout(10_000);
  await context.addCookies([{ name: COOKIE, value: SESSION, url, httpOnly: true, sameSite: 'Strict' }]);
  const page = await context.newPage();
  const wrong = [];
  page.on('pageerror', (err) => wrong.push(err.stack ?? String(err)));
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) wrong.push(m.text()); });
  const picture = async (as) => { if (process.env.SCREENS) { fs.mkdirSync(process.env.SCREENS, { recursive: true }); await page.screenshot({ path: path.join(process.env.SCREENS, `${as}.png`) }); } };
  try {
    await run(page, { links, picture, open: (route = '') => page.goto(`${url}/${route}`) });
    assert.deepEqual(wrong, []);
  } catch (err) { await picture(`failed-${name.replace(/\W+/g, '-')}`).catch(() => {}); throw err; } finally { await context.close(); await stop(); }
});
const button = (within, name) => within.getByRole('button', { name, exact: true });

inBrowser('a server is connected, changed and removed', async (page, { open, picture, links }) => {
  const s = await backend({ files: 1284 });
  await open();
  await picture('empty');
  await button(page, 'Connect a server').click();
  const form = page.getByRole('dialog', { name: 'New connection' });
  await form.getByLabel('Address').fill(s.address);
  await form.getByLabel('Token').fill('wrong');
  await button(form, 'Connect').click();
  await form.getByText('The server doesn\'t accept this token').waitFor();
  await picture('new-connection');
  await form.getByLabel('Token').fill(TOKEN);
  await form.getByLabel('Name (optional)').fill('Home server');
  await button(form, 'Connect').click();
  await form.waitFor({ state: 'hidden' });
  await page.getByText('1,284 files, 5.2 MB').waitFor();
  assert.ok(!(await page.content()).includes(TOKEN));
  // Everything else is one right-click away.
  await page.getByText('Home server').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit Home server' });
  await edit.getByLabel('Group (optional)').fill('Home');
  await button(edit, 'Save').click();
  await page.getByRole('region', { name: 'Home', exact: true }).getByText('Home server').waitFor();
  await button(page, 'More for Home server').click();
  await page.getByRole('menuitem', { name: 'Remove' }).click();
  await button(page.getByRole('alertdialog'), 'Remove').click();
  await button(page, 'Connect a server').waitFor();
  assert.deepEqual(links.list(), []);
});

for (const scheme of ['dark', 'light']) inBrowser(`every page and layout can be used, ${scheme}`, async (page, { open, picture, links }) => {
  const some = [['Home server', '', 1284], ['Photos', 'Work', 90], ['Client files', 'Work', 7], ['Old backup box', 'Work', 3]];
  for (const [name, group, files] of some) { const s = await backend({ files }); await links.add({ address: s.address, secret: TOKEN, name, group }); if (name.startsWith('Old')) await s.stop(); }
  await open();
  await page.getByText('Nothing answers at this address').first().waitFor();
  await page.getByText('4 saved, 3 connected').waitFor();
  if (scheme === 'light') await button(page, 'Use light colours').click();
  for (const layout of ['Rows', 'Tiles', 'Details']) { await page.getByRole('radio', { name: layout, exact: true }).or(button(page, layout)).first().click(); await picture(`${scheme}-${layout.toLowerCase()}`); }
  await button(page, 'Old backup box Not connected').click();
  await page.getByRole('region', { name: 'About Old backup box' }).waitFor();
  await open('#/help');
  await page.getByRole('heading', { name: 'How it works' }).waitFor();
  await picture(`${scheme}-help`);
  await open('#/settings');
  await page.getByRole('heading', { level: 1 }).waitFor();
  await picture(`${scheme}-settings`);
});

inBrowser('a small window shows everything too', async (page, { open, picture, links }) => {
  const s = await backend();
  await links.add({ address: s.address, secret: TOKEN, name: 'Home server' });
  await open();
  await page.getByText('Home server').waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'nothing sticks out');
  await picture('small');
}, { width: 480, height: 700 });

inBrowser('quitting says so', async (page, { open }) => {
  await open();
  await button(page, 'Quit DevDrop').click();
  await page.getByRole('heading', { name: 'Closing DevDrop…' }).waitFor();
});
