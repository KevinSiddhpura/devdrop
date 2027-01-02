// Uses the built interface in a real browser, with pretend servers behind it. Run "npm run ui:build" first.
// With SCREENS set to a folder, it keeps a picture of every page there.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { randomBytes } from 'node:crypto';
import { strFromU8, unzipSync } from 'fflate';
import { chromium } from 'playwright-core';
import { COOKIE } from '../../src/app.js';
import { Connections } from '../../src/connections/connections.js';
import { Desktop } from '../../src/desktop.js';
import { allow, begin, now, put } from '../helpers/clouds.js';
import { backend, FULL, ownServer, realBackend, SESSION, skipReal, startService, tempDir, TOKEN, vault } from '../helpers/harness.js';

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
  // The Word editor asks Google for fonts. That would tell which ones a document uses, so the app doesn't let it.
  const outside = [];
  page.on('response', (r) => { if (!r.url().startsWith(url) && r.url().startsWith('http')) outside.push(r.url()); });
  const wrong = [];
  page.on('pageerror', (err) => wrong.push(err.stack ?? String(err)));
  // LibreOffice tells the console whatever it does.
  page.on('console', (m) => { if (m.type() === 'error' && !m.location().url.includes('/office/') && !/^Failed to load resource|fonts\.googleapis\.com/.test(m.text())) wrong.push(m.text()); });
  const picture = async (as) => { await inView(page); if (process.env.SCREENS) { fs.mkdirSync(process.env.SCREENS, { recursive: true }); await page.screenshot({ path: path.join(process.env.SCREENS, `${as}.png`) }); } };
  try {
    await run(page, { dataDir, links, picture, open: (route = '') => page.goto(`${url}/${route}`) });
    assert.deepEqual([wrong, outside], [[], []]);
  } catch (err) {
    await picture(`failed-${name.replace(/\W+/g, '-')}`).catch(() => {});
    // What was on the page, for a failure that only happens somewhere else.
    console.error(`${name}\n${page.url().replace(url, '')}\n${await page.locator('body').innerText({ timeout: 2000 }).catch(() => 'no page')}\n${wrong.join('\n')}`);
    throw err;
  } finally { await context.close(); await stop(); }
});
/** The header and the buttons of a window have to be in view, however much is between them. */
const inView = async (page) => assert.deepEqual(await page.locator('[data-slot=dialog-header], [data-slot=dialog-footer], [data-slot=dialog-close], [data-slot=alert-dialog-footer]').evaluateAll((all) => all.filter((el) => { const b = el.getBoundingClientRect(); return b.top < 0 || b.left < 0 || b.bottom > innerHeight || b.right > innerWidth; }).map((el) => el.dataset.slot)), [], 'a part of a window is out of view');
const button = (within, name) => within.getByRole('button', { name, exact: true });

inBrowser('a server is connected, changed and removed', async (page, { open, picture, links }) => {
  const s = await backend({ files: 1284 });
  await open();
  await picture('empty');
  await page.getByRole('button', { name: /^Your own server/ }).click();
  const form = page.getByRole('dialog', { name: 'Connect your own server' });
  await form.getByLabel('Connection link').waitFor();
  await picture('server-connect');
  await form.getByText(/^curl .*install\.sh \| sudo bash$/).waitFor();
  await form.getByLabel('Connection link').fill(s.address);
  await form.getByLabel('Token').fill('wrong');
  await button(form, 'Connect').click();
  await form.getByText('The server doesn\'t accept this token').waitFor();
  await picture('new-connection');
  await form.getByLabel('Token').fill(TOKEN);
  await button(form, 'Name and group (optional)').click();
  await form.getByLabel('Name', { exact: true }).fill('Home server');
  await button(form, 'Connect').click();
  await form.waitFor({ state: 'hidden' });
  // The home page has it as a block, and the list has everything about it.
  await page.getByRole('link', { name: 'Open Home server' }).waitFor();
  await page.getByRole('region', { name: 'Space used' }).getByText('1,284 files, 5.2 MB').waitFor();
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Files' }).click();
  assert.ok(!(await page.content()).includes(TOKEN));
  // Everything else is one right-click away.
  await page.getByRole('navigation', { name: 'Places' }).getByText('Home server').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit Home server' });
  await edit.getByLabel('Group (optional)').fill('Home');
  await button(edit, 'Save').click();
  await page.getByRole('region', { name: 'Home', exact: true }).getByText('Home server').waitFor();
  await button(page, 'More for Home server').click();
  await page.getByRole('menuitem', { name: 'Remove' }).click();
  await button(page.getByRole('alertdialog'), 'Remove').click();
  await page.getByText('Where do you keep your files?').waitFor();
  assert.deepEqual(links.list(), []);
});

inBrowser('a connection link is pasted, and nothing else is asked', async (page, { open, picture, links }) => {
  const real = await realBackend();
  const { link } = await (await fetch(`${real.address}/api/invites`, { method: 'POST', headers: { Authorization: `Bearer ${FULL}` } })).json();
  await open();
  await page.getByRole('button', { name: /^Your own server/ }).click();
  const form = page.getByRole('dialog', { name: 'Connect your own server' });
  await form.getByLabel('Connection link').fill(link);
  assert.equal(await form.getByLabel('Token').count(), 0);
  await picture('server-link');
  await button(form, 'Connect').click();
  await form.waitFor({ state: 'hidden' });
  await page.getByText('This folder is empty').waitFor();
  assert.equal(links.list()[0].address, `http://localhost:${real.port}`);
}, { skip: skipReal });

for (const scheme of ['dark', 'light']) inBrowser(`every page and layout can be used, ${scheme}`, async (page, { open, picture, links }) => {
  const some = [['Home server', '', 1284], ['Photos', 'Work', 90], ['Client files', 'Work', 7], ['Old backup box', 'Work', 3]];
  for (const [name, group, files] of some) { const s = await backend({ files }); await links.add({ address: s.address, secret: TOKEN, name, group }); if (name.startsWith('Old')) await s.stop(); }
  await open('#/connections'); // An old address still leads somewhere.
  await page.getByRole('navigation', { name: 'Places' }).getByText('Offline').waitFor();
  if (scheme === 'light') { await open('#/settings'); await page.getByRole('radio', { name: 'Light', exact: true }).click(); }
  await open('#/home');
  await page.getByRole('link', { name: 'Open Client files' }).waitFor();
  await picture(`${scheme}-home`);
  await open('#/files');
  await page.getByRole('link', { name: /Old backup box/ }).click();
  await page.getByText('Nothing answers at this address').first().waitFor();
  await button(page, 'Check Old backup box').waitFor();
  await picture(`${scheme}-files`);
  await menu(page, 'More for Old backup box', 'Details');
  await page.getByRole('dialog', { name: 'Old backup box' }).getByText('Last checked').waitFor();
  await picture(`${scheme}-about`);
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
  await page.getByRole('link', { name: 'Open Home server' }).waitFor();
  await fits(page);
  await picture('small');
}, { width: 480, height: 700 });

inBrowser('quitting says so', async (page, { open, picture }) => {
  await open('#/settings');
  await page.getByRole('radio', { name: 'App and updates' }).click();
  await picture('settings-app');
  await button(page, 'Quit').click();
  await page.getByRole('heading', { name: 'Closing DevDrop…' }).waitFor();
});

/** Nothing sticks out at the side. After a change of size, the page needs a moment to lay itself out for it. */
const fits = (page) => page.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth, null, { timeout: 5_000 }).catch(() => assert.fail('something sticks out at the side'));
/** A connection to the real backend with a few things in it. */
async function withFiles(links, name = 'Home server') {
  const real = await realBackend();
  const put = (name, body = 'x') => { const file = path.join(real.files, name); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body); };
  put('Photos/Summer/beach.jpg'); put('Invoices/2026-11.pdf', Buffer.alloc(184_000)); put('Designs/logo.fig', Buffer.alloc(2_400_000));
  put('Notes.md', '# Plans\n\n- **Ship** the app\n- Write the [guide](https://example.com)\n\n<img src=x onerror="document.title=1">\n');
  put('server.js', 'const port = 3000; // The usual one\r\nconsole.log(`Hello ${port}`);\r\n');
  put('budget.xlsx', Buffer.alloc(18_000)); put('backup.zip', Buffer.alloc(9_100_000));
  put('dot.png', Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
  const id = await links.add({ address: real.address, secret: FULL, name });
  return { ...real, id, has: (name) => fs.existsSync(path.join(real.files, name)), text: (name) => fs.readFileSync(path.join(real.files, name), 'utf8') };
}
/** Chooses something in the menu behind a button. */
const menu = async (page, name, label) => { await button(page, name).click(); await page.getByRole('menuitem', { name: label }).click(); };
/** The menu in the menu, for what's needed less often. */
const moreOf = (page) => page.getByRole('menuitem', { name: 'More', exact: true }).click();
const openIt = (page, name) => page.locator('[data-open]', { hasText: name }).click();
const row = (page, name) => page.getByRole('listitem').filter({ has: page.getByRole('checkbox', { name: `Choose ${name}`, exact: true }) });
/** A file is gone for a moment while the server puts a new one in its place. */
const notYet = (err) => { if (err.code !== 'ENOENT') throw err; return false; };
const soon = async (check, what) => { for (let i = 0; i < 100; i++) { if (await (async () => check())().catch(notYet)) return; await new Promise((r) => { setTimeout(r, 50); }); } throw new Error(`Waited too long for ${what}`); };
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
  await page.locator('.browser input[type=file]:not([webkitdirectory])').setInputFiles([{ name: 'dropped.txt', mimeType: 'text/plain', buffer: Buffer.from('newer') }]);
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
  await button(page, 'Undo').click();
  await page.locator('[data-open]', { hasText: 'old.zip' }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await button(page.getByRole('alertdialog'), 'Delete').click();
  await soon(() => !s.has('old.zip'), 'the delete');
  await page.getByRole('link', { name: 'Trash' }).click();
  await page.getByRole('listitem').getByText('old.zip').waitFor();
  await picture('trash');
  await button(page, 'Put back old.zip').click();
  await soon(() => s.has('old.zip'), 'the way back');
  await open('#/files');
  await open(`#/files/${s.id}?find=beach`);
  await row(page, 'beach.jpg').waitFor();
  assert.equal(await page.getByRole('checkbox').count(), 2);
  await button(page, 'Back to the folder').click();
  await openIt(page, 'Photos');
  await menu(page, 'New', /^Folder/);
  await page.getByRole('dialog').getByLabel('Name').fill('Winter');
  await button(page.getByRole('dialog'), 'Make').click();
  await row(page, 'Winter').waitFor();
  await page.getByRole('link', { name: 'All files' }).click();
  await row(page, 'Photos').getByRole('checkbox').check();
  await button(page, 'Download').click();
  await soon(() => fs.existsSync(path.join(dataDir, 'downloads/Photos/Summer/server.js')), 'the download');
  await page.getByRole('region', { name: 'Files on their way' }).getByRole('button', { expanded: false }).click();
  await picture('files-dock');
  await menu(page, 'More for Home server', 'Connected computers');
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
  await openIt(page, 'Notes.md');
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
  await page.locator('.browser input[type=file]:not([webkitdirectory])').setInputFiles([{ name: 'big.bin', mimeType: '', buffer: randomBytes(30_000_000) }]);
  await row(page, 'big.bin').waitFor();
  assert.equal(fs.statSync(path.join(s.files, 'big.bin')).size, 30_000_000);
  await page.locator('.browser input[type=file]:not([webkitdirectory])').setInputFiles([{ name: 'too big.bin', mimeType: '', buffer: Buffer.alloc(49_000_000) }, { name: 'ok.txt', mimeType: '', buffer: Buffer.from('') }]);
  await row(page, 'ok.txt').waitFor();
  assert.equal(s.has('ok.txt'), true);
}, { skip: skipReal });

inBrowser('the home page leads to every place, and to what was opened and starred', async (page, { open, picture, links }) => {
  const s = await withFiles(links);
  const other = await backend({ files: 3 });
  await links.add({ address: other.address, secret: TOKEN, name: 'Office server' });
  let answerNow;
  const slow = new Promise((r) => { answerNow = r; });
  other.now.answer = async (req, res) => { await slow; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ items: [], links: [], totalFiles: 3, totalSize: 5_452_595, maxFileSize: 52_428_800 })); };
  await open('#/files');
  await page.locator('[data-open]', { hasText: 'Notes.md' }).click();
  await page.getByRole('heading', { name: 'Notes.md' }).waitFor();
  await page.locator('.cm-content, .prose-view').first().waitFor();
  await page.getByRole('link', { name: 'DevDrop, home' }).click();
  // Everything is in its place although the other server hasn't answered yet, and nothing moves when it does.
  const start = page.getByRole('region', { name: 'Start' });
  const lately = page.getByRole('region', { name: 'Opened lately' });
  await lately.getByRole('button', { name: /Notes\.md/ }).waitFor();
  assert.equal(await start.getByRole('listitem').count(), 6);
  assert.equal(await page.getByRole('region', { name: 'Starred' }).count(), 0);
  const places = () => page.locator('main section li').evaluateAll((all) => all.map((e) => [e.offsetLeft, e.offsetTop, e.offsetWidth, e.offsetHeight].join()));
  const before = await places();
  await page.getByRole('region', { name: 'Space used' }).getByText('3 files, 5.2 MB').waitFor();
  answerNow();
  await page.waitForLoadState('networkidle');
  assert.deepEqual(await places(), before);
  assert.equal(await page.getByRole('link', { name: 'Open Office server' }).getAttribute('title'), 'Office server, 3 files, 5.2 MB');
  await picture('home');
  // A file goes right into the connection that's chosen.
  await button(page, 'Upload').click();
  const picking = page.waitForEvent('filechooser');
  await page.getByRole('menuitem', { name: 'Home server' }).click();
  await (await picking).setFiles({ name: 'fresh.txt', mimeType: 'text/plain', buffer: Buffer.from('new') });
  await soon(() => s.has('fresh.txt'), 'the upload');
  // The large button does the same, and what others send can go to a folder that's chosen here.
  await start.getByRole('button', { name: /Upload files/ }).click();
  const again = page.waitForEvent('filechooser');
  await page.getByRole('menuitem', { name: 'Home server' }).click();
  await (await again).setFiles({ name: 'second.txt', mimeType: 'text/plain', buffer: Buffer.from('new') });
  await soon(() => s.has('second.txt'), 'the second upload');
  await start.getByRole('button', { name: /Ask for files/ }).click();
  await page.getByRole('dialog', { name: 'Where should the files go?' }).getByRole('button', { name: 'Choose this folder' }).click();
  await page.getByRole('dialog', { name: 'Ask for files' }).getByText('the top folder').waitFor();
  await page.keyboard.press('Escape');
  await lately.getByRole('button', { name: /Notes\.md/ }).click();
  await page.getByRole('heading', { name: 'Notes.md' }).waitFor();
  await page.goBack();
  await page.getByRole('link', { name: 'Open Home server' }).click();
  await page.locator('[data-open]', { hasText: 'Photos' }).waitFor();
  assert.ok(s.has('Notes.md'));
  // Larger text and a small window use the same page, one part below the other.
  await page.setViewportSize({ width: 420, height: 800 });
  await open('#/home');
  await page.getByRole('link', { name: 'Open Home server' }).waitFor();
  await fits(page);
  await picture('home-small');
}, { skip: skipReal });

