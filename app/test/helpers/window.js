// Stands in for desktop/main.js: starts the service the same way, but without a window. The first argument is the app's folder.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.argv[2];
const { supervise } = await import(pathToFileURL(path.join(root, 'src/update/supervise.js')).href);
const { DEVDROP_TEST_SESSION, ...env } = process.env;
let child;
process.on('SIGTERM', () => { child?.kill(); process.exit(1); });
const { code } = await supervise({ root, say: console.log, start: () => {
  child = spawn(process.execPath, [path.join(root, 'src/server.js')], { cwd: root, stdio: ['ignore', 'inherit', 'inherit', 'ipc'], env: { ...env, DEVDROP_HOME: root } });
  child.send({ session: DEVDROP_TEST_SESSION });
  return child;
} });
process.exit(code);
