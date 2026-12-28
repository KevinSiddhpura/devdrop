// Uses the built interface in a real browser, with pretend servers behind it. Run "npm run ui:build" first.
// With SCREENS set to a folder, it keeps a picture of every page there.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { randomBytes } from 'node:crypto';
import { chromium } from 'playwright-core';
import { COOKIE } from '../../src/app.js';
import { Connections } from '../../src/connections/connections.js';
import { Desktop } from '../../src/desktop.js';
import { backend, FULL, realBackend, SESSION, skipReal, startService, tempDir, TOKEN, vault } from '../helpers/harness.js';

let browser;
before(async () => { browser = await chromium.launch({ executablePath: process.env.BROWSER || undefined }); });
after(() => browser?.close());

/** Anything that goes wrong inside the page fails the test, also when nothing on screen shows it. */
const inBrowser = (name, run, { width = 1280, height = 820, skip = false, ...options } = {}) => test(name, { skip }, async () => {
  const dataDir = tempDir();
  const links = new Connections({ dataDir, vault: vault(dataDir) });
  const { url, stop } = await startService({ dataDir, downloads: path.join(dataDir, 'downloads'), connections: links, desktop: new Desktop(dataDir), ...options });
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, reducedMotion: 'reduce' });
  context.setDefaultTimeout(10_000);
  await context.addCookies([{ name: COOKIE, value: SESSION, url, httpOnly: true, sameSite: 'Strict' }]);
  const page = await context.newPage();
  const wrong = [];
  page.on('pageerror', (err) => wrong.push(err.stack ?? String(err)));
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) wrong.push(m.text()); });
  const picture = async (as) => { if (process.env.SCREENS) { fs.mkdirSync(process.env.SCREENS, { recursive: true }); await page.screenshot({ path: path.join(process.env.SCREENS, `${as}.png`) }); } };
  try {
    await run(page, { dataDir, links, picture, open: (route = '') => page.goto(`${url}/${route}`) });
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
  await page.getByText('Home server').first().click({ button: 'right' });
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

/** A connection to the real backend with a few things in it. */
async function withFiles(links) {
  const real = await realBackend();
  const put = (name, body = 'x') => { const file = path.join(real.files, name); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body); };
  put('Photos/Summer/beach.jpg'); put('Invoices/2026-11.pdf', Buffer.alloc(184_000)); put('Designs/logo.fig', Buffer.alloc(2_400_000));
  put('Notes.md', '# Plans\n\n- **Ship** the app\n- Write the [guide](https://example.com)\n\n<img src=x onerror="document.title=1">\n');
  put('server.js', 'const port = 3000; // The usual one\r\nconsole.log(`Hello ${port}`);\r\n');
  put('budget.xlsx', Buffer.alloc(18_000)); put('backup.zip', Buffer.alloc(9_100_000));
  put('dot.png', Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
  const id = await links.add({ address: real.address, secret: FULL, name: 'Home server' });
  return { ...real, id, has: (name) => fs.existsSync(path.join(real.files, name)), text: (name) => fs.readFileSync(path.join(real.files, name), 'utf8') };
}
const row = (page, name) => page.getByRole('listitem').filter({ has: page.getByRole('checkbox', { name: `Choose ${name}`, exact: true }) });
const soon = async (check, what) => { for (let i = 0; i < 100; i++) { if (await check()) return; await new Promise((r) => { setTimeout(r, 50); }); } throw new Error(`Waited too long for ${what}`); };
/** Lets go of files from the computer above something. */
const dropOn = (place, files) => place.evaluate((el, all) => {
  const data = new DataTransfer();
  for (const [name, text] of all) data.items.add(new File([text], name));
  for (const type of ['dragenter', 'dragover', 'drop']) el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data }));
}, files);