inBrowser('cards are all the same size, whatever shape a picture has and however long a name is', async (page, { open, picture, links }) => {
  const s = await withFiles(links, 'a-very-long-account-name-without-any-gaps@some-organisation.example.com');
  const names = [[1600, 200], [200, 1600], [900, 900]].map(([w, h]) => [`a name that goes on and on, ${'much_longer_than_a_card_'.repeat(3)}${w}x${h}.png`, w, h]);
  await open('#/files');
  for (const [name, w, h] of names) fs.writeFileSync(path.join(s.files, name), Buffer.from(await page.evaluate(async ([x, y]) => { const c = new OffscreenCanvas(x, y); const p = c.getContext('2d'); p.fillStyle = '#74aaff'; p.fillRect(0, 0, x, y); p.fillStyle = '#ffc42e'; p.fillRect(x / 4, y / 4, x / 2, y / 2); return [...new Uint8Array(await (await c.convertToBlob()).arrayBuffer())]; }, [w, h])));
  /** The sizes of all cards, and whatever sticks out of one. */
  const look = (cards) => cards.evaluateAll((all) => ({
    sizes: [...new Set(all.map((c) => { const { width, height } = c.getBoundingClientRect(); return `${Math.round(width)}x${Math.round(height)}`; }))],
    out: all.flatMap((c) => { const box = c.getBoundingClientRect(); return [...c.querySelectorAll('img, span, button')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.right > box.right + 1 || r.left < box.left - 1 || r.bottom > box.bottom + 1); }).map((e) => e.outerHTML.slice(0, 80)); }),
  }));
  const seen = (place) => soon(async () => await place.locator('img[data-thumb]').count() >= 3, 'the pictures');
  await open('#/home');
  await open(`#/files/${s.id}`);
  await page.getByRole('radio', { name: 'Grid', exact: true }).click();
  const files = page.getByRole('region', { name: 'Files', exact: true });
  await seen(files);
  await picture('files-shapes');
  const grid = await look(files.getByRole('listitem'));
  assert.deepEqual([grid.sizes.length, grid.out], [1, []], JSON.stringify(grid));
  await files.locator('[data-open]').filter({ hasText: '1600x200' }).click();
  // Only what has really loaded is remembered.
  const remembered = (n) => page.waitForFunction((most) => JSON.parse(localStorage.getItem('devdrop-kept'))?.recent.length === most, n);
  await page.getByRole('heading', { name: /1600x200/ }).waitFor();
  await remembered(1);
  await open('#/files');
  await page.locator('[data-open]', { hasText: 'Notes.md' }).click();
  await page.getByRole('heading', { name: 'Notes.md' }).waitFor();
  await remembered(2);
  await page.getByRole('link', { name: 'DevDrop, home' }).click();
  await page.getByRole('region', { name: 'Opened lately' }).getByRole('listitem').nth(1).waitFor();
  await picture('home-shapes');
  const home = await look(page.getByRole('region', { name: 'Opened lately' }).getByRole('listitem'));
  assert.deepEqual([home.sizes.length, home.out], [1, []], JSON.stringify(home));
}, { skip: skipReal });

inBrowser('a menu is as wide as its longest name, and never wider than the window', async (page, { open, picture, links }) => {
  const long = 'a-very-long-account-name@some-organisation.example.com';
  await withFiles(links, long);
  await withFiles(links, 'Office');
  const line = page.getByRole('menuitem', { name: long });
  /** How many lines the name takes, and whether the menu stays inside the window. */
  const look = () => line.evaluate((el) => {
    const text = document.createRange();
    text.selectNodeContents(el.querySelector('span:last-child').lastChild);
    const box = el.closest('[role=menu]').getBoundingClientRect();
    return { lines: text.getClientRects().length, inside: box.left >= 0 && box.right <= innerWidth, cut: el.scrollWidth > el.clientWidth };
  });
  await open('#/home');
  await button(page, 'Upload').click();
  await line.waitFor();
  await picture('menu-long-name');
  assert.deepEqual(await look(), { lines: 1, inside: true, cut: false });
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 340, height: 700 });
  await button(page, 'Upload').click();
  await line.waitFor();
  const small = await look();
  assert.deepEqual([small.inside, small.cut], [true, false]);
}, { skip: skipReal });

inBrowser('the usual keys work on every page, and never take away what is being typed', async (page, { open, picture, links }) => {
  const s = await withFiles(links);
  const key = (k) => page.keyboard.press(k);
  const face = (name) => page.locator('[data-open]', { hasText: name });
  const at = (name) => soon(() => face(name).evaluate((el) => el === document.activeElement), `the keys to be on ${name}`);
  const ticked = () => page.getByRole('main').locator('li input[type=checkbox]:checked').count();
  const selected = () => page.evaluate(() => window.getSelection().toString());
  const route = (hash) => soon(() => page.evaluate((h) => window.location.hash.startsWith(h), hash), hash);

  // Pages.
  await open('#/home');
  await page.getByRole('heading', { level: 1 }).waitFor();
  await key('Control+a');
  assert.equal(await selected(), '', 'the page itself isn\'t selected');
  await key('Control+4'); await route('#/captures');
  await key('Control+,'); await route('#/settings');
  await key('F1'); await route('#/help');
  await page.getByText('Ctrl+Shift+N').waitFor();
  await picture('keys-help');
  await key('Alt+ArrowLeft'); await route('#/settings');
  await key('Alt+ArrowRight'); await route('#/help');
  await key('Control+f');
  await page.getByRole('combobox', { name: 'Search everything' }).waitFor();
  await key('Escape');

  // Files.
  await key('Control+2'); await route('#/files');
  await face('server.js').waitFor();
  await page.getByRole('link', { name: /Home server/ }).first().focus(); // Also from the list on the left.
  await key('Control+a');
  assert.equal(await ticked(), 8);
  await key('Delete');
  await page.getByRole('alertdialog').getByText('Delete 8 things?').waitFor();
  await key('Escape');
  await page.getByRole('alertdialog').waitFor({ state: 'detached' });
  await key('Escape');
  assert.equal(await ticked(), 0);
  await key('End'); await at('server.js');
  await key('Home'); await at('Designs');
  await key('n'); await at('Notes.md');
  await page.waitForTimeout(850);
  await page.keyboard.type('bu'); await at('budget.xlsx');
  await page.waitForTimeout(850);
  await page.keyboard.type('dd'); await at('Designs');
  await page.waitForTimeout(850);
  await key('n'); await at('Notes.md');
  await key('Shift+Enter');
  const look = page.getByRole('dialog');
  await look.getByText('Ship').waitFor();
  await key('Control+a');
  assert.match(await selected(), /^Plans[^]*guide/, 'only the document is selected');
  assert.equal(await ticked(), 0, 'nothing behind it is ticked');
  await key('Escape');
  await look.waitFor({ state: 'detached' });
  fs.writeFileSync(path.join(s.files, 'letter.docx'), sample('document.docx'));
  await key('F5');
  for (const [name, there, text] of [['server.js', '.cm-content', /^const port[^]*Hello/], ['letter.docx', '.layout-page', /^\s*Yearly report[^]*Second page/]]) {
    await face(name).focus();
    await key('Shift+Enter');
    await look.locator(there).first().waitFor();
    await soon(async () => { await key('Control+a'); return text.test(await selected()); }, `all of ${name}`);
    await key('Escape');
    await look.waitFor({ state: 'detached' });
  }
  await key('Control+f');
  await page.keyboard.type('beach');
  await key('Control+a');
  assert.equal(await selected(), 'beach', 'in a text box it is about the text');
  const quick = page.getByRole('dialog', { name: 'Quick search' });
  await button(quick, 'Home server').and(page.locator('[aria-pressed=true]')).waitFor(); // Only in what's open.
  await quick.getByRole('option', { name: /^beach\.jpg/ }).waitFor();
  await picture('search-here');
  await quick.getByRole('option', { name: 'Show all of them in Files' }).click();
  await page.getByText('1 found for “beach”').waitFor();
  await face('beach.jpg').waitFor();
  await key('Home'); await at('beach.jpg');
  await picture('search-files');
  await button(page, 'Back to the folder').click();
  await face('server.js').waitFor();
  await key('Escape');
  await key('p'); await at('Photos');
  await key('Enter');
  await face('Summer').waitFor();
  await key('Backspace');
  await face('Photos').waitFor();
  await key('Control+Shift+N');
  await look.getByLabel('Name').fill('Made with keys');
  await key('Enter');
  await face('Made with keys').waitFor();
  const picking = page.waitForEvent('filechooser');
  await key('Control+u');
  await (await picking).setFiles({ name: 'by-key.txt', mimeType: 'text/plain', buffer: Buffer.from('new') });
  await face('by-key.txt').waitFor();
  fs.writeFileSync(path.join(s.files, 'from-elsewhere.txt'), 'x');
  await key('F5');
  await face('from-elsewhere.txt').waitFor();
  await face('by-key.txt').click({ button: 'right' });
  await picture('keys-menu');
  await key('Escape');

  // What was deleted comes back with Ctrl+Z, and the trash can be ticked too.
  const erase = async () => { for (const name of ['by-key.txt', 'from-elsewhere.txt']) await page.getByRole('checkbox', { name: `Choose ${name}`, exact: true }).check(); await key('Delete'); await button(page.getByRole('alertdialog'), 'Delete').click(); await soon(() => !s.has('by-key.txt') && !s.has('from-elsewhere.txt'), 'the delete'); await button(page, 'Undo').waitFor(); };
  await erase();
  await key('Control+z');
  await soon(() => s.has('by-key.txt') && s.has('from-elsewhere.txt'), 'both to come back');
  await face('by-key.txt').waitFor();
  await erase();
  await page.getByRole('link', { name: 'Trash' }).click();
  await page.getByRole('listitem').getByText('by-key.txt', { exact: true }).click();
  assert.equal(await ticked(), 1, 'a click on the row ticks it');
  await key('Control+a');
  await page.getByText('2 chosen').waitFor();
  await picture('keys-trash');
  await button(page, 'Put back').click();
  await soon(() => s.has('by-key.txt') && s.has('from-elsewhere.txt'), 'both to come back');

  // Text that isn't saved stays, whatever is pressed.
  await open(`#/open/${s.id}/server.js`);
  await page.locator('.cm-content').click();
  await page.keyboard.type('mine ');
  for (const k of ['F5', 'Control+r', 'Control+2']) await key(k);
  await page.waitForTimeout(300);
  assert.match(await page.locator('.cm-content').textContent(), /mine /);
  await key('Control+a');
  await page.keyboard.type('all of it');
  await key('Control+s');
  await soon(() => s.text('server.js') === 'all of it', 'the save');

  // What's shared.
  await page.evaluate(async (id) => { for (const paths of [['Notes.md'], ['Photos']]) await fetch('/api/shares/add', { method: 'POST', headers: { 'x-devdrop': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ id, paths }) }); }, s.id);
  await open('#/shared');
  await page.getByRole('listitem', { name: 'Photos' }).waitFor();
  await key('Control+a');
  await page.getByText('2 chosen').waitFor();
  await picture('keys-shared');
  await key('Escape');
  assert.equal(await ticked(), 0);
  await key('Control+f');
  await page.keyboard.type('photos');
  await page.getByRole('listitem', { name: 'Notes.md' }).waitFor({ state: 'detached' });
  await key('ArrowDown');
  await key('Space');
  await page.getByText('1 chosen').waitFor();
  await key('Delete');
  await page.getByRole('alertdialog').getByText('Stop sharing Photos?').waitFor();
  await button(page.getByRole('alertdialog'), 'Stop sharing').click();
  await page.getByText('Nothing here fits').waitFor();
}, { skip: skipReal });

