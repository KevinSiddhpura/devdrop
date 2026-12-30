// The local service. DevDrop.exe starts it and sends it the secret of this session as the first message.
import { createApp } from './app.js';
import { Desktop } from './desktop.js';
import { DATA, ROOT } from './paths.js';
import { createLog } from './shared/log.js';
import { UPDATE } from './update/install.js';

if (!process.send) {
  console.error('DevDrop runs in its own window. Open DevDrop.exe, or run "npm start" in the app folder.');
  process.exit(1);
}
const port = Number(process.env.PORT);
delete process.env.ELECTRON_RUN_AS_NODE; // Only meant for this process, not for the programs it opens.
const log = createLog();
const session = await new Promise((done) => { process.once('message', (m) => done(m?.session)); });

/** What only the window's process can do. */
let chosen = null;
process.on('message', (m) => { if (m && 'chosen' in m) { chosen?.(m.chosen); chosen = null; } });
const ask = (m) => { if (process.connected) process.send(m); };
const window = { capture: (way) => ask({ capture: way }), capturing: (about) => ask({ capturing: about }), show: (file) => ask({ show: file }), say: (what) => ask({ say: what }), choose: (from) => { chosen?.(null); return new Promise((done) => { chosen = done; ask({ choose: from }); }); } };

const desktop = new Desktop(DATA, { shell: Number(process.env.DEVDROP_DESKTOP) || 0, onChange: ({ start }) => ask({ starting: start }) });
const quit = () => { log('DevDrop is closed'); process.exit(0); };
// Tests use a pretend release on this computer.
const test = process.env.DEVDROP_TEST_RELEASES?.startsWith('http://127.0.0.1:') ? { feed: `${process.env.DEVDROP_TEST_RELEASES}/releases`, files: `${process.env.DEVDROP_TEST_RELEASES}/`, pace: { full: 0, check: 0, countdown: 0 } } : {};
const { server, shutdown, captures } = createApp({
  dataDir: DATA, session, log, onQuit: quit, window, desktop,
  updates: { root: ROOT, restart: () => process.exit(UPDATE), desktop: Number(process.env.DEVDROP_DESKTOP) || null, ...test },
});

/** Whether the page and the service behind it really answer. A new version is only kept once they do. */
async function works() {
  const headers = { Authorization: `Bearer ${session}`, 'x-devdrop': '1' };
  const all = await Promise.all(['', 'api/connections'].map((name) => fetch(`http://127.0.0.1:${port}/${name}`, { headers })));
  return all.every((res) => res.ok);
}
server.on('error', (err) => { log(err.message, { bad: true }); process.exit(1); });
server.listen(port, '127.0.0.1', () => {
  log('DevDrop is running');
  works().then((ok) => { if (ok) { process.send('ready'); captures.tell(); ask({ starting: desktop.settings.start }); } else { log('The page or the service doesn\'t answer', { bad: true }); process.exit(1); } }, (err) => { log(`The page or the service can't be reached: ${err.cause?.message ?? err.message}`, { bad: true }); process.exit(1); });
});

process.on('message', (m) => { if (m && 'refused' in m) captures.refused(m.refused); });
let stopping = false;
const stop = async () => { if (stopping) process.exit(1); stopping = true; await shutdown(); quit(); };
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, stop);
process.on('disconnect', stop); // The window's process is gone.
