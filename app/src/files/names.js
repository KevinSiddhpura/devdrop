// A name that comes from a server or a cloud can be anything. This makes it one that's safe to save on this computer.
import fs from 'node:fs';
import path from 'node:path';

const RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$)(\.|$)/i;

export function safeName(name) {
  // Letters that turn the direction of the text around can make photo.exe look like photo.png.
  let clean = String(name ?? '').replace(/[\p{Cc}\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, '').replace(/[<>:"/\\|?*]/g, '_').replace(/[. ]+$/, '').trimStart();
  if (!clean) clean = 'file';
  if (RESERVED.test(clean)) clean = `_${clean}`;
  const ext = path.extname(clean).slice(0, 32);
  const letters = [...clean.slice(0, clean.length - ext.length)];
  while (Buffer.byteLength(letters.join('') + ext) > 180) letters.pop();
  return letters.join('') + ext;
}

/** The first name in a folder that isn't taken: photo.png, photo (1).png and so on. `used` are names that are promised to something else. */
export function freePlace(folder, name, used = new Set()) {
  const ext = path.extname(name);
  const stem = name.slice(0, name.length - ext.length);
  for (let n = 0; ; n++) {
    const place = path.join(folder, n ? `${stem} (${n})${ext}` : name);
    if (!used.has(place.toLowerCase()) && !fs.existsSync(place)) return place;
  }
}