inBrowser('a click opens, or ticks once something is ticked, and folders remember how they are shown', async (page, { open, picture, links }) => {
  const s = await withFiles(links);
  const drawn = await page.evaluate(async () => { const c = new OffscreenCanvas(1600, 1000); const x = c.getContext('2d'); const g = x.createLinearGradient(0, 0, 0, 1000); g.addColorStop(0, '#f7b267'); g.addColorStop(0.6, '#f25c54'); g.addColorStop(1, '#355070'); x.fillStyle = g; x.fillRect(0, 0, 1600, 1000); return [...new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg' })).arrayBuffer())]; });
  fs.writeFileSync(path.join(s.files, 'sunset.jpg'), Buffer.from(drawn));
  fs.writeFileSync(path.join(s.files, 'budget.xlsx'), sample('workbook.xlsx'));
  fs.writeFileSync(path.join(s.files, 'Designs', 'letter.docx'), sample('document.docx'));
  const face = (name) => page.locator('[data-open]', { hasText: name });
  const box = (name) => page.getByRole('checkbox', { name: `Choose ${name}`, exact: true });
  const chosen = () => page.locator('[data-open][aria-pressed=true]').allTextContents();
  const details = page.getByRole('complementary', { name: 'Details' });
  await open('#/files');
  await details.getByText('3 folders, 6 files').waitFor();
  // One click opens. The second one of a double-click doesn't open what's in the folder.
  await face('Photos').dblclick();
  await face('Summer').waitFor();
  await page.waitForTimeout(300);
  assert.match(page.url(), /\/Photos$/);
  await page.getByRole('link', { name: 'All files' }).click();
  await box('sunset.jpg').check();
  await details.locator('[data-thumb]').waitFor();
  await details.getByText('JPG file').waitFor();
  assert.deepEqual(await chosen(), ['sunset.jpg']);
  // From now on, a click anywhere on something ticks it.
  await face('Notes.md').click();
  await row(page, 'budget.xlsx').getByText(/ KB$/).click();
  assert.deepEqual(await chosen(), ['budget.xlsx', 'Notes.md', 'sunset.jpg']);
  await picture('ui-list');
  // The preview goes through what was ticked, and a wrong one is taken out right there.
  await button(page, 'Preview what\'s chosen').click();
  const look = page.getByRole('dialog');
  await look.getByRole('heading', { name: 'budget.xlsx' }).waitFor();
  await look.locator('.ic-workbook-container--readonly').waitFor();
  await picture('ui-preview-sheet');
  await button(look, 'Next file').click();
  await look.getByRole('article').getByRole('heading', { name: 'Plans' }).waitFor();
  await look.getByRole('checkbox', { name: 'Chosen' }).uncheck();
  await page.keyboard.press('ArrowRight');
  await look.getByRole('img', { name: 'sunset.jpg' }).waitFor();
  const [shown, room] = [await look.getByRole('img', { name: 'sunset.jpg' }).boundingBox(), await look.boundingBox()];
  assert.ok(shown.y + shown.height < room.y + room.height, 'the whole picture is seen');
  await picture('ui-preview');
  await page.keyboard.press('Escape');
  await look.waitFor({ state: 'hidden' });
  assert.deepEqual(await chosen(), ['budget.xlsx', 'sunset.jpg']);
  // The eye of one thing doesn't tick it.
  await button(page, 'Preview server.js').click();
  await look.getByText('The usual one').waitFor();
  await page.keyboard.press('Escape');
  await look.waitFor({ state: 'hidden' });
  assert.deepEqual(await chosen(), ['budget.xlsx', 'sunset.jpg']);
  await page.keyboard.press('Escape');
  assert.deepEqual(await chosen(), []);
  await face('Designs').click();
  await button(page, 'Preview letter.docx').click();
  await look.locator('.ProseMirror, [class*=docx]').first().waitFor();
  await page.waitForTimeout(1500);
  await picture('ui-preview-word');
  await page.keyboard.press('Escape');
  await look.waitFor({ state: 'hidden' });
  await page.getByRole('link', { name: 'All files' }).click();
  // The keyboard and several at once.
  await face('server.js').focus();
  await page.keyboard.press('ArrowUp');
  await soon(() => face('Notes.md').evaluate((el) => el === document.activeElement), 'the arrow to go up');
  assert.deepEqual(await chosen(), [], 'the arrows only go there');
  await page.keyboard.press('Space');
  await soon(async () => (await chosen()).length > 0, 'the space bar to tick');
  assert.deepEqual(await chosen(), ['Notes.md']);
  await face('budget.xlsx').click({ modifiers: ['Shift'] });
  assert.deepEqual(await chosen(), ['budget.xlsx', 'dot.png', 'Notes.md']);
  await face('dot.png').click({ modifiers: ['ControlOrMeta'] });
  assert.deepEqual(await chosen(), ['budget.xlsx', 'Notes.md']);
  await details.getByText('2 chosen').waitFor();
  await page.keyboard.press('Control+a');
  assert.equal((await chosen()).length, 9);
  await page.keyboard.press('Escape');
  assert.deepEqual(await chosen(), []);
  // Cut and paste, with the keys and with the menus.
  await box('budget.xlsx').check();
  await page.keyboard.press('Control+x');
  await page.keyboard.press('Escape');
  await openIt(page, 'Invoices');
  await page.getByText('2026-11.pdf').first().waitFor();
  await page.evaluate(() => document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: new DataTransfer(), bubbles: true, cancelable: true })));
  await soon(() => s.has('Invoices/budget.xlsx') && !s.has('budget.xlsx'), 'the paste');
  await face('budget.xlsx').click({ button: 'right' });
  assert.deepEqual(await chosen(), [], 'a right-click ticks nothing');
  await moreOf(page);
  await picture('ui-more-menu');
  await page.getByRole('menuitem', { name: 'Cut' }).click();
  await page.getByRole('link', { name: 'All files' }).click({ button: 'right' });
  await picture('ui-path-menu');
  await page.getByRole('menuitem', { name: 'Paste budget.xlsx' }).click();
  await soon(() => s.has('budget.xlsx'), 'the way back');
  // Files that were copied in the file manager.
  await page.evaluate(() => { const data = new DataTransfer(); data.items.add(new File(['x'], 'copied.txt')); document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })); });
  await soon(() => s.has('Invoices/copied.txt'), 'the copied file');
  await page.getByRole('radio', { name: 'Grid' }).click();
  await page.getByRole('link', { name: 'All files' }).click();
  await page.getByRole('radio', { name: 'List', exact: true, checked: true }).waitFor();
  // The empty space has a menu too.
  const list = page.locator('.browser-body > div').first();
  const { height } = await list.boundingBox();
  await list.click({ button: 'right', position: { x: 300, y: height - 20 } });
  await picture('ui-empty-menu');
  await page.getByRole('menuitem', { name: 'Show as grid' }).click();
  await list.locator('[data-thumb]').nth(1).waitFor();
  await box('sunset.jpg').check();
  await picture('ui-grid');
  await page.keyboard.press('Escape');
  await openIt(page, 'Invoices');
  await face('2026-11.pdf').waitFor(); // The folder before it is shown as a grid too.
  await page.getByRole('radio', { name: 'Grid', checked: true }).waitFor();
  await page.keyboard.press('Alt+ArrowUp');
  await face('Notes.md').waitFor();
  await button(page, 'Details').click();
  await details.waitFor({ state: 'hidden' });
  await page.reload();
  await face('Photos').focus();
  await page.keyboard.press('Enter');
  await face('Summer').waitFor();
}, { skip: skipReal });

inBrowser('connections are put in groups, and the sidebar can be dragged', async (page, { open, picture, links }) => {
  for (const name of ['Home server', 'Photos', 'Client files', 'Archive']) await links.add({ address: (await backend()).address, secret: TOKEN, name, group: name === 'Archive' ? 'Old' : '' });
  await open('#/files');
  const places = page.getByRole('navigation', { name: 'Places' });
  await places.getByText('Photos').click({ button: 'right' });
  await picture('ui-sidebar-menu');
  await page.getByRole('menuitem', { name: 'Move to group…' }).click();
  await page.getByRole('dialog').getByText('New group').click();
  await page.getByRole('dialog').getByLabel('Name of the new group').fill('Work');
  await button(page.getByRole('dialog'), 'Move').click();
  const work = places.getByRole('region', { name: 'Work' });
  await work.getByText('Photos').waitFor();
  await places.getByText('Client files').dragTo(work);
  await work.getByText('Client files').waitFor();
  assert.deepEqual(links.list().map((c) => c.group ?? ''), ['', 'Work', 'Work', 'Old']);
  // An empty place in the sidebar makes a group of several.
  const side = page.locator('.split-list');
  const { x, y, width, height } = await side.boundingBox();
  await page.mouse.click(x + width / 2, y + height - 10, { button: 'right' });
  await page.getByRole('menuitem', { name: 'New group' }).click();
  const form = page.getByRole('dialog', { name: 'New group' });
  await form.getByLabel('Name', { exact: true }).fill('Mine');
  await form.getByRole('checkbox', { name: 'Home server' }).check();
  await picture('ui-new-group');
  await button(form, 'Make group').click();
  await places.getByRole('region', { name: 'Mine' }).getByText('Home server').waitFor();
  await places.getByRole('button', { name: /^Old/ }).first().click();
  await places.getByText('Archive').waitFor({ state: 'hidden' });
  const edge = page.getByRole('separator', { name: 'Width of the list of places' });
  const box = await edge.boundingBox();
  await page.mouse.move(box.x + 6, 400);
  await page.mouse.down();
  await page.mouse.move(box.x + 86, 400, { steps: 4 });
  await page.mouse.up();
  const wide = (more) => soon(async () => Math.abs((await side.boundingBox()).width - width - more) < 3, `a width of ${width + more}`);
  await wide(80);
  await picture('ui-sidebar');
  await page.reload();
  await wide(80); // It's remembered.
  await edge.dblclick();
  await wide(0);
});

inBrowser('files are copied to another connection, by dragging, with the keys and with the menu', async (page, { open, picture, links }) => {
  const s = await withFiles(links);
  const real = await realBackend();
  await links.add({ address: real.address, secret: FULL, name: 'Office server' });
  const has = (name) => fs.existsSync(path.join(real.files, name));
  await open(`#/files/${s.id}`);
  const places = page.getByRole('navigation', { name: 'Places' });
  await row(page, 'Notes.md').dragTo(places.getByText('Office server'));
  await soon(() => has('Notes.md') && s.has('Notes.md'), 'the copy that was dragged');
  // It asks when a name is taken.
  await row(page, 'Notes.md').getByRole('checkbox').check();
  await row(page, 'Photos').getByRole('checkbox').check();
  await row(page, 'Notes.md').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Copy to…' }).click();
  const dialog = page.getByRole('dialog');
  await button(dialog, 'Office server').click();
  await dialog.getByText('No folders in here').waitFor();
  await picture('copy-to');
  await button(dialog, 'Copy here').click();
  await page.getByRole('alertdialog').getByText('Notes.md is there already').waitFor();
  await button(page, 'Keep both').click();
  await soon(() => has('Photos/Summer/beach.jpg') && has('Notes(1).md'), 'both');
  await page.getByRole('region', { name: 'Files on their way' }).getByRole('button', { expanded: false }).click();
  await picture('copy-dock');
  // With the keys, into another connection.
  await page.keyboard.press('Escape');
  await row(page, 'server.js').getByRole('checkbox').check();
  await page.keyboard.press('Control+c');
  await places.getByText('Office server').click();
  await page.getByRole('region', { name: 'Office server' }).getByText('3 things').waitFor();
  await page.evaluate(() => document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: new DataTransfer(), bubbles: true, cancelable: true })));
  await row(page, 'server.js').waitFor();
  assert.ok(s.has('server.js') && has('server.js'));
}, { skip: skipReal });

inBrowser('folders unfold, files are starred, filtered and found from anywhere', async (page, { open, picture, links }) => {
  const s = await withFiles(links);
  const real = await realBackend();
  fs.mkdirSync(path.join(real.files, 'Work/Plans'), { recursive: true });
  fs.writeFileSync(path.join(real.files, 'Work/Plans/roadmap.md'), '# Roadmap');
  const office = await links.add({ address: real.address, secret: FULL, name: 'Office server' });
  await open(`#/files/${s.id}`);
  const places = page.getByRole('navigation', { name: 'Places' });
  // Folders of another connection unfold without leaving this one, and things can be dropped on them.
  await button(places, 'Folders in Office server').click();
  await button(places, 'Folders in Work').click();
  await places.getByRole('link', { name: 'Plans' }).waitFor();
  await row(page, 'Notes.md').dragTo(places.getByRole('link', { name: 'Plans' }));
  await soon(() => fs.existsSync(path.join(real.files, 'Work/Plans/Notes.md')), 'the copy in the folder');
  await button(places, 'Folders in Home server').click();
  await row(page, 'server.js').dragTo(places.getByRole('link', { name: 'Photos' }));
  await soon(() => s.has('Photos/server.js') && !s.has('server.js'), 'the move into the folder');
  // A star, and what was opened last.
  await places.getByText('Choose the star next to a file').waitFor();
  await button(page, 'Star Notes.md').click();
  const starred = places.getByRole('region', { name: 'Starred' });
  await starred.getByRole('button', { name: 'Notes.md' }).click();
  await page.getByRole('heading', { name: 'Notes.md' }).waitFor();
  // It counts as opened once it's loaded, which is after its name is shown.
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('devdrop-kept')).recent.length > 0);
  await open(`#/files/${s.id}`);
  await places.getByRole('region', { name: 'Recent' }).getByRole('button', { name: 'Notes.md' }).waitFor();
  assert.equal(await button(page, 'Star Notes.md').getAttribute('aria-pressed'), 'true');
  await picture('ui-tree');
  // Its new name is known there too.
  await row(page, 'Notes.md').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  await page.getByRole('dialog').getByRole('textbox').fill('Ideas.md');
  await page.keyboard.press('Enter');
  await starred.getByRole('button', { name: 'Ideas.md' }).waitFor();
  // Only the folders.
  await button(page, 'Filter').click();
  await picture('ui-filter');
  await page.getByRole('menuitem', { name: 'Folders' }).click();
  await row(page, 'Ideas.md').waitFor({ state: 'hidden' });
  await row(page, 'Photos').waitFor();
  await button(page, 'Show everything again').click();
  await row(page, 'Ideas.md').waitFor();
  // From anywhere, in every connection.
  await open('#/help');
  await page.getByText('Keyboard shortcuts').waitFor();
  await page.keyboard.press('Control+k');
  const quick = page.getByRole('dialog', { name: 'Quick search' });
  await quick.getByRole('option', { name: /^Ideas\.md/ }).first().waitFor();
  await page.keyboard.type('road');
  await quick.getByRole('group', { name: 'In Office server' }).getByRole('option', { name: /^roadmap\.md/ }).waitFor();
  await picture('ui-quick');
  await page.keyboard.press('Enter');
  await quick.waitFor({ state: 'hidden' });
  await page.waitForURL((u) => u.hash.includes(office) && u.hash.includes('roadmap.md'));
});

inBrowser('a capture is marked, cropped, sent, and its link copied', async (page, { open, picture, links }) => {
  const s = await withFiles(links);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  const { origin } = new URL(await open().then(() => page.url()));
  // A picture of a screen: white, with red where nobody should look, from 100, 100 to 300, 200.
  const made = await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(800, 500);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 800, 500);
    for (let x = 100; x < 300; x += 4) { ctx.fillStyle = '#f00'; ctx.fillRect(x, 100, 2, 100); }
    ctx.fillStyle = '#000'; ctx.font = '28px sans-serif'; ctx.fillText('Quarterly report', 340, 90);
    const res = await fetch('/api/captures/keep', { method: 'PUT', headers: { 'x-devdrop': '1' }, body: await canvas.convertToBlob({ type: 'image/png' }) });
    return res.json();
  });
  await open('#/captures');
  await page.getByRole('switch', { name: 'Keyboard shortcuts' }).click();
  await page.getByRole('button', { name: 'See and change the shortcuts' }).click();
  await button(page, 'Shortcut for An area: Ctrl+Print Screen').click();
  await page.getByRole('dialog').getByRole('textbox').press('Control+Shift+7');
  await button(page.getByRole('dialog'), 'Save').click();
  await button(page, 'Shortcut for An area: Ctrl+Shift+7').waitFor();
  await picture('captures-start');
  await button(page.getByRole('region', { name: 'Not sent yet' }), 'Edit').click();
  await page.waitForURL(`${origin}/#/capture/${made.key}`);
  const canvas = page.getByRole('img', { name: 'Your capture' });
  const box = await canvas.boundingBox();
  const drag = async (x1, y1, x2, y2) => {
    const scale = box.width / 800;
    await page.mouse.move(box.x + x1 * scale, box.y + y1 * scale);
    await page.mouse.down();
    await page.mouse.move(box.x + x2 * scale, box.y + y2 * scale, { steps: 4 });
    await page.mouse.up();
  };
  await button(page, 'Hide private details').click();
  await drag(90, 90, 310, 210);
  await button(page, 'Highlight').click();
  await button(page, 'Yellow').click();
  await drag(335, 60, 565, 100);
  await button(page, 'Red').click();
  await button(page, 'Box').click();
  await drag(330, 55, 570, 105);
  await button(page, 'Arrow').click();
  await drag(600, 300, 460, 120);
  await button(page, 'Text').click();
  await page.mouse.click(box.x + box.width * 0.55, box.y + box.height * 0.62);
  await page.keyboard.type('Look here');
  await page.keyboard.press('Enter');
  await picture('captures-editor');
  // What's taken back is gone from the picture, and comes again.
  await page.keyboard.press('Control+z');
  await button(page, 'Redo').click();
  await button(page, 'Crop').click();
  await drag(0, 0, 720, 400);
  await button(page, 'Copy picture').click();
  await page.getByText('The picture is copied').first().waitFor();
  assert.deepEqual(await page.evaluate(async () => (await navigator.clipboard.read())[0].types), ['image/png']);
  await button(page, 'Send and copy link').click();
  const where = page.getByRole('dialog', { name: 'Where do captures go?' });
  await where.getByText('A folder named Screenshots').waitFor();
  await picture('captures-where');
  await button(where, 'Send there').click();
  await page.getByText('The link is copied').first().waitFor();
  await page.waitForURL(`${origin}/#/captures`);
  const link = await page.evaluate(() => navigator.clipboard.readText());
  assert.equal(new URL(link).port, String(s.port));
  // The file that was sent: cropped, and without what was hidden.
  const seen = await page.evaluate(async (bytes) => {
    const p = await createImageBitmap(new Blob([new Uint8Array(bytes)]));
    const c = new OffscreenCanvas(p.width, p.height);
    const ctx = c.getContext('2d');
    ctx.drawImage(p, 0, 0);
    const colors = new Set();
    for (let x = 110; x < 290; x++) colors.add([...ctx.getImageData(x, 150, 1, 1).data].join());
    return { size: [p.width, p.height], colors: colors.size, corner: [...ctx.getImageData(5, 5, 1, 1).data] };
  }, [...Buffer.from(await (await fetch(link)).arrayBuffer())]);
  assert.ok(Math.abs(seen.size[0] - 720) < 4 && Math.abs(seen.size[1] - 400) < 4, seen.size.join());
  assert.ok(seen.colors <= 8, `${seen.colors} colours are left where the stripes were`);
  assert.deepEqual(seen.corner, [255, 255, 255, 255]);
  await page.getByRole('region', { name: 'Sent' }).getByText(/^Screenshot /).waitFor();
  await soon(() => page.locator('[data-thumb]').count(), 'its small picture');
  await picture('captures-sent');
});

