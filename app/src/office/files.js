// The parts of LibreOffice, made to run inside a page, and the letters it needs. The page turns documents into PDFs with them.
import fs from 'node:fs';
import path from 'node:path';
import { PUBLIC, ROOT } from '../paths.js';

/** The Windows app has its own copy of these, which updates leave alone, because they're larger than everything else. */
const ENGINE = [path.join(ROOT, 'office'), path.join(ROOT, 'ui/node_modules/@deepseek-ai/libreoffice-kit-wasm/assets')];
export const PARTS = ['dsoffice.cjs', 'dsoffice.wasm', 'dsoffice.data', 'dsoffice.data.js.metadata'];
/** Documents look right with the letters of this computer. The others are always there. */
const LETTERS = [path.join(process.env.SystemRoot ?? 'C:\\Windows', 'Fonts'), path.join(PUBLIC, 'pdf/standard_fonts')];

/** Where one of these files is, or null. `name` comes from the page. */
export function officeFile(name) {
  if (name === 'worker.js') return path.join(import.meta.dirname, 'worker.js');
  const letters = /^letters\/([\w-]+\.tt[fc])$/.exec(name)?.[1];
  const places = letters ? LETTERS.map((dir) => path.join(dir, letters)) : PARTS.includes(name) ? ENGINE.map((dir) => path.join(dir, name)) : [];
  return places.find((file) => fs.existsSync(file)) ?? null;
}
