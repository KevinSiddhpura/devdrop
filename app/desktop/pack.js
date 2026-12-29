// Makes the Windows app: a folder with DevDrop.exe that needs nothing else, and a .zip of it for a release.
// Run "npm run ui:build" and "npm run desktop:install" first. It works on Windows only, because Windows makes the .zip.
import { flipFuses, FuseV1Options, FuseVersion } from '@electron/fuses';
import { packager } from '@electron/packager';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { officeFile, PARTS as OFFICE } from '../src/office/files.js';
import { PARTS } from '../src/update/install.js';

const root = path.join(import.meta.dirname, '..');
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const { version, desktop, engines } = read(path.join(root, 'package.json'));
const electron = read(path.join(import.meta.dirname, 'node_modules', 'electron', 'package.json')).version;
const stop = (text) => { console.error(text); process.exit(1); };
const shell = Number(/^const SHELL = (\d+);/m.exec(fs.readFileSync(path.join(import.meta.dirname, 'main.js'), 'utf8'))?.[1]);
if (process.platform !== 'win32') stop('The Windows app can only be packed on Windows.');
if (!(shell >= desktop)) stop(`desktop/main.js is number ${shell}, but package.json asks for ${desktop}. It can't ask for a newer one than this.`);

const out = path.resolve(process.argv[2] ?? path.join(root, 'release'));
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'devdrop-pack-'));
try {
  // The part around the server. It has its own copy of what installs updates, because those replace the other one.
  const source = path.join(temp, 'shell');
  for (const name of ['desktop/main.js', 'desktop/capture.js', 'desktop/overlay.html', 'desktop/overlay.js', 'desktop/overlay-preload.cjs', 'desktop/pin.html', 'desktop/pin.js', 'desktop/recorder.html', 'desktop/recorder.js', 'desktop/icon.ico', 'src/update/install.js', 'src/update/supervise.js']) fs.cpSync(path.join(root, name), path.join(source, name));
  fs.writeFileSync(path.join(source, 'package.json'), JSON.stringify({ name: 'devdrop-app', productName: 'DevDrop', version, type: 'module', main: 'desktop/main.js' }, null, 2));
  const [made] = await packager({
    dir: source, out: temp, name: 'DevDrop', platform: 'win32', arch: 'x64', electronVersion: electron, icon: path.join(import.meta.dirname, 'icon.ico'), asar: false, prune: false, quiet: true,
    appVersion: version, appCopyright: 'MIT License', win32metadata: { CompanyName: 'Kevin Siddhpura', FileDescription: 'DevDrop', ProductName: 'DevDrop', InternalName: 'DevDrop', OriginalFilename: 'DevDrop.exe' },
  });
  // The app is in English, so the other languages of the browser engine only take up space.
  for (const name of fs.readdirSync(path.join(made, 'locales'))) if (name !== 'en-US.pak') fs.rmSync(path.join(made, 'locales', name));
  // Nobody can make DevDrop.exe run other code through the environment or a debugger. It still has to run as Node.js, for the server.
  await flipFuses(path.join(made, 'DevDrop.exe'), { version: FuseVersion.V1, [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false, [FuseV1Options.EnableNodeCliInspectArguments]: false, [FuseV1Options.EnableCookieEncryption]: true });
  // The server and the page, which updates replace.
  for (const name of PARTS) fs.cpSync(path.join(root, name), path.join(made, 'app', name), { recursive: true });
  // What opens other documents. Updates leave it alone, because it's larger than everything else.
  fs.mkdirSync(path.join(made, 'app', 'office'));
  for (const name of OFFICE) fs.copyFileSync(officeFile(name) ?? stop('Run "npm run ui:install" first.'), path.join(made, 'app', 'office', name));

  const folder = path.join(out, 'DevDrop');
  for (const name of ['data', path.join('app', 'data')]) {
    if (fs.existsSync(path.join(made, name))) stop(`Somebody's own files must never be packed: ${name}`);
    // A folder that was tried out may hold somebody's own things by now.
    if (fs.existsSync(path.join(folder, name))) stop(`${path.join(folder, name)} exists, so that folder has been used. Move it somewhere else first.`);
  }
  fs.rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  fs.mkdirSync(out, { recursive: true });
  fs.cpSync(made, folder, { recursive: true });

  const file = path.join(out, `DevDrop-${version}-windows.zip`);
  fs.rmSync(file, { force: true });
  const tar = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');
  if (spawnSync(tar, ['-a', '-c', '-f', file, '-C', out, 'DevDrop'], { stdio: 'inherit' }).status !== 0) stop('The .zip couldn\'t be made.');
  console.log(`${file}\n${(fs.statSync(file).size / 1e6).toFixed(1)} MB, sha256 ${createHash('sha256').update(fs.readFileSync(file)).digest('hex')}\nElectron ${electron}, and the server needs Node.js ${engines.node}`);
} finally { fs.rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