inBrowser('the text in a picture is read, and a recording is sent as a film or a GIF', async (page, { dataDir, open, picture, links }) => {
  const s = await withFiles(links);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  const { origin } = new URL(await open().then(() => page.url()));
  // Small light letters on dark, as in many programs.
  const shot = await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(900, 420);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#1b1f27'; ctx.fillRect(0, 0, 900, 420);
    ctx.fillStyle = '#2f3542'; ctx.fillRect(0, 0, 900, 48);
    ctx.fillStyle = '#e8eaee'; ctx.font = '600 20px sans-serif'; ctx.fillText('Delivery details', 40, 32);
    ctx.font = '16px sans-serif';
    ['Order number 48213 was sent on Monday.', 'It should arrive before 5 March 2027.', 'Questions? Write to help@example.com'].forEach((line, i) => ctx.fillText(line, 40, 110 + i * 40));
    const res = await fetch('/api/captures/keep', { method: 'PUT', headers: { 'x-devdrop': '1' }, body: await canvas.convertToBlob({ type: 'image/png' }) });
    return (await res.json()).key;
  });
  await open(`#/capture/${shot}/text`);
  const found = page.getByRole('dialog', { name: 'Text in this picture' });
  const text = found.getByRole('textbox', { name: 'Text' });
  await text.waitFor({ timeout: 40_000 });
  for (const part of ['Delivery details', 'Order number 48213 was sent on Monday.', 'before 5 March 2027', 'help@example.com']) assert.ok((await text.inputValue()).includes(part), `${part} is missing in ${await text.inputValue()}`);
  await soon(async () => (await page.evaluate(() => navigator.clipboard.readText())).includes('48213'), 'the copied text');
  await picture('captures-text');
  await text.fill('Corrected');
  await button(found, 'Copy').click();
  await soon(async () => await page.evaluate(() => navigator.clipboard.readText()) === 'Corrected', 'the corrected text');
  await found.locator('button', { hasText: 'Close' }).first().click();
  await button(page, 'Copy the text in it').waitFor();

  // Two seconds of a film: a bar that fills up.
  const record = async () => {
    const film = await page.evaluate(async () => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 960, height: 540 });
      const ctx = canvas.getContext('2d');
      let n = 0;
      const draw = () => { ctx.fillStyle = '#f4f5f7'; ctx.fillRect(0, 0, 960, 540); ctx.fillStyle = '#12151b'; ctx.font = '600 34px sans-serif'; ctx.fillText('Uploading holiday photos', 120, 200); ctx.fillStyle = '#d5d9e0'; ctx.fillRect(120, 250, 720, 36); ctx.fillStyle = '#2f6feb'; ctx.fillRect(120, 250, Math.min(720, n++ * 12), 36); };
      draw();
      const made = new MediaRecorder(canvas.captureStream(30), { mimeType: 'video/mp4;codecs=vp9' });
      const parts = [];
      made.ondataavailable = (e) => parts.push(e.data);
      const done = new Promise((r) => { made.onstop = r; });
      made.start();
      const t = setInterval(draw, 33);
      await new Promise((r) => setTimeout(r, 2000));
      made.stop(); await done; clearInterval(t);
      return [...new Uint8Array(await new Blob(parts).arrayBuffer())];
    });
    fs.writeFileSync(path.join(dataDir, 'captures/recording.part'), Buffer.from(film));
    return page.evaluate(async () => (await (await fetch('/api/captures/recorded', { method: 'PUT', headers: { 'x-devdrop': '1' }, body: '' })).json()).key);
  };
  const first = await record();
  await open('#/captures');
  await button(page.getByRole('region', { name: 'Not sent yet' }), 'Watch').waitFor();
  await picture('captures-start');
  await button(page, 'Watch').click();
  await page.waitForURL(`${origin}/#/capture/${first}`);
  const film = page.getByLabel('Your recording', { exact: true });
  await soon(() => film.evaluate((v) => v.readyState >= 2 && v.duration > 1.5 && v.videoWidth === 960), 'the film');
  await film.evaluate((v) => { v.currentTime = 1.2; });
  await soon(() => film.evaluate((v) => !v.seeking), 'another place in the film');
  await picture('captures-film');
  await button(page, 'Send and copy link').click();
  await button(page.getByRole('dialog', { name: 'Where do captures go?' }), 'Send there').click();
  await page.waitForURL(`${origin}/#/captures`);
  const sent = async (n) => { await soon(async () => (await page.evaluate(async () => (await (await fetch('/api/captures', { headers: { 'x-devdrop': '1' } })).json()).sent.length)) === n, 'what was sent'); const link = await page.evaluate(() => navigator.clipboard.readText()); assert.equal(new URL(link).port, String(s.port)); return { link, bytes: Buffer.from(await (await fetch(link)).arrayBuffer()) }; };
  await soon(async () => (await page.evaluate(() => navigator.clipboard.readText())).includes('.mp4'), 'the link');
  assert.equal((await sent(1)).bytes.toString('latin1', 4, 8), 'ftyp');

  const second = await record();
  await open(`#/capture/${second}`);
  await button(page, 'Make a GIF').click();
  await page.getByRole('img', { name: 'Your recording as a GIF' }).waitFor({ timeout: 40_000 });
  await picture('captures-gif');
  await button(page, 'Send GIF and copy link').click();
  await page.waitForURL(`${origin}/#/captures`);
  await soon(async () => (await page.evaluate(() => navigator.clipboard.readText())).includes('.gif'), 'the link of the GIF');
  const gif = (await sent(2)).bytes;
  assert.equal(gif.toString('latin1', 0, 6), 'GIF89a');
  assert.deepEqual([gif.readUInt16LE(6), gif.readUInt16LE(8)], [800, 450]);
  assert.deepEqual(fs.readdirSync(path.join(dataDir, 'captures')), [`${shot}.png`]);
});

inBrowser('a link is shown as a QR code, and one in a picture is read', async (page, { open, picture, links }) => {
  const s = await withFiles(links);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(`#/files/${s.id}`);
  const copied = () => page.evaluate(() => navigator.clipboard.readText());
  await row(page, 'Notes.md').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Share…' }).click();
  const share = page.getByRole('dialog', { name: 'Share Notes.md' });
  await button(share, 'Copy the link').click();
  await soon(async () => /^http/.test(await copied()), 'the link');
  const link = await copied();
  await button(share, 'Show as a QR code').click();
  const code = page.getByRole('img', { name: 'QR code of the link to Notes.md' });
  await code.waitFor();
  await picture('qr-link');
  // The same code as a picture of the screen, once alone and once very small between other things.
  const dots = await code.locator('path').getAttribute('d');
  const size = Number((await code.getAttribute('viewBox')).split(' ')[2]);
  const keep = (box, text) => page.evaluate(async ([d, wide, [width, height, x, y, scale], words]) => {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#eef0f4'; ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = '#12151b'; ctx.font = '22px sans-serif'; ctx.fillText(words, 30, 50);
    ctx.setTransform(scale, 0, 0, scale, x, y);
    ctx.fillStyle = 'white'; ctx.fillRect(0, 0, wide, wide);
    ctx.fillStyle = 'black'; ctx.fill(new Path2D(d));
    const res = await fetch('/api/captures/keep', { method: 'PUT', headers: { 'x-devdrop': '1' }, body: await canvas.convertToBlob({ type: 'image/png' }) });
    return (await res.json()).key;
  }, [dots, size, box, text]);
  const found = page.getByRole('dialog', { name: 'QR code in this picture' });
  for (const box of [[size * 6, size * 6, 0, 0, 6], [1920, 1080, 1200, 640, 3]]) {
    await page.evaluate(() => navigator.clipboard.writeText(''));
    await open(`#/capture/${await keep(box, 'Scan me')}/text`);
    await found.waitFor();
    assert.equal(await found.getByRole('textbox', { name: 'Text' }).inputValue(), link);
    await soon(async () => await copied() === link, 'the copied link');
    assert.equal(await button(found, 'Open link').count(), 0, 'only a secure address can be opened from here');
  }
  await picture('qr-read');
  await button(found, 'Read the text instead').click();
  const text = page.getByRole('dialog', { name: 'Text in this picture' }).getByRole('textbox', { name: 'Text' });
  await text.waitFor({ timeout: 40_000 });
  assert.match(await text.inputValue(), /Scan me/);
});

inBrowser('a domain for links is asked for, and checked before it\'s used', async (page, { open, picture, links }) => {
  const s = await withFiles(links);
  await open(`#/files/${s.id}`);
  await menu(page, 'More for Home server', 'Domain for links');
  const form = page.getByRole('dialog', { name: 'Domain for links of Home server' });
  await form.getByText('Links begin with').waitFor();
  await form.getByLabel('Your domain or subdomain').fill('files.example.invalid');
  await picture('domain');
  await button(form, 'Check and use it').click();
  await form.getByText('This domain doesn\'t lead anywhere yet').waitFor({ timeout: 20_000 });
  await button(form, 'Go back').click();
  await form.waitFor({ state: 'detached' });
});

inBrowser('a server that does HTTPS itself gets a certificate for a domain at Cloudflare or anywhere else', async (page, { open, picture, links }) => {
  const s = await ownServer();
  const { id } = await links.add({ address: await s.link(), name: 'Panel' });
  await open(`#/files/${id}`);
  await menu(page, 'More for Panel', 'Domain for links');
  const form = page.getByRole('dialog', { name: 'Domain for links of Panel' });
  await form.getByLabel('Your domain or subdomain').fill('files.example.com');
  assert.ok(await button(form, 'Check and use it').isDisabled(), 'the token is missing');
  await form.getByLabel('Cloudflare token').fill('not a token');
  await picture('domain-cloudflare');
  await button(form, 'Check and use it').click();
  await form.getByText('Cloudflare doesn\'t accept this token').waitFor();
  await form.getByRole('radio', { name: 'Somewhere else' }).click();
  await form.getByText('Cloudflare doesn\'t accept this token').waitFor({ state: 'detached' });
  assert.ok(await form.getByText('127.0.0.1', { exact: true }).isVisible());
  await form.getByLabel('Name at DuckDNS').fill('kevins-files');
  assert.ok(await button(form, 'Check and use it').isDisabled(), 'the token is missing');
  assert.ok(await form.getByText('_acme-challenge.files.example.com', { exact: true }).isVisible());
  assert.ok(await form.getByText('kevins-files.duckdns.org', { exact: true }).isVisible());
  await form.getByLabel('DuckDNS token').fill('not a token');
  await picture('domain-elsewhere');
  await form.getByText('kevins-files.duckdns.org', { exact: true }).scrollIntoViewIfNeeded();
  await picture('domain-elsewhere-records');
  await button(form, 'Check and use it').click();
  await form.getByText('DuckDNS doesn\'t accept this name or token').waitFor();
});

inBrowser('a link gets an end and a password, and is turned off', async (page, { open, picture, links }) => {
  const s = await withFiles(links);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(`#/files/${s.id}`);
  const share = async () => { await row(page, 'Notes.md').click({ button: 'right' }); await page.getByRole('menuitem', { name: 'Share…' }).click(); };
  const copied = () => page.evaluate(() => navigator.clipboard.readText());
  await share();
  const form = page.getByRole('dialog', { name: 'Share Notes.md' });
  assert.ok(await button(form, 'Save and copy link').isDisabled(), 'nothing is changed yet');
  await picture('share-file');
  await button(form, 'Copy the link').click();
  await soon(async () => /^http/.test(await copied()), 'the link');
  const usual = await copied();
  assert.equal((await fetch(usual)).status, 200);
  await form.getByRole('radio', { name: 'With a limit' }).click();
  await form.getByRole('radio', { name: 'Yes' }).click();
  await button(form, 'Make one up').click();
  const password = await form.getByLabel('Password', { exact: true }).inputValue();
  assert.match(password, /^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);
  await picture('link-dialog');
  await button(form, 'Save and copy link').click();
  await page.getByText('Link copied. Send the password in another message').first().waitFor();
  const done = page.getByRole('dialog', { name: 'Notes.md is shared' });
  await done.getByText(password).waitFor(); 
  await button(done, 'Done').click();
  const own = await copied();
  assert.match(own, /\/s\/[\w-]{22}$/);
  assert.equal((await fetch(usual)).status, 404);
  // What the person who gets the link sees.
  const guest = await browser.newContext({ viewport: { width: 390, height: 720 }, deviceScaleFactor: 2 });
  try {
    const visit = await guest.newPage();
    await visit.goto(own);
    await visit.getByLabel('Password').fill('wrong');
    await button(visit, 'Open').click();
    await visit.getByText('That password isn’t right.').waitFor();
    if (process.env.SCREENS) await visit.screenshot({ path: path.join(process.env.SCREENS, 'link-password.png') });
    await visit.getByLabel('Password').fill(password);
    await button(visit, 'Open').click();
    await visit.getByRole('heading', { name: 'Notes.md' }).waitFor();
    if (process.env.SCREENS) await visit.screenshot({ path: path.join(process.env.SCREENS, 'link-opened.png') });
    const saved = visit.waitForEvent('download');
    await visit.getByRole('link', { name: 'Download', exact: true }).click();
    assert.equal((await saved).suggestedFilename(), 'Notes.md');
  } finally { await guest.close(); }
  await page.getByRole('checkbox', { name: 'Choose Notes.md', exact: true }).click();
  await page.getByRole('complementary', { name: 'Details' }).getByText(/^Needs a password, ends on /).waitFor();
  await picture('link-details');
  // Another ending for the same link, without an end or a password being chosen anew.
  await share();
  assert.ok(await button(form, 'Save and copy link').isDisabled(), 'nothing is changed yet');
  await form.getByLabel('Ending of the link').fill('Anna\'s notes');
  await form.getByText('The link you gave away stops working').waitFor();
  await picture('link-ending');
  await button(form, 'Save and copy link').click();
  await soon(async () => (await copied()).endsWith('/s/annas-notes'), 'the new link');
  assert.deepEqual([(await fetch(own)).status, (await fetch(await copied())).status], [404, 401]);
  await share();
  await form.getByText(password).waitFor();
  await form.getByRole('radio', { name: 'Nobody' }).click();
  await button(form, 'Turn the link off').click();
  await page.getByText('Off. Only you can open it').waitFor();
  assert.equal((await fetch(own)).status, 404);
  await share();
  await form.getByRole('radio', { name: 'Anybody' }).click();
  await button(form, 'Save and copy link').click();
  await soon(async () => await copied() === usual, 'the usual link');
  assert.equal((await fetch(usual)).status, 200);
});

