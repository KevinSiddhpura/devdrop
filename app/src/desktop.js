// What only the Windows app has: a window that can close while DevDrop keeps running next to the clock, a start together with
// Windows, and messages from there.
import fs from 'node:fs';
import path from 'node:path';
import { replaceFile } from './shared/list-file.js';

/** `tray` is whether closing the window leaves DevDrop running, `start` whether it starts with Windows, and the others are what it tells you about. */
const USUAL = { tray: true, start: false, links: true, transfers: true };

export class Desktop {
  /** `shell` is the version of the window's process. Updates don't replace that one, so an older one can't do everything. */
  constructor(dataDir, { shell = 0, onChange = () => {} } = {}) { Object.assign(this, { file: path.join(dataDir, 'desktop.json'), able: shell >= 5, onChange }); }
  get settings() {
    let kept = {};
    try { kept = JSON.parse(fs.readFileSync(this.file, 'utf8')) ?? {}; } catch { /* Nobody changed anything. */ }
    return Object.fromEntries(Object.entries(USUAL).map(([name, usual]) => [name, typeof kept[name] === 'boolean' ? kept[name] : usual]));
  }
  change(patch) {
    const next = this.settings;
    for (const name of Object.keys(USUAL)) if (typeof patch[name] === 'boolean') next[name] = patch[name];
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    replaceFile(this.file, JSON.stringify(next));
    this.onChange(next);
  }
}