inBrowser('files are browsed, uploaded, moved, renamed, deleted and put back', async (page, { open, picture, links, dataDir }) => {
  const s = await withFiles(links);
  await open('#/files');
  await row(page, 'Notes.md').waitFor();
  await picture('files');
  // From the computer: into this folder, and onto another one.
  await dropOn(page.getByText('server.js'), [['dropped.txt', 'one']]);
  await row(page, 'dropped.txt').waitFor();
  await dropOn(row(page, 'Photos'), [['in photos.txt', 'two']]);
  await soon(() => s.has('Photos/in photos.txt'), 'the file in Photos');
  // A name that's taken is asked about.
  await page.locator('input[type=file]').setInputFiles([{ name: 'dropped.txt', mimeType: 'text/plain', buffer: Buffer.from('newer') }]);
  await page.getByRole('alertdialog').getByText('dropped.txt is there already').waitFor();
  await picture('files-taken');
  await button(page, 'Replace').click();
  await soon(() => s.text('dropped.txt') === 'newer', 'the new one');
  // Inside the app: a row is dragged onto a folder.
  await row(page, 'dropped.txt').dragTo(row(page, 'Invoices'));
  await soon(() => s.has('Invoices/dropped.txt') && !s.has('dropped.txt'), 'the move');
  // The same without dragging.
  await row(page, 'server.js').getByRole('checkbox').check();
  await row(page, 'Notes.md').getByRole('checkbox').check();
  await button(page, 'Move').click();
  const dialog = page.getByRole('dialog');
  await button(dialog, 'Photos').click();
  await button(dialog, 'Summer').click();
  await picture('files-move');
  await button(dialog, 'Move here').click();
  await soon(() => s.has('Photos/Summer/server.js') && s.has('Photos/Summer/Notes.md'), 'both');
  await row(page, 'backup.zip').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  await page.getByRole('dialog').getByLabel('Name').fill('old.zip');
  await button(page.getByRole('dialog'), 'Rename').click();
  await row(page, 'old.zip').waitFor();
  await button(page, 'More for old.zip').click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await button(page.getByRole('alertdialog'), 'Delete').click();
  await soon(() => !s.has('old.zip'), 'the delete');
  await page.getByRole('link', { name: 'Trash' }).click();
  await page.getByRole('listitem').getByText('old.zip').waitFor();
  await picture('trash');
  await button(page, 'Put back old.zip').click();
  await soon(() => s.has('old.zip'), 'the way back');
  await open('#/files');
  await page.getByRole('searchbox').fill('beach');
  await row(page, 'beach.jpg').waitFor();
  assert.equal(await page.getByRole('checkbox').count(), 2);
  await page.getByRole('searchbox').fill('');
  await button(page, 'Photos').click();
  await button(page, 'New folder').click();
  await page.getByRole('dialog').getByLabel('Name').fill('Winter');
  await button(page.getByRole('dialog'), 'Make').click();
  await row(page, 'Winter').waitFor();
  await page.getByRole('link', { name: 'All files' }).click();
  await row(page, 'Photos').getByRole('checkbox').check();
  await button(page, 'Download').click();
  await soon(() => fs.existsSync(path.join(dataDir, 'downloads/Photos/Summer/server.js')), 'the download');
  await page.getByRole('region', { name: 'Uploads and downloads' }).getByRole('button', { expanded: false }).click();
  await picture('files-dock');
  await button(page, 'Computers').click();
  await page.getByText('(this one)').waitFor();
  await picture('computers');
}, { skip: skipReal });

inBrowser('text is edited, saved exactly, and never lost', async (page, { open, picture, links }) => {
  const s = await withFiles(links);
  await open(`#/open/${s.id}/server.js`);
  const box = page.getByRole('textbox', { name: /The text of server.js/ });
  await box.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('// end');
  await page.getByText('Not saved yet').waitFor();
  await picture('editor-code');
  // Leaving has to be confirmed.
  await page.getByRole('link', { name: 'Help' }).click();
  await button(page.getByRole('alertdialog'), 'Go back').click();
  await page.keyboard.press('Control+s');
  await page.getByText('Saved', { exact: true }).first().waitFor();
  await soon(() => s.text('server.js').endsWith('// end'), 'the save');
  assert.equal(s.text('server.js'), 'const port = 3000; // The usual one\r\nconsole.log(`Hello ${port}`);\r\n// end', 'the line ends stay as they were');
  await button(page, 'Home server').click();
  await button(page, 'Notes.md').click();
  await page.getByRole('article').getByRole('heading', { name: 'Plans' }).waitFor();
  await page.getByRole('article').getByText('<img src=x').waitFor();
  await picture('editor-markdown');
  // Somebody else saves it first.
  fs.writeFileSync(path.join(s.files, 'Notes.md'), 'theirs');
  await page.getByRole('textbox').click();
  await page.keyboard.type('mine ');
  await button(page, 'Save').click();
  await button(page.getByRole('dialog'), 'Save a copy').click();
  await page.getByRole('heading', { name: 'Notes (mine).md' }).waitFor();
  assert.equal(s.text('Notes.md'), 'theirs');
  assert.match(s.text('Notes (mine).md'), /mine/);
  await open(`#/open/${s.id}/dot.png`);
  await page.getByRole('img', { name: 'dot.png' }).waitFor();
  fs.writeFileSync(path.join(s.files, 'old.txt'), Buffer.from([0xe9, 0x41]));
  await open(`#/open/${s.id}/old.txt`);
  await page.getByText('This file can\'t be edited here').waitFor();
}, { skip: skipReal });

inBrowser('large and empty files go up', async (page, { open, links }) => {
  const s = await withFiles(links);
  await open('#/files');
  await row(page, 'Notes.md').waitFor();
  await page.locator('input[type=file]').setInputFiles([{ name: 'big.bin', mimeType: '', buffer: randomBytes(30_000_000) }]);
  await row(page, 'big.bin').waitFor();
  assert.equal(fs.statSync(path.join(s.files, 'big.bin')).size, 30_000_000);
  await page.locator('input[type=file]').setInputFiles([{ name: 'too big.bin', mimeType: '', buffer: Buffer.alloc(49_000_000) }, { name: 'ok.txt', mimeType: '', buffer: Buffer.from('') }]);
  await row(page, 'ok.txt').waitFor();
  assert.equal(s.has('ok.txt'), true);
}, { skip: skipReal });