inBrowser('a folder and a file are shared with one link, and the page for them works', async (page, { open, picture, links }) => {
  const s = await withFiles(links);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  const paper = await page.context().newPage();
  await paper.setContent('<h1>Offer</h1>');
  for (const [name, body] of [['letter.docx', sample('document.docx')], ['list.xlsx', sample('workbook.xlsx')], ['offer.pdf', await paper.pdf()]]) fs.writeFileSync(path.join(s.files, name), body);
  await paper.close();
  await open(`#/files/${s.id}`);
  for (const name of ['Photos', 'Notes.md', 'letter.docx', 'list.xlsx', 'offer.pdf']) await page.getByRole('checkbox', { name: `Choose ${name}`, exact: true }).click();
  await button(page.getByRole('group', { name: 'What\'s chosen' }), 'Share').click();
  const form = page.getByRole('dialog', { name: 'Share 5 things' });
  await form.getByLabel('Title of the page').fill('For Anna');
  const ending = form.getByLabel('Ending of the link');
  await ending.fill('ab');
  await form.getByText('Use 3 to 40 letters and digits').waitFor();
  assert.ok(await button(form, 'Share').isDisabled());
  await ending.fill('For Ánna & Co');
  await form.getByText('The link ends in /s/for-anna-co').waitFor();
  const password = await form.getByLabel('Password', { exact: true }).inputValue();
  const copied = () => page.evaluate(() => navigator.clipboard.readText());
  await button(form, 'Copy the password').click();
  await soon(async () => await copied() === password, 'the password');
  await picture('share-dialog');
  await button(form, 'Share').click();
  const done = page.getByRole('dialog', { name: 'For Anna is shared' });
  await done.getByText(password).waitFor();
  await picture('share-done');
  await button(done, 'Copy the link').click();
  const own = await page.evaluate(() => navigator.clipboard.readText());
  assert.match(own, /\/s\/for-anna-co$/);
  await button(done, 'Done').click();
  const guest = await browser.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, acceptDownloads: true });
  try {
    const visit = await guest.newPage();
    const refused = [];
    visit.on('console', (m) => { if (/Content Security Policy|Refused/.test(m.text())) refused.push(m.text()); });
    await visit.goto(own);
    await visit.getByRole('heading', { name: 'These files need a password' }).waitFor();
    await visit.getByLabel('Password').fill(password);
    await button(visit, 'Open').click();
    await visit.getByRole('heading', { name: 'For Anna' }).waitFor();
    // Everything can be looked at first, and be shown in two ways.
    const shot = async (name) => { if (process.env.SCREENS) await visit.screenshot({ path: path.join(process.env.SCREENS, `${name}.png`) }); };
    await visit.getByRole('button', { name: 'Grid' }).click();
    await visit.reload();
    await visit.locator('.files.grid').waitFor();
    await shot('visitor-grid');
    const view = visit.getByRole('dialog');
    await visit.locator('.open', { hasText: 'Notes.md' }).click();
    await view.getByText('Write the [guide]').waitFor();
    await button(view, 'Next file').click();
    await view.getByText('offer.pdf', { exact: true }).waitFor();
    await visit.keyboard.press('Escape');
    for (const [name, inside] of [['letter.docx', '.word p'], ['list.xlsx', 'td'], ['offer.pdf', 'canvas']]) {
      await visit.locator('.open', { hasText: name }).click();
      await view.locator(inside).first().waitFor();
      await view.getByText('Opening…').waitFor({ state: 'detached' });
      await shot(`visitor-${name.split('.')[1]}`);
      await button(view, 'Close').click();
    }
    const [file] = await Promise.all([visit.waitForEvent('download'), visit.getByRole('link', { name: 'Download all' }).click()]);
    assert.equal(file.suggestedFilename(), 'For Anna.zip');
    const inside = unzipSync(fs.readFileSync(await file.path()));
    assert.ok(inside['Notes.md'].length > 0 && Object.keys(inside).some((name) => name.startsWith('Photos/')));
    // Some of it, sorted, and only with the keys.
    await visit.getByLabel('Sort by').selectOption('name-down');
    assert.deepEqual(await visit.locator('.files li').evaluateAll((all) => all.map((one) => one.dataset.name)), ['Photos', 'offer.pdf', 'Notes.md', 'list.xlsx', 'letter.docx']);
    await visit.locator('.open', { hasText: 'Photos' }).focus();
    await visit.keyboard.press('Space');
    await visit.keyboard.press('n');
    await visit.keyboard.press('Space');
    await visit.getByText('1 folder and 1 file').waitFor();
    await shot('visitor-ticked');
    const [some] = await Promise.all([visit.waitForEvent('download'), visit.keyboard.press('Control+s')]);
    const picked = Object.keys(unzipSync(fs.readFileSync(await some.path())));
    assert.ok(picked.includes('Notes.md') && !picked.includes('offer.pdf') && picked.some((name) => name.startsWith('Photos/')));
    await visit.keyboard.press('Escape');
    await visit.getByLabel('Show', { exact: true }).selectOption('folder');
    assert.equal(await visit.locator('.files li:visible').count(), 1);
    await visit.locator('.open', { hasText: 'Photos' }).click();
    await visit.getByRole('heading', { name: 'Photos' }).waitFor();
    await visit.keyboard.press('Backspace');
    await visit.getByRole('heading', { name: 'For Anna' }).waitFor();
    assert.deepEqual(refused, []);
  } finally { await guest.close(); }
  // It's marked in the folder, and can be shown alone.
  await row(page, 'Photos').getByRole('img', { name: 'Shared' }).waitFor();
  await menu(page, 'Filter', 'Shared with a link');
  await page.locator('[data-open]').nth(5).waitFor({ state: 'detached' });
  assert.equal(await page.locator('[data-open]').count(), 5);
  await picture('shared-filter');
  // Its own page lists it together with the single files whose link has a limit.
  await fetch(`${s.address}/api/link`, { method: 'PUT', headers: { Authorization: `Bearer ${FULL}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ path: 'server.js', expires: new Date(Date.now() + 86_400_000).toISOString() }) });
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Shared' }).click();
  const list = page.getByRole('region', { name: 'Shared', exact: true });
  const one = list.getByRole('listitem', { name: 'For Anna' });
  await one.getByText('1 time, 2 downloads').waitFor();
  await list.getByRole('listitem', { name: 'server.js' }).waitFor();
  await picture('shared');
  // The password can be copied again later: in the list, in its menu and where it's changed.
  await button(one, 'Copy password of For Anna').click();
  await soon(async () => await copied() === password, 'the password from the list');
  await button(one, 'Copy link of For Anna').click();
  await soon(async () => await copied() === own, 'the link again');
  await menu(page, 'More for For Anna', 'Copy password');
  await soon(async () => await copied() === password, 'the password from the menu');
  await menu(page, 'More for For Anna', 'Change…');
  await page.getByRole('dialog', { name: 'For Anna' }).getByText(password).waitFor();
  await picture('shared-change');
  await page.keyboard.press('Escape');
  await page.getByRole('dialog', { name: 'For Anna' }).waitFor({ state: 'detached' });
  await page.setViewportSize({ width: 480, height: 700 });
  await one.getByText('1 time, 2 downloads').waitFor();
  await fits(page);
  await picture('shared-small');
  await page.setViewportSize({ width: 1280, height: 820 });
  await list.getByRole('radio', { name: 'Ends soon 1' }).click();
  await one.waitFor({ state: 'detached' });
  await list.getByRole('radio', { name: 'All 2' }).click();
  await list.getByRole('searchbox').fill('photos');
  await list.getByRole('listitem', { name: 'server.js' }).waitFor({ state: 'detached' });
  await list.getByRole('searchbox').fill('');
  const act = (label) => menu(page, 'More for For Anna', label);
  await act('Change…');
  const change = page.getByRole('dialog', { name: 'For Anna' });
  await change.getByRole('radio', { name: 'In a month' }).click();
  await change.getByLabel('Ending of the link').fill('');
  await change.getByText('The link you gave away stops working').waitFor();
  await picture('shared-ending');
  await button(change, 'Save').click();
  const again = page.getByRole('dialog', { name: 'Your link is ready' });
  await again.getByText(/\/s\/[\w-]{22}$/).waitFor();
  await button(again, 'Done').click();
  assert.equal((await fetch(own)).status, 404);
  await button(one, 'Copy password of For Anna').click();
  await soon(async () => await copied() === password, 'the password at the new address');
  await act('Turn off');
  await one.getByText('Turned off').waitFor();
  assert.equal((await fetch(own)).status, 404);
  await list.getByRole('checkbox', { name: 'Choose everything' }).check();
  await picture('shared-chosen');
  await button(list, 'Stop sharing').click();
  await button(page.getByRole('alertdialog'), 'Stop sharing').click();
  await page.getByText('Nothing is shared yet').waitFor();
});

inBrowser('a link asks for several folders, each with its own rules, and they are filled like a mailbox', async (page, { open, picture, links }) => {
  const s = await withFiles(links);
  await open(`#/files/${s.id}`);
  await openIt(page, 'Invoices');
  await row(page, '2026-11.pdf').waitFor();
  await menu(page, 'New', 'Ask for files…');
  const form = page.getByRole('dialog', { name: 'Ask for files' });
  await form.getByLabel('Title of the page').fill('Your papers, please');
  // One folder: anything, unless it's said otherwise.
  await button(form, 'What can be sent: Any files').click();
  await button(form, 'Photos').click();
  await form.getByLabel('Largest file, in MB').fill('2,5');
  await button(form, 'What can be sent: Photos, up to 2.5 MB each').waitFor();
  await picture('ask-rules');
  await form.getByRole('radio', { name: 'In several folders' }).click();
  const send = button(form, 'Make the link');
  assert.ok(await send.isDisabled(), 'the first folder has no name yet');
  const at = (name) => form.getByRole('listitem', { name, exact: true });
  await form.getByLabel('Name of the folder').fill('Passport');
  await form.getByLabel('Note for them').fill('Both sides, in colour');
  await button(at('Passport'), 'PDFs').click();
  await button(at('Passport'), 'Photos').click();
  await form.getByLabel('Largest file, in MB').fill('0,1');
  await form.getByLabel('Needed').click();
  await picture('ask-folder');
  await button(form, 'Add a folder').click();
  await form.getByLabel('Name of the folder').fill('passport');
  assert.ok(await send.isDisabled(), 'the same name twice');
  await form.getByLabel('Name of the folder').fill('Drawings');
  await form.getByLabel('Other endings').fill('p/d');
  assert.ok(await send.isDisabled(), 'no ending');
  await form.getByLabel('Other endings').fill('dwg, *.PSD');
  await button(at('Drawings'), /^Drawings/).click();
  await at('Drawings').getByText('.dwg and .psd').waitFor();
  await at('Passport').getByText('Needed. PDFs and photos, up to 102 KB each').waitFor();
  await picture('ask-folders');
  await form.getByRole('radio', { name: 'No', exact: true }).click();
  await send.click();
  const done = page.getByRole('dialog', { name: 'Your link is ready' });
  const link = await done.locator('code').first().innerText();
  assert.ok(s.has('Invoices/Passport') && s.has('Invoices/Drawings'));
  await button(done, 'See everything shared').click();
  const one = page.getByRole('listitem', { name: 'Your papers, please' });
  await one.getByText('Files go to 2 folders in Invoices').waitFor();

  const guest = await browser.newContext({ viewport: { width: 1200, height: 760 }, deviceScaleFactor: 2 });
  try {
    const visit = await guest.newPage();
    const shot = async (name) => { if (process.env.SCREENS) await visit.screenshot({ path: path.join(process.env.SCREENS, `${name}.png`) }); };
    await visit.goto(link);
    assert.ok(!/Invoices|2026-11/.test(await visit.content()), 'where it is and what is there stays unknown');
    const folders = visit.getByRole('navigation', { name: 'Folders' });
    await folders.getByRole('link', { name: 'Passport' }).click();
    const shown = visit.getByRole('region', { name: 'Passport' });
    await shown.getByText('Both sides, in colour').waitFor();
    const file = (name, bytes) => ({ name, mimeType: '', buffer: Buffer.alloc(bytes, 1) });
    await shown.locator('input:not([webkitdirectory])[type=file]').setInputFiles([file('front.pdf', 60_000), file('huge.pdf', 200_000), file('letter.docx', 10)]);
    await button(visit, 'Send 1 file').waitFor();
    await shot('visitor-folders');
    await button(shown, 'Take out huge.pdf').click();
    // Something in the wrong folder is moved, dragged, or taken out and put back.
    await shown.locator('input:not([webkitdirectory])[type=file]').setInputFiles([file('plan.DWG', 10), file('sketch.psd', 10)]);
    await shown.getByLabel('Tick plan.DWG').check();
    await shown.getByLabel('Move to another folder').selectOption('Drawings');
    await button(visit, 'Send 2 files').waitFor();
    await button(visit, 'Undo').click();
    await button(visit, 'Send 1 file').waitFor();
    await shown.getByLabel('Move to another folder').waitFor({ state: 'hidden' });
    for (const name of ['plan.DWG', 'sketch.psd']) await shown.getByRole('listitem').filter({ has: visit.getByLabel(`Name of ${name}`) }).dragTo(folders.getByRole('link', { name: 'Drawings' }));
    await button(visit, 'Send 3 files').waitFor();
    await visit.getByLabel('Search your files').fill('SKETCH');
    await visit.getByLabel('Name of sketch.psd').fill('first idea');
    await visit.getByLabel('Search your files').fill('');
    await visit.keyboard.press('Tab');
    await shown.getByLabel('Tick letter.docx').check();
    await visit.keyboard.press('Delete');
    await visit.getByText('letter.docx taken out').waitFor();
    assert.equal(fs.readdirSync(path.join(s.files, 'Invoices/Passport')).length, 0, 'nothing is sent yet');
    // One that doesn't arrive can be sent again. What did is under Sent.
    await visit.route(/\/put\?name=plan/, (route) => route.abort(), { times: 1 });
    await button(visit, 'Send 3 files').click();
    await button(visit, 'Try again').click();
    await visit.getByRole('heading', { name: '3 files sent' }).waitFor();
    await shot('visitor-folders-sent');
    await folders.getByRole('link', { name: 'Drawings' }).click(); // It stays open, for more
    await visit.getByRole('region', { name: 'Drawings' }).getByText('Choose files').waitFor();
    assert.ok(s.has('Invoices/Drawings/first idea.psd') && !s.has('Invoices/Passport/letter.docx'));
    // A whole folder is one line. What doesn't fit in it stays here, and the rest keeps its place.
    const home = tempDir();
    fs.mkdirSync(path.join(home, 'House', 'Floors'), { recursive: true });
    for (const [name, text] of [['roof.psd', 'roof'], ['Floors/first.dwg', 'first'], ['Floors/list.txt', 'list'], ['Thumbs.db', 'x']]) fs.writeFileSync(path.join(home, 'House', name), text);
    const drawings = visit.getByRole('region', { name: 'Drawings' });
    await drawings.locator('input[webkitdirectory]').setInputFiles(path.join(home, 'House'));
    await drawings.getByText('1 of 3 files can’t be sent').waitFor();
    await visit.getByLabel('Tick House').press('Enter');
    await visit.getByLabel('Name of list.txt').waitFor();
    await shot('visitor-folder-inside');
    await drawings.getByLabel('Sort by').selectOption('name-down');
    assert.deepEqual(await drawings.locator('.mails .inner input[type=text], .mails .inner .naming input').evaluateAll((all) => all.map((one) => one.value)), ['roof', 'list', 'first']);
    await visit.keyboard.press('Control+Enter');
    await folders.getByRole('link', { name: /^Sent/ }).getByText('5').waitFor();
    assert.ok(s.has('Invoices/Drawings/House/roof.psd') && s.has('Invoices/Drawings/House/Floors/first.dwg') && !s.has('Invoices/Drawings/House/Floors/list.txt'));
    assert.ok(s.has('Invoices/Passport/front.pdf') && s.has('Invoices/Drawings/plan.DWG') && !s.has('Invoices/Passport/huge.pdf'));
  } finally { await guest.close(); }

  // Changing it later: a folder keeps its place, and one that's taken out keeps its files.
  await open('#/shared');
  await one.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Change…' }).click();
  const edit = page.getByRole('dialog', { name: 'Your papers, please' });
  await button(edit, 'Don\'t ask for Passport').click();
  await button(edit, 'Save').click();
  await one.getByText('Files go to 1 folder in Invoices').waitFor();
  assert.ok(s.has('Invoices/Passport/front.pdf'));
});

inBrowser('others put files into a folder with a link, without seeing what is in it', async (page, { open, picture, links }) => {
  const s = await withFiles(links);
  await open(`#/files/${s.id}`);
  await openIt(page, 'Invoices');
  await row(page, '2026-11.pdf').waitFor();
  await menu(page, 'New', 'Ask for files…');
  const form = page.getByRole('dialog', { name: 'Ask for files' });
  await form.getByLabel('Title of the page').fill('Your invoices, please');
  const password = await form.getByLabel('Password', { exact: true }).inputValue();
  await picture('ask');
  await button(form, 'Make the link').click();
  const done = page.getByRole('dialog', { name: 'Your link is ready' });
  await done.getByText(password).waitFor();
  const link = await done.locator('code').first().innerText();
  await button(done, 'See everything shared').click();
  const one = page.getByRole('listitem', { name: 'Your invoices, please' });
  await one.getByText('Files go to Invoices').waitFor();
  await one.getByText('Nothing sent yet').waitFor();
  const guest = await browser.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2 });
  try {
    const visit = await guest.newPage();
    const shot = async (name) => { if (process.env.SCREENS) await visit.screenshot({ path: path.join(process.env.SCREENS, `${name}.png`) }); };
    await visit.goto(link);
    assert.ok(!(await visit.content()).includes('Invoices'));
    await visit.getByLabel('Password').fill(password);
    await button(visit, 'Open').click();
    await visit.getByRole('heading', { name: 'Your invoices, please' }).waitFor();
    assert.ok(!(await visit.content()).includes('2026-11.pdf'), 'what is there stays unknown');
    const pdf = (name, buffer) => ({ name, mimeType: 'application/pdf', buffer });
    await visit.locator('.put input:not([webkitdirectory])').setInputFiles([pdf('scan 1.pdf', Buffer.alloc(120_000, 1)), pdf('2026-11.pdf', Buffer.from('another one')), pdf('private.pdf', Buffer.from('not this one')), { name: '.env', mimeType: '', buffer: Buffer.from('A=1') }]);
    // Nothing is sent before they checked it: a name can be changed, and a file taken out.
    await visit.getByRole('heading', { name: 'Check your files' }).waitFor();
    const name = visit.getByLabel('Name of scan 1.pdf');
    await name.fill('a/b');
    await visit.getByText('Leave out').waitFor();
    assert.ok(await button(visit, 'Send 4 files').isDisabled());
    await name.fill('march');
    await visit.getByLabel('Name of .env').waitFor();
    await button(visit, 'Take out private.pdf').click();
    await shot('visitor-checks');
    assert.ok(!s.has('Invoices/march.pdf') && !s.has('Invoices/2026-11(1).pdf'), 'nothing is sent yet');
    // One that doesn't arrive can be sent again.
    await visit.route(/\/put\?name=march/, (route) => route.abort(), { times: 1 });
    await button(visit, 'Send 3 files').click();
    await visit.getByText('It didn’t arrive. Try again').waitFor();
    await button(visit, 'Try again').click();
    await visit.getByRole('heading', { name: '3 files sent' }).waitFor();
    assert.equal(s.text('Invoices/.env'), 'A=1');
    await soon(() => s.has('Invoices/march.pdf') && s.has('Invoices/2026-11(1).pdf'), 'both files');
    assert.equal(fs.statSync(path.join(s.files, 'Invoices/2026-11.pdf')).size, 184_000, 'nothing is replaced');
    assert.ok(!fs.readdirSync(path.join(s.files, 'Invoices')).some((one) => /private|scan/.test(one)));
    await visit.waitForTimeout(1800); // Its blocks have landed
    await shot('visitor-sends');
  } finally { await guest.close(); }
  await page.keyboard.press('F5');
  await one.getByText('3 files, 120 KB').or(one.getByText('3 files, 117 KB')).first().waitFor();
  await page.getByRole('radio', { name: 'Asked for 1' }).click();
  await picture('shared-asked');
  await menu(page, 'More for Your invoices, please', 'Turn off');
  await one.getByText('Turned off').waitFor();
  assert.equal((await fetch(link)).status, 404);
  await menu(page, 'More for Your invoices, please', 'Show the folder');
  await row(page, 'march.pdf').waitFor();
  // A name can begin with a dot, and settings open as text.
  await page.locator('.browser input[type=file]:not([webkitdirectory])').setInputFiles(['.env.local', '.gitignore'].map((n) => ({ name: n, mimeType: '', buffer: Buffer.from('COLOR=blue\n') })));
  for (const n of ['.env', '.env.local', '.gitignore']) await row(page, n).waitFor();
  const home = tempDir();
  fs.mkdirSync(path.join(home, 'Taxes', '2026'), { recursive: true });
  fs.writeFileSync(path.join(home, 'Taxes', '2026', 'form.txt'), 'form');
  const chooser = page.waitForEvent('filechooser');
  await menu(page, 'New', 'Upload a folder');
  await (await chooser).setFiles(path.join(home, 'Taxes'));
  await soon(() => s.has('Invoices/Taxes/2026/form.txt'), 'the folder');
  await picture('files-dot');
  await openIt(page, '.env.local');
  await page.locator('.cm-content').getByText('COLOR=blue').waitFor();
}, { skip: skipReal });

