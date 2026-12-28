// Packs an update for a release and signs it. Run "npm run ui:build" first. The private key is in DEVDROP_RELEASE_KEY.
import { createHash, createPrivateKey } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pack } from '../src/update/archive.js';
import { PARTS } from '../src/update/install.js';
import { allNews } from '../src/update/news.js';
import { PUBLIC_KEY, signedBy, signUpdate } from '../src/update/signature.js';

const root = path.join(import.meta.dirname, '..');
const stop = (text) => { console.error(text); process.exit(1); };
function* walk(name) {
  const place = path.join(root, name);
  const about = fs.lstatSync(place);
  if (about.isFile()) yield { name, body: fs.readFileSync(place) };
  else if (about.isDirectory()) for (const inside of fs.readdirSync(place).sort()) yield* walk(`${name}/${inside}`);
}
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const tag = process.env.GITHUB_REF_NAME;
if (tag?.startsWith('app-v') && tag !== `app-v${version}`) stop(`The tag is ${tag}, but package.json says ${version}. They have to be the same.`);
if (!allNews().some((n) => n.version === version)) stop(`Write what's new in version ${version} in src/news.json first.`);
const missing = PARTS.filter((name) => !fs.existsSync(path.join(root, name)));
if (missing.length) stop(`These are missing: ${missing.join(', ')}`);
if (!process.env.DEVDROP_RELEASE_KEY || !PUBLIC_KEY) stop('There is no release key yet. Run "npm run key" and follow what it says.');

const folder = path.resolve(process.argv[2] ?? path.join(root, 'release'));
fs.mkdirSync(folder, { recursive: true });
const packed = pack(PARTS.flatMap((name) => [...walk(name)]));
const signature = signUpdate(createPrivateKey(process.env.DEVDROP_RELEASE_KEY), { version, packed });
if (!signedBy(PUBLIC_KEY, { version, packed, signature })) stop('DEVDROP_RELEASE_KEY doesn\'t belong to src/update/release-key.json, so nobody could install this update.');
const file = path.join(folder, `DevDrop-${version}.tar.gz`);
fs.writeFileSync(file, packed);
fs.writeFileSync(`${file}.sig`, `${signature}\n`);
console.log(`${file}\n${(packed.length / 1e6).toFixed(1)} MB, sha256 ${createHash('sha256').update(packed).digest('hex')}, signed`);
