// The built interface contains other people's fonts and code, so their licences are shipped with it.
import fs from 'node:fs';
import path from 'node:path';

const { packages } = JSON.parse(fs.readFileSync('package-lock.json', 'utf8'));
const parts = [];
for (const [dir, info] of Object.entries(packages)) {
  if (!dir || info.dev || info.optional || !fs.existsSync(dir)) continue;
  const read = (...name) => fs.readFileSync(path.join(dir, ...name), 'utf8').trim();
  const file = fs.readdirSync(dir).find((f) => /^(licen[cs]e|copying)/i.test(f));
  // LibreOffice has several. Its licence also asks to say where its source code is.
  const several = file && fs.statSync(path.join(dir, file)).isDirectory();
  const text = !file ? 'No licence file in the package.' : several ? [`Its source code: ${JSON.parse(read('package.json')).homepage}`, ...fs.readdirSync(path.join(dir, file)).map((f) => read(file, f))].join('\n\n') : read(file);
  parts.push(`${dir.replace(/^.*node_modules\//, '')} ${info.version} (${info.license})\n\n${text}`);
}
fs.writeFileSync('public/licenses.txt', `${parts.join(`\n\n${'-'.repeat(72)}\n\n`).replaceAll('\r\n', '\n')}\n`);