inBrowser('an older version is looked at, downloaded and put back', async (page, { open, picture, links, dataDir }) => {
  const s = await withFiles(links);
  await open(`#/open/${s.id}/Notes.md`);
  for (const text of ['Second. ', 'Third. ']) {
    await page.locator('.cm-content').click();
    await page.keyboard.press('Control+Home');
    await page.keyboard.type(text);
    await button(page, 'Save').click();
    await soon(() => s.text('Notes.md').startsWith(text), 'the save');
    await button(page, 'Save').and(page.locator(':disabled')).waitFor(); // The app has heard that it's there.
  }
  await open(`#/files/${s.id}`);
  await row(page, 'Notes.md').click({ button: 'right' });
  await moreOf(page);
  await page.getByRole('menuitem', { name: 'Older versions…' }).click();
  const old = page.getByRole('dialog', { name: 'Older versions of Notes.md' });
  await old.getByRole('listitem').nth(1).waitFor();
  await picture('versions');
  await old.getByRole('listitem').last().getByRole('button', { name: /^Look at/ }).click();
  const look = page.getByRole('dialog', { name: 'Notes.md', exact: true });
  await look.getByRole('heading', { name: 'Plans' }).waitFor();
  assert.equal(await look.getByText('Second.').count(), 0);
  await page.keyboard.press('Escape');
  await old.getByRole('listitem').last().getByRole('button', { name: /^Download/ }).click();
  await soon(() => fs.existsSync(path.join(dataDir, 'downloads')) && fs.readdirSync(path.join(dataDir, 'downloads')).some((n) => /^Notes \(\d{4}-\d\d-\d\d \d\d\.\d\d\)\.md$/.test(n)), 'the download');
  await old.getByRole('listitem').last().getByRole('button', { name: /^Go back to/ }).click();
  await old.waitFor({ state: 'detached' });
  assert.match(s.text('Notes.md'), /^# Plans/);
}, { skip: skipReal });

inBrowser('documents on a server of your own have a picture of their first page', async (page, { open, picture, links }) => {
  const s = await withFiles(links);
  const paper = await page.context().newPage();
  await paper.setContent('<h1 style="background:#74aaff;padding:80px">Offer</h1><p>For the new kitchen</p>');
  fs.writeFileSync(path.join(s.files, 'offer.pdf'), await paper.pdf());
  await paper.close();
  fs.writeFileSync(path.join(s.files, 'report.docx'), sample('document.docx'));
  fs.writeFileSync(path.join(s.files, 'table.xlsx'), sample('workbook.xlsx'));
  fs.writeFileSync(path.join(s.files, 'broken.pdf'), 'nothing');
  await open(`#/files/${s.id}`);
  await page.getByRole('radio', { name: 'Grid', exact: true }).click();
  const seen = (name) => row(page, name).locator('img[data-thumb]').waitFor({ timeout: 60_000 });
  await seen('offer.pdf');
  for (const name of ['report.docx', 'table.xlsx']) await seen(name);
  await picture('previews');
  assert.equal(await row(page, 'broken.pdf').locator('img[data-thumb]').count(), 0);
  // They're kept, so that LibreOffice isn't started again.
  let started = 0;
  page.on('request', (r) => { if (r.url().includes('/office/')) started++; });
  await page.reload();
  await seen('report.docx');
  assert.equal(started, 0);
  await menu(page, 'More for Home server', 'Remove');
  await button(page.getByRole('alertdialog'), 'Remove').click();
  await page.getByText('Where do you keep your files?').waitFor();
  const left = () => page.evaluate(() => new Promise((r) => { const o = indexedDB.open('devdrop-pictures'); o.onsuccess = () => { const c = o.result.transaction('pictures').objectStore('pictures').count(); c.onsuccess = () => r(c.result); }; }));
  await soon(async () => await left() === 0, 'the pictures to go along');
}, { skip: skipReal });

inBrowser('the details on the right can be dragged wider', async (page, { open, picture, links }) => {
  const s = await withFiles(links);
  await open(`#/files/${s.id}`);
  const details = page.getByRole('complementary', { name: 'Details' });
  const before = (await details.boundingBox()).width;
  const thick = (more) => soon(async () => Math.abs((await details.boundingBox()).width - before - more) < 3, `details that are ${more} wider`);
  const line = page.getByRole('separator', { name: 'Width of the details' });
  const spot = await line.boundingBox();
  await page.mouse.move(spot.x + 6, 400);
  await page.mouse.down();
  await page.mouse.move(spot.x - 54, 400, { steps: 4 });
  await page.mouse.up();
  await thick(60);
  await picture('ui-details');
  await page.reload();
  await thick(60);
  await line.press('ArrowRight');
  await thick(44);
  await line.dblclick();
  await thick(0);
});

inBrowser('PDFs, pictures and sounds open in the app, one after another', async (page, { open, picture, links }) => {
  const s = await withFiles(links);
  const put = (name, body) => fs.writeFileSync(path.join(s.files, 'Photos', name), body);
  const paper = await page.context().newPage();
  await paper.setContent(`<style>body{font:14px sans-serif}section{break-after:page}h1{font-size:34px}</style>${[1, 2, 3, 4, 5].map((n) => `<section><h1>Chapter ${n}</h1><p>The river ran past the old mill.</p>${'<p>Boats came and went all summer, and nobody counted them.</p>'.repeat(12)}<a href="https://example.com/${n}">A link</a></section>`).join('')}`);
  put('b book.pdf', await paper.pdf({ format: 'A4' }));
  await paper.close();
  put('a dot.png', fs.readFileSync(path.join(s.files, 'dot.png')));
  const sound = Buffer.alloc(44 + 16000);
  sound.write('RIFF'); sound.writeUInt32LE(36 + 16000, 4); sound.write('WAVEfmt ', 8); sound.writeUInt32LE(16, 16); sound.writeUInt16LE(1, 20); sound.writeUInt16LE(1, 22); sound.writeUInt32LE(8000, 24); sound.writeUInt32LE(8000, 28); sound.writeUInt16LE(1, 32); sound.writeUInt16LE(8, 34); sound.write('data', 36); sound.writeUInt32LE(16000, 40); sound.fill(128, 44);
  put('c song.wav', sound);
  put('d broken.pdf', 'not a pdf');
  await open(`#/files/${s.id}/Photos`);
  await openIt(page, 'b book.pdf');
  await page.getByText('of 5', { exact: true }).waitFor();
  await page.locator('.textLayer').getByText('Chapter 1').waitFor();
  await page.getByText('2 of 4').waitFor(); // The folder and the picture of nothing that can be opened are left out.
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  // Everything means every page, also those that aren't drawn yet, and nothing around the document.
  await page.locator('h1').click();
  await page.keyboard.press('Control+a');
  assert.match(await page.evaluate(() => window.getSelection().toString().trim()), /^Chapter 1/);
  await page.keyboard.press('Control+c');
  await soon(async () => { const text = await page.evaluate(() => navigator.clipboard.readText()); return /Chapter 1/.test(text) && /Chapter 5/.test(text); }, 'the text of all pages');
  // Search goes through every page.
  await page.keyboard.press('Control+f');
  await page.keyboard.type('chapter 4');
  await page.getByText('1 of 1', { exact: true }).waitFor();
  await soon(async () => await page.getByLabel('Page', { exact: true }).inputValue() === '4', 'the page with the word');
  await page.locator('.textLayer .highlight').waitFor();
  await picture('view-pdf');
  await page.getByRole('searchbox').fill('river');
  await page.getByText(/of 5$/).nth(1).waitFor();
  await page.getByRole('navigation', { name: 'Pages' }).getByRole('button', { name: 'Page 2' }).click();
  await soon(async () => await page.getByLabel('Page', { exact: true }).inputValue() === '2', 'page 2');
  const zoom = () => page.getByRole('toolbar').getByText(/%$/).textContent();
  const before = await zoom();
  await button(page, 'Zoom in').click();
  await soon(async () => await zoom() !== before, 'the zoom');
  // The arrows go to the next file.
  await page.getByRole('document', { name: 'b book.pdf' }).focus();
  await page.keyboard.press('ArrowRight');
  const song = page.locator('audio');
  await soon(() => song.evaluate((el) => el.duration === 2).catch(() => false), 'the sound');
  await picture('view-sound');
  await page.keyboard.press('Control+ArrowLeft');
  await page.getByRole('heading', { name: 'b book.pdf' }).waitFor();
  await page.keyboard.press('Control+ArrowRight');
  await song.waitFor();
  await button(page, 'Next file').click();
  await page.getByText('This PDF can\'t be opened here').waitFor();
  await page.keyboard.press('Escape');
  await openIt(page, 'a dot.png');
  await page.getByRole('img', { name: 'a dot.png' }).waitFor();
  await page.getByText('1 × 1').waitFor();
  await button(page, 'Zoom in').click();
  await page.keyboard.press('ArrowRight');
  await page.getByRole('heading', { name: 'b book.pdf' }).waitFor();
}, { skip: skipReal });

/** What another program finds in a PDF: the text of each page, and what was put on it. */
async function lookInside(file) {
  const { getDocument } = await import('../../ui/node_modules/pdfjs-dist/legacy/build/pdf.mjs');
  const task = getDocument({ data: new Uint8Array(fs.readFileSync(file)), verbosity: 0 });
  const doc = await task.promise;
  const found = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const one = await doc.getPage(n);
    const marks = await one.getAnnotations();
    found.push({ text: (await one.getTextContent()).items.map((i) => i.str).join(' '), marks: marks.map((m) => m.subtype).sort(), said: marks.map((m) => m.contentsObj?.str).filter(Boolean), values: marks.map((m) => m.fieldValue).filter(Boolean) });
  }
  await task.destroy();
  return found;
}
/** A page with one box to fill in. */
const FORM = () => { const parts = ['<</Type/Catalog/Pages 2 0 R/AcroForm<</Fields[4 0 R]/DR<</Font<</F 5 0 R>>>>/DA(/F 12 Tf 0 g)>>>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 400 300]/Annots[4 0 R]/Resources<</Font<</F 5 0 R>>>>>>', '<</Type/Annot/Subtype/Widget/FT/Tx/T(name)/Rect[50 200 250 224]/F 4/P 3 0 R/DA(/F 12 Tf 0 g)>>', '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>']; let text = '%PDF-1.7\n'; const places = parts.map((x, i) => { const at = text.length; text += `${i + 1} 0 obj\n${x}\nendobj\n`; return at; }); const at = text.length; return `${text}xref\n0 6\n0000000000 65535 f \n${places.map((x) => `${String(x).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${at}\n%%EOF`; };

inBrowser('the arrow keys skip in a video, and don\'t open the next file', async (page, { open, picture, links }) => {
  const s = await withFiles(links);
  fs.writeFileSync(path.join(s.files, 'Photos/a film.webm'), sample('film.webm')); // 20 seconds.
  fs.copyFileSync(path.join(s.files, 'dot.png'), path.join(s.files, 'Photos/b dot.png'));
  await open(`#/files/${s.id}/Photos`);
  const video = page.locator('video');
  const at = () => video.evaluate((v) => v.currentTime);
  const stopped = async () => { await soon(() => video.evaluate((v) => v.readyState >= 2 && !v.paused), 'the film'); await page.keyboard.press('Space'); await soon(() => video.evaluate((v) => v.paused), 'the film to stop'); };
  const skips = async () => {
    await stopped();
    await video.evaluate((v) => { v.currentTime = 8; });
    await page.keyboard.press('ArrowRight');
    await soon(async () => await at() === 13, 'five seconds forward');
    await page.getByText('+5 s, 0:13').waitFor();
    // With the player itself chosen, it's still five seconds, and only once.
    await video.focus();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await soon(async () => await at() === 3, 'ten seconds back');
    await page.keyboard.press('ArrowLeft');
    await soon(async () => await at() === 0, 'the start');
    await video.evaluate((v) => { v.currentTime = 18; });
    await page.keyboard.press('ArrowRight');
    await soon(async () => await at() >= 19.9, 'the end');
    await page.keyboard.press('ArrowDown');
    assert.equal(await video.evaluate((v) => v.volume), 0.9);
    await page.keyboard.press('m');
    assert.equal(await video.evaluate((v) => v.muted), true);
  };
  await openIt(page, 'a film.webm');
  await skips();
  await page.getByRole('heading', { name: 'a film.webm' }).waitFor();
  await video.evaluate((v) => { v.currentTime = 8; });
  await page.keyboard.press('ArrowRight');
  await page.getByText('+5 s, 0:13').waitFor();
  await picture('view-film');
  await page.keyboard.press('Control+ArrowRight');
  await page.getByRole('heading', { name: 'b dot.png' }).waitFor();
  // On a picture the arrows alone still go to the file next to it.
  await page.keyboard.press('ArrowLeft');
  await page.getByRole('heading', { name: 'a film.webm' }).waitFor();
  await page.keyboard.press('Escape');
  // The same in the preview.
  await button(page, 'Preview a film.webm').click();
  await page.getByRole('dialog', { name: 'a film.webm' }).waitFor();
  await skips();
  await page.keyboard.press('Control+ArrowRight');
  await page.getByRole('dialog', { name: 'b dot.png' }).waitFor();
}, { skip: skipReal });

