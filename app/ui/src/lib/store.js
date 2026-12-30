import { useSyncExternalStore } from 'react';

export async function api(path, body) {
  const res = await fetch(`/api/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'x-devdrop': '1', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body && JSON.stringify(body),
  }).catch(() => { throw { title: 'DevDrop isn\'t running any more', detail: 'It may have been closed.', fix: 'Open DevDrop again. Your connections are kept.' }; });
  const data = await res.json().catch(() => ({ title: 'Something went wrong', detail: `DevDrop answered with ${res.status}.` }));
  if (!res.ok) throw data;
  return data;
}

let state = { loaded: false, closed: false, desktop: null, update: null, updateOpen: false, newsOpen: false, adding: false, uploading: false, quick: false, kinds: null, route: 'home', place: { id: null, path: '', find: '' }, from: null, saved: [], unsaved: null, message: '', dialog: null, toast: null };
const listeners = new Set();
export const get = () => state;
export function set(patch) { state = { ...state, ...patch }; listeners.forEach((f) => f()); }
export const useApp = () => useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, get);
/** Where a link to another website goes, for people who can't see that happen. */
export const opens = () => 'opens in your browser';

// ---------- moving around ----------
const ROUTES = ['home', 'files', 'shared', 'trash', 'open', 'captures', 'capture', 'help', 'settings'];
/** Where a folder, a file, a trash or what's shared is: `files`, `open`, `trash` or `shared`, the connection, and the path in it. With `find`, Files shows what was found instead. */
export const at = (route, id, path = '', find = '') => `#/${[route, id, ...path.split('/').filter(Boolean)].map(encodeURIComponent).join('/')}${find && `?find=${encodeURIComponent(find)}`}`;
let here = ''; // The address of what's open now.
let leaving = null; // The page a button was pressed on, until the next one is open.
/** Opens another page from a button on this one, which then has a link back. The menu's own links don't leave one. */
export const go = (route) => { if (route === state.route) return; leaving = state.route; window.location.hash = `/${route}`; };
export const visit = (hash) => { window.location.hash = hash; };
/** Goes to the page you came from, without a link back again. */
export const goBack = () => { window.location.hash = `/${state.from}`; };
/** `unsaved` is the name of what was changed, or null. An update and quitting wait for it too. */
export function setUnsaved(name) { if (state.unsaved === name) return; const told = Boolean(state.unsaved) !== Boolean(name); set({ unsaved: name }); if (told) api('unsaved', { on: Boolean(name) }).catch(() => {}); }
function readRoute(first) {
  // What isn't saved yet stays open until somebody says that it can go.
  if (state.unsaved && window.location.hash !== here) {
    const next = window.location.hash;
    window.history.replaceState(null, '', here);
    ask('Leave without saving?', `Your changes to ${state.unsaved} are lost then.`, 'Leave', () => { set({ unsaved: null }); window.location.hash = next; }, true);
    return;
  }
  here = window.location.hash;
  let parts, find = '';
  try { const [way, asked = ''] = here.replace(/^#\/?/, '').split('?find='); parts = way.split('/').map(decodeURIComponent); find = decodeURIComponent(asked); } catch { parts = []; }
  if (parts[0] === 'connections') parts = ['files']; // What that page did is in Files now.
  const [route, id = null, ...rest] = parts;
  set({ route: ROUTES.includes(route) ? route : 'home', place: { id, path: rest.join('/'), find }, from: leaving });
  leaving = null;
  if (first === true) return;
  // The next frame can be late. Whoever went to something on the new page by then stays there.
  const before = document.activeElement;
  requestAnimationFrame(() => {
    if ([before, document.body].includes(document.activeElement)) document.getElementById('main')?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  });
}

// ---------- dialogs ----------
export const showError = (e) => set({ dialog: { title: e.title ?? 'Something went wrong', text: e.detail ?? e.message ?? '', fix: e.fix } });
export const ask = (title, text, yes, onYes, danger = false, fix) => set({ dialog: { title, text, yes, onYes, danger, fix } });
export const say = (message) => set({ message });
/** Says it, and shows it on screen for a moment. */
let hide;
/** With `action`, as { label, run }, there's a button next to it, and it stays longer. */
export const tell = (message, action) => { clearTimeout(hide); set({ message, toast: { message, action } }); hide = setTimeout(() => set({ toast: null }), action ? 12_000 : 5000); };
export const untell = () => { clearTimeout(hide); set({ toast: null }); };

// ---------- connections ----------
export const loadSaved = () => api('connections').then((saved) => set({ saved }));
/** Asks one connection whether it still works, or all of them. The rows show that they're busy meanwhile. */
export async function check(id) {
  set({ saved: state.saved.map((c) => (!id || c.id === id ? { ...c, busy: true } : c)) });
  try { set({ saved: await api('connections/check', id ? { id } : {}) }); } catch (e) { await loadSaved().catch(() => {}); throw e; }
}

/**
 * Signs in to Google or Microsoft in the browser, and waits until that's over. `body` says what for.
 * `onPage` gets the address, to open it once more, and a way to stop waiting.
 */
export async function signIn(body, onPage) {
  const { key, url } = await api('connections/sign-in', body);
  const open = () => window.open(url, '_blank', 'noopener');
  onPage({ open, stop: () => api('connections/sign-in/cancel', { key }).catch(() => {}) });
  open();
  const made = await api('connections/sign-in/wait', { key });
  await loadSaved();
  return made;
}

// ---------- updates ----------
let updateTimer;
let gone = 0; // Since when the app hasn't answered during an update.
/** Follows an update closely while there is one, and otherwise asks now and then. A new start of the app loads the page again. */
export async function loadUpdate() {
  clearTimeout(updateTimer);
  const before = state.update;
  try {
    const next = await api('update');
    gone = 0;
    if (before && next && next.id !== before.id) { window.location.reload(); return; }
    if (next && !before?.work !== !next.work) say(next.work ? 'The update has started' : next.error?.title ?? 'The update was cancelled');
    set({ update: next, updateOpen: state.updateOpen && Boolean(next?.latest) }); // Nothing left to show, for example after a slow restart.
  } catch {
    if (before?.work) {
      gone ||= Date.now();
      if (Date.now() - gone < 120_000) set({ update: { ...before, work: { ...before.work, phase: 'restarting' } } });
      else { set({ update: null, updateOpen: false }); showError({ title: 'DevDrop didn\'t come back', detail: 'It should have started again by now.', fix: 'Close DevDrop and open it again. If that doesn\'t help, right-click its icon next to the clock and choose Show log.' }); }
    }
  }
  clearTimeout(updateTimer); // Another call may have been answered meanwhile.
  const { update, updateOpen } = state;
  const starting = update?.on && !update.checkedAt; // The first look at GitHub is a few seconds after the app starts.
  updateTimer = setTimeout(loadUpdate, update?.work ? (update.work.phase === 'waiting' ? 1000 : 300) : updateOpen ? 2000 : starting ? 5000 : 60_000);
}
/** Opens the window about the new version, and keeps what it says is running up to date. */
export const openUpdate = () => { set({ updateOpen: true }); loadUpdate(); };
/** Asks GitHub right away, and shows the new version if there is one. */
export async function checkUpdate() {
  const update = await api('update/check', {});
  set({ update });
  if (update.latest) openUpdate(); else tell(`You have the newest version, ${update.version}`);
}

export async function begin() {
  readRoute(true);
  window.addEventListener('hashchange', readRoute);
  await Promise.all([loadSaved().catch(showError), loadUpdate(), api('connections/kinds').then((kinds) => set({ kinds }), () => {}), api('desktop').then((desktop) => set({ desktop }), () => {})]);
  set({ loaded: true });
  if (state.saved.length) check().catch(() => {}); // What didn't work is said on its own row.
  setInterval(() => { if (!state.closed && !document.hidden && state.saved.length && !state.saved.some((c) => c.busy)) check().catch(() => {}); }, 5 * 60_000);
}