inBrowser('a PDF is marked, signed, filled in and put in another order', async (page, { open, picture, links }) => {
  const s = await withFiles(links);
  const file = (name) => path.join(s.files, 'Photos', name);
  const paper = await page.context().newPage();
  const print = async (names) => { await paper.setContent(`<style>body{font:16px sans-serif}section{break-after:page}</style>${names.map((n) => `<section><h1>${n}</h1><p>The river ran past the old mill.</p></section>`).join('')}`); return paper.pdf({ format: 'A5' }); };
  fs.writeFileSync(file('contract.pdf'), await print(['One', 'Two', 'Three']));
  fs.writeFileSync(file('extra.pdf'), await print(['Extra']));
  fs.writeFileSync(file('form.pdf'), FORM());
  await paper.setContent('<body style="margin:0;background:#0a7;color:white;font:700 48px sans-serif;display:grid;place-items:center;height:120px;width:240px">LOGO');
  const logo = await paper.screenshot({ clip: { x: 0, y: 0, width: 240, height: 120 } });
  await paper.close();
  await open(`#/open/${s.id}/Photos/contract.pdf`);
  const line = page.locator('.textLayer').first().getByText('The river ran past');
  await line.waitFor();
  const { x, y, width, height } = await line.boundingBox();
  const drag = async (...points) => { await page.mouse.move(...points[0]); await page.mouse.down(); for (const p of points.slice(1)) await page.mouse.move(...p, { steps: 5 }); await page.mouse.up(); };
  // A comment on some words.
  await drag([x + 2, y + height / 2], [x + width / 2, y + height / 2]);
  await button(page.getByRole('toolbar', { name: 'Editing' }), 'Comment').click();
  await page.getByRole('dialog').getByRole('textbox').fill('Which river?');
  await button(page.getByRole('dialog'), 'Save comment').click();
  await page.getByText('Not saved yet').waitFor();
  await button(page, 'Text').click();
  await page.mouse.click(x + 20, y + 120);
  // The box puts the cursor in itself once it's drawn. Nobody types faster than that.
  await page.locator('.freeTextEditor .internal:focus').waitFor();
  await page.keyboard.type('Checked', { delay: 30 });
  await button(page, 'Draw').click();
  await drag([x + 20, y + 200], [x + 90, y + 240], [x + 160, y + 200]);
  await page.locator('input[type=file][accept*="image/png"]').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: logo });
  await page.locator('.stampEditor canvas').waitFor();
  await button(page, 'Sign').click();
  const pad = await page.getByRole('img', { name: 'Draw your signature here' }).boundingBox();
  await drag([pad.x + 80, pad.y + 110], [pad.x + 130, pad.y + 40], [pad.x + 170, pad.y + 130], [pad.x + 240, pad.y + 60], [pad.x + 330, pad.y + 110]);
  await picture('edit-sign');
  await button(page.getByRole('dialog'), 'Add').click();
  await page.locator('.signatureEditor').waitFor();
  const signed = await page.locator('.signatureEditor').boundingBox();
  await drag([signed.x + signed.width / 2, signed.y + signed.height / 2], [signed.x + signed.width / 2 - 60, signed.y + signed.height / 2 + 230]);
  await picture('edit-pdf');
  await button(page, 'Save').click();
  await page.getByRole('status').getByText('Saved', { exact: true }).first().waitFor();
  const [first] = await lookInside(file('contract.pdf'));
  assert.deepEqual(first.marks.filter((m) => m !== 'Popup'), ['FreeText', 'Highlight', 'Ink', 'Stamp', 'Stamp']);
  assert.ok(first.said.includes('Which river?') && first.said.includes('Checked'), String(first.said));
  // The pages: another one is added, one is moved and one is deleted.
  const small = page.getByRole('navigation', { name: 'Pages' });
  const titles = async () => (await lookInside(file('contract.pdf'))).map((p) => p.text.split(' ')[0]);
  await button(small, 'Page 1').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Add pages after it…' }).click();
  await page.getByRole('dialog').getByText('extra.pdf').click();
  await button(page.getByRole('dialog'), 'Add pages').click();
  await page.getByText('of 4', { exact: true }).waitFor();
  await page.locator('.page[data-page-number="2"] .textLayer').getByText('Extra').waitFor();
  // By hand: dragTo scrolls between the press and the first move, and so picks up another page.
  await button(small, 'Page 4').hover();
  await page.mouse.down();
  const from = await button(small, 'Page 4').boundingBox();
  await page.mouse.move(from.x + from.width / 2 + 12, from.y + from.height / 2, { steps: 4 });
  await button(small, 'Page 1').scrollIntoViewIfNeeded();
  const to = await button(small, 'Page 1').boundingBox();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 6 });
  await page.mouse.up();
  await page.locator('.page[data-page-number="1"] .textLayer').getByText('Three').waitFor();
  await small.locator('[aria-current]').getByText('1', { exact: true }).waitFor();
  await button(small, 'Page 4').click({ button: 'right' });
  await picture('edit-pages');
  await page.getByRole('menuitem', { name: 'Delete page' }).click();
  await page.getByText('of 3', { exact: true }).waitFor();
  await button(page, 'Save').click();
  await soon(async () => String(await titles()) === 'Three,One,Extra', 'the new order');
  assert.ok((await lookInside(file('contract.pdf')))[1].said.includes('Which river?'), 'what was marked goes along');
  await button(page, 'Undo').click();
  await page.getByText('of 4', { exact: true }).waitFor();
  await button(page, 'Save').click();
  await soon(async () => String(await titles()) === 'Three,One,Extra,Two', 'the page that came back');
  await page.keyboard.press('Escape');
  await openIt(page, 'form.pdf');
  await page.locator('.annotationLayer input').fill('Asha');
  await button(page, 'Save').click();
  await soon(async () => (await lookInside(file('form.pdf')))[0].values.includes('Asha'), 'the form');
}, { skip: skipReal });

/** The parts of a Word or Excel file, as text. */
const partsOf = (bytes) => Object.fromEntries(Object.entries(unzipSync(new Uint8Array(bytes))).map(([name, data]) => [name, strFromU8(data)]));
const sample = (name) => fs.readFileSync(path.join(import.meta.dirname, 'files', name));
const elements = (xml) => { const counts = {}; for (const [, name] of xml.matchAll(/<([\w:]+)/g)) counts[name] = (counts[name] ?? 0) + 1; return counts; };

inBrowser('a workbook keeps everything that the editor doesn\'t know', async (page, { open, picture, links }) => {
  const s = await withFiles(links);
  const file = path.join(s.files, 'workbook.xlsx');
  fs.writeFileSync(file, sample('workbook.xlsx'));
  const before = partsOf(sample('workbook.xlsx'));
  await open(`#/open/${s.id}/workbook.xlsx`);
  await page.getByText(/This workbook has charts, pictures and comments/).waitFor();
  const { x, y } = await page.locator('canvas').first().boundingBox();
  const cell = (column, row) => page.mouse.click(x + [115, 244, 334, 424][column], y + 68 + (row - 2) * 25);
  await cell(1, 2);
  await page.keyboard.type('99');
  await page.keyboard.press('Enter');
  await cell(0, 3);
  await page.keyboard.type('<Feb> & more');
  await page.keyboard.press('Enter');
  await cell(0, 4);
  await page.keyboard.press('Control+b');
  await cell(3, 9);
  await page.keyboard.type('=B2*2'); // Not confirmed with Enter, but it still counts.
  await picture('editor-sheet');
  await button(page, 'Save').click();
  await page.getByRole('status').getByText('Saved', { exact: true }).first().waitFor();
  const after = partsOf(fs.readFileSync(file)), sheet = after['xl/worksheets/sheet1.xml'];
  assert.match(sheet, /<c r="B2"><v>99<\/v><\/c>/);
  assert.match(sheet, /<f>B2\*C2<\/f><v>247.5<\/v>/);
  assert.match(sheet, /&lt;Feb&gt; &amp; more/);
  assert.match(sheet, /<f>B2\*2<\/f><v>198<\/v>/);
  for (const kept of ['<dataValidation ', '<autoFilter ', '<drawing ', '<legacyDrawing ', '<headerFooter>', '<cfRule ']) assert.ok(sheet.includes(kept), kept);
  const changed = Object.keys({ ...before, ...after }).filter((n) => before[n] !== after[n]).sort();
  assert.deepEqual(changed.filter((n) => !['xl/styles.xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml'].includes(n)), []);
  // A new row moves what the chart and the comments point at. Then it's never saved over the original.
  const saved = fs.readFileSync(file);
  await page.mouse.click(x + 15, y + 68, { button: 'right' });
  await page.getByText('Insert 1 row(s) above').click();
  await button(page, 'Save').click();
  await page.getByRole('dialog').getByText(/It has charts, pictures/).waitFor();
  assert.deepEqual(fs.readFileSync(file), saved);
  await button(page.getByRole('dialog'), 'Save a copy').click();
  await page.getByRole('heading', { name: 'workbook (mine).xlsx' }).waitFor();
  assert.deepEqual(fs.readFileSync(file), saved);
}, { skip: skipReal });

inBrowser('a document keeps everything that the editor doesn\'t know', async (page, { open, picture, links }) => {
  const s = await withFiles(links);
  const file = path.join(s.files, 'document.docx');
  fs.writeFileSync(file, sample('document.docx'));
  const before = partsOf(sample('document.docx'));
  await open(`#/open/${s.id}/document.docx`);
  await page.getByText('Opening…').waitFor({ state: 'hidden' });
  const line = page.getByText('Plain,');
  await line.first().waitFor({ state: 'attached' });
  // The editor keeps a second copy of the text out of sight.
  for (const one of await line.all()) { const box = await one.boundingBox(); if (box && box.x > 0 && box.y > 100 && box.y < 800) { await page.mouse.click(box.x + 4, box.y + 8); break; } }
  await page.keyboard.press('Home');
  await page.keyboard.type('Typed. ');
  await page.getByText('Not saved yet').waitFor();
  await picture('editor-word');
  await button(page, 'Save').click();
  await page.getByRole('status').getByText('Saved', { exact: true }).first().waitFor();
  const after = partsOf(fs.readFileSync(file));
  assert.match(after['word/document.xml'].replace(/<[^>]+>/g, ''), /Typed\. Plain, bold and red/);
  assert.deepEqual(elements(after['word/document.xml']), elements(before['word/document.xml']));
  assert.deepEqual(Object.keys({ ...before, ...after }).filter((n) => before[n] !== after[n]), ['word/document.xml']);
}, { skip: skipReal });

inBrowser('new Word and Excel files open, and damaged ones are explained', async (page, { open, links, picture }) => {
  const s = await withFiles(links);
  for (const [name, typed, sort] of [['letter.docx', 'letter', 'Word document'], ['list.xlsx', 'list.xlsx', 'Excel workbook']]) {
    await open('#/files');
    await button(page, 'New').click();
    await picture('files-new');
    await page.getByRole('menuitem', { name: sort }).click();
    await page.getByRole('dialog').getByLabel('Name').fill(typed);
    await page.getByRole('dialog').getByText(`Saved as ${name}`).waitFor();
    await button(page.getByRole('dialog'), 'Make').click();
    await soon(() => s.has(name) && fs.statSync(path.join(s.files, name)).size > 500, name);
    await open(`#/open/${s.id}/${name}`);
    await page.reload();
    await page.getByText('Opening…').first().waitFor({ state: 'hidden' });
    await page.getByRole('heading', { name }).waitFor();
    assert.equal(await page.getByText(/can't be opened here/).count(), 0);
  }
  for (const [name, text] of [['budget.xlsx', /This workbook can't be opened here/], ['broken.docx', /This document can't be opened here/]]) {
    fs.writeFileSync(path.join(s.files, name), 'PK\x03\x04 but nothing after it');
    await open(`#/open/${s.id}/${name}`);
    await page.reload();
    await page.getByText(text).waitFor();
  }
}, { skip: skipReal });

/** Stands in for the page of Google or Microsoft: it says yes for `user`, or no. */
const consent = (page, user, more) => page.context().route(/^https:\/\/(accounts\.google|login\.microsoftonline)\.com\//, async (route) => { const { back, host } = await allow(route.request().url(), user(), more?.()); await route.fulfill({ status: 302, headers: { Location: back.replace(new URL(back).host, host) } }); });

inBrowser('Google Drive and OneDrive are signed in to in the browser, and used like a server', async (page, { open, picture, links, dataDir }) => {
  begin();
  let [who, more] = ['me@example.com', { error: 'access_denied' }];
  // Somebody closes the tab when it says so. With it in front, this page would hardly move.
  page.on('popup', (tab) => tab.waitForSelector('h1').then(() => tab.close()).catch(() => {}));
  await consent(page, () => who, () => more);
  await open();
  await page.getByRole('button', { name: /^Google Drive/ }).and(page.locator(':enabled')).waitFor();
  await picture('clouds-first');
  await page.getByRole('button', { name: /^Google Drive/ }).click();
  // It goes to the sign-in right away.
  let form = page.getByRole('dialog', { name: 'Connect Google Drive' });
  await form.getByText('Google Drive wasn\'t connected').waitFor();
  more = undefined;
  await button(form, 'Sign in with Google').click();
  await form.waitFor({ state: 'hidden' });
  await page.getByText('This folder is empty').waitFor(); // It goes straight to the files.
  who = 'me@outlook.example';
  await menu(page, 'Add', 'New connection');
  form = page.getByRole('dialog', { name: 'New connection' });
  await form.getByRole('radio', { name: /OneDrive/ }).waitFor();
  await picture('clouds-new-connection');
  await form.getByText('OneDrive', { exact: true }).click();
  await button(form, 'Name and group (optional)').click();
  await form.getByLabel('Name', { exact: true }).fill('School');
  await button(form, 'Sign in with Microsoft').click();
  await form.waitFor({ state: 'hidden' });
  await page.getByRole('link', { name: 'School' }).and(page.locator('[aria-current=page]')).waitFor();

  const files = fs.readFileSync(path.join(import.meta.dirname, 'files', 'document.docx'));
  const folder = put('me@example.com', { name: 'Holiday', folder: true });
  put('me@example.com', { name: 'Budget 2027', type: 'application/vnd.google-apps.spreadsheet' });
  put('me@example.com', { name: 'Letter.docx', body: files });
  put('me@example.com', { name: 'notes.txt', body: 'Tickets are booked' });
  await page.getByRole('navigation', { name: 'Places' }).getByRole('link', { name: 'me@example.com' }).click();
  await page.getByText('Budget 2027').waitFor();
  await picture('clouds-files');
  // Something held above a folder says where it would go.
  const hold = (type) => page.locator('li', { hasText: 'Holiday' }).last().evaluate((el, kind) => { const data = new DataTransfer(); data.items.add(new File(['x'], 'x.txt')); el.dispatchEvent(new DragEvent(kind, { bubbles: true, cancelable: true, dataTransfer: data })); }, type);
  await hold('dragover');
  await page.getByText('Drop to upload to Holiday').waitFor();
  await picture('clouds-drop');
  await hold('dragleave');
  await page.getByText('Drop to upload to').waitFor({ state: 'hidden' });
  await page.getByText('Budget 2027').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Open in Google Drive' }).waitFor();
  await page.getByRole('menuitem', { name: 'Download as XLSX' }).click();
  await page.waitForFunction(() => document.body.innerText.includes('1 file done'));
  assert.ok(fs.existsSync(path.join(dataDir, 'downloads', 'Budget 2027.xlsx')));
  // One of Google's own documents is shown as a PDF.
  now.pdf = await page.context().newPage().then(async (p) => { await p.setContent('<h1>Budget 2027</h1><p>Rent, food and travel</p>'); const pdf = await p.pdf(); await p.close(); return pdf; });
  await openIt(page, 'Budget 2027');
  await page.locator('.textLayer').getByText('Rent, food and travel').waitFor();
  await page.getByRole('link', { name: 'Edit in Google Drive' }).waitFor();
  await picture('view-google');
  await page.keyboard.press('Escape');
  // Editing.
  await openIt(page, 'notes.txt');
  await page.locator('.cm-content').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(', and paid');
  await button(page, 'Save').click();
  await page.getByText('Saved', { exact: true }).first().waitFor();
  const [google, onedrive] = links.list();
  const list = await links.use(google.id, (kind, to) => kind.list(to, ''));
  assert.equal(list.items.find((i) => i.name === 'notes.txt').bytes, 'Tickets are booked, and paid'.length);
  // Trash, and moving into a folder.
  await open(`#/files/${google.id}`);
  await row(page, 'notes.txt').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page.getByText('You can get it back from the trash of Google Drive.').waitFor();
  await button(page.getByRole('alertdialog'), 'Delete').click();
  await page.getByRole('alertdialog').waitFor({ state: 'hidden' });
  await page.getByText('notes.txt').waitFor({ state: 'hidden' });
  await picture('clouds-undo');
  await button(page, 'Undo').click();
  await page.locator('[data-open]', { hasText: 'notes.txt' }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await button(page.getByRole('alertdialog'), 'Delete').click();
  await page.getByRole('alertdialog').waitFor({ state: 'hidden' });
  await page.getByRole('link', { name: 'Trash' }).click();
  await button(page, 'Put back notes.txt').waitFor();
  assert.ok(!(await page.content()).includes('1970'));
  await picture('clouds-trash');
  assert.ok(folder.id);
  // OneDrive has its bin on the web, and no list of computers.
  await open(`#/files/${onedrive.id}`);
  await page.getByText('This folder is empty').waitFor();
  assert.equal(await page.getByRole('link', { name: /Recycle bin/ }).getAttribute('href'), 'https://onedrive.live.com/');
  await page.getByRole('navigation', { name: 'Places' }).getByRole('button', { name: /^More for / }).last().click();
  await page.getByRole('menuitem', { name: 'Details' }).waitFor();
  assert.equal(await page.getByRole('menuitem', { name: 'Connected computers' }).count(), 0);
  await page.keyboard.press('Escape');
  // The access was taken away.
  now.access.clear(); now.refresh.clear();
  await open(`#/files/${google.id}`);
  await page.reload();
  who = 'me@example.com';
  await button(page, 'Sign in to me@example.com').click();
  await picture('clouds-sign-in-again');
  await button(page.getByRole('dialog'), 'Sign in with Google').click();
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
  await row(page, 'Letter.docx').waitFor();
});

inBrowser('a sign-in can be cancelled, and the page opened again', async (page, { open, picture }) => {
  begin();
  let opened = 0;
  await page.context().route(/^https:\/\/accounts\.google\.com\//, (route) => { opened++; return route.fulfill({ body: 'Google', contentType: 'text/html' }); });
  await open();
  await page.getByRole('button', { name: /^Google Drive/ }).click();
  const form = page.getByRole('dialog', { name: 'Connect Google Drive' });
  await form.getByText('Finish in your browser').waitFor();
  await picture('clouds-waiting');
  await button(form, 'Open the page again').click();
  for (let n = 0; opened < 2 && n < 100; n++) await page.waitForTimeout(50);
  assert.equal(opened, 2);
  await button(form, 'Cancel').click();
  await form.waitFor({ state: 'hidden' });
  await page.getByText('Where do you keep your files?').waitFor();
});

// The smallest window that Windows allows, and a large one. `picture` looks whether the title and the buttons are in view.
for (const [name, width, height] of [['small', 720, 520], ['large', 1920, 1080]]) inBrowser(`windows fit in a ${name} window, with their buttons in view`, async (page, { open, picture, links }) => {
  const s = await withFiles(links);
  const long = `${'Quarterly statement of accounts for the whole family, final and signed '.repeat(2)}2026.pdf`;
  fs.writeFileSync(path.join(s.files, long), 'x');
  await open(`#/files/${s.id}`);
  const close = () => button(page.getByRole('dialog'), 'Go back').click();
  for (const [what, as] of [['Rename', 'rename'], ['Move to…', 'move'], ['Delete', 'delete']]) {
    await menu(page, `More for ${long}`, what);
    await page.getByRole(what === 'Delete' ? 'alertdialog' : 'dialog').waitFor();
    await picture(`${name}-window-${as}`);
    await (what === 'Delete' ? button(page.getByRole('alertdialog'), 'Go back').click() : close());
  }
  await openIt(page, 'Invoices');
  await menu(page, 'New', 'Ask for files…');
  await page.getByRole('radio', { name: 'In several folders' }).click();
  await picture(`${name}-window-ask`);
  await close();
  await menu(page, 'Add', 'New connection');
  await page.getByRole('dialog', { name: 'New connection' }).waitFor();
  await picture(`${name}-window-connection`);
  await close();
}, { width, height });

inBrowser('every way to set up a server is explained', async (page, { open, picture }) => {
  await open();
  await page.getByRole('button', { name: /^Your own server/ }).click();
  const form = page.getByRole('dialog', { name: 'Connect your own server' });
  await form.getByRole('radio', { name: 'Server in use' }).click();
  await form.getByText(/^curl .*install\.sh \| sudo bash -s -- --port 8443$/).waitFor();
  await picture('server-setup-port');
  await form.getByRole('radio', { name: 'Pterodactyl' }).click();
  assert.match(await form.getByRole('link', { name: /^DevDrop egg/ }).getAttribute('href'), /egg-devdrop\.json$/);
  await picture('server-setup-panel');
});

inBrowser('a server with its own certificate is connected with its link', async (page, { open, picture }) => {
  const s = await ownServer();
  await open();
  await page.getByRole('button', { name: /^Your own server/ }).click();
  const form = page.getByRole('dialog', { name: 'Connect your own server' });
  await form.getByLabel('Connection link').fill(s.link());
  await button(form, 'Connect').click();
  await form.waitFor({ state: 'hidden' });
  await page.getByText('This folder is empty').waitFor();
  await picture('server-own-certificate');
}, { skip: skipReal });

const OTHERS = { 'letter.doc': 'Plan for the house', 'letter.odt': 'Plan for the house', 'letter.rtf': 'Plan for the house', 'slides.ppt': 'House plan', 'slides.pptx': 'House plan', 'slides.odp': 'House plan', 'list.xls': 'Item 7', 'list.ods': 'Item 7' };
inBrowser('documents of other programs are shown as pages, and get a copy that can be edited', async (page, { open, picture, links }) => {
  const s = await withFiles(links);
  const files = path.join(import.meta.dirname, 'files');
  for (const name of Object.keys(OTHERS)) fs.copyFileSync(path.join(files, name), path.join(s.files, name));
  // The name says that it's a new one, but it isn't. The editor doesn't take it, so it's only read.
  fs.copyFileSync(path.join(files, 'letter.doc'), path.join(s.files, 'renamed.docx'));
  fs.writeFileSync(path.join(s.files, 'half.doc'), fs.readFileSync(path.join(files, 'letter.doc')).subarray(0, 6000));
  fs.writeFileSync(path.join(s.files, 'half.odt'), fs.readFileSync(path.join(files, 'letter.odt')).subarray(0, 9000));
  fs.writeFileSync(path.join(s.files, 'nonsense.ppt'), Buffer.alloc(3000, 7));
  fs.writeFileSync(path.join(s.files, 'empty.odt'), '');
  const shows = (text) => page.locator('.textLayer').getByText(text).first().waitFor({ timeout: 45_000 });
  await open('#/files');
  await button(page, 'Preview letter.doc').click();
  await shows('Plan for the house');
  await picture('ui-preview-old-word');
  await page.keyboard.press('Escape');
  for (const [name, text] of [...Object.entries(OTHERS), ['renamed.docx', 'Plan for the house']]) {
    await open('#/files');
    await page.locator(`[data-open="${name}"]`).click();
    await page.getByRole('heading', { name, exact: true }).waitFor();
    await shows(text);
    await picture(`pages-${name}`);
  }
  for (const name of ['half.doc', 'half.odt', 'nonsense.ppt', 'empty.odt']) {
    await open('#/files');
    await openIt(page, name);
    await page.getByRole('heading', { name, exact: true }).waitFor();
    await page.getByText('This document can\'t be shown here').waitFor({ timeout: 45_000 });
    await picture(`pages-${name}`);
  }
  for (const [name, copy] of [['letter.doc', 'letter.docx'], ['list.xls', 'list.xlsx']]) {
    await open('#/files');
    await page.locator(`[data-open="${name}"]`).click();
    await button(page, 'Edit a copy').click();
    await page.getByRole('heading', { name: copy, exact: true }).waitFor({ timeout: 45_000 });
    await button(page, 'Save').waitFor();
    assert.equal(fs.readFileSync(path.join(s.files, copy)).subarray(0, 2).toString(), 'PK');
    assert.ok(s.has(name));
  }
});
