// The keys that work on every page.
import { check, get, set, showError, untell, visit } from '@/lib/store';
import { touch } from '@/lib/files';
import { above, chooseAll, inEditor, inField, isCtrl } from '@/lib/keys';
import { MENU } from '@/lib/pages';

/** Looks again at what's shown. The page itself is only loaded again where a file is open, and never while something in it isn't saved. */
function refresh() {
  const { route, unsaved } = get();
  if (unsaved) return;
  if (['open', 'capture'].includes(route)) window.location.reload(); else { touch(); check().catch(() => {}); }
}
function press(e) {
  if (e.defaultPrevented || e.isComposing) return;
  const el = e.target;
  const key = e.key.toLowerCase();
  const done = (run) => { e.preventDefault(); run?.(); };
  if (isCtrl(e) && !e.shiftKey && key === 'a') { if (!inField(el) && !inEditor(el) && !document.querySelector('[data-editing]')) done(chooseAll); return; }
  // Loading the page again would lose what isn't saved, also while a window is open above it.
  if (key === 'f5' || (isCtrl(e) && !e.shiftKey && key === 'r')) { done(above() ? undefined : refresh); return; }
  if (above()) return;
  if (key === 'f1') { done(() => visit('#/help')); return; }
  if (inEditor(el)) return;
  if (isCtrl(e) && !e.shiftKey) {
    const { route, place, toast } = get();
    if (MENU[key - 1]) done(() => visit(`#/${MENU[key - 1]}`));
    else if (key === ',') done(() => visit('#/settings'));
    else if (key === 'f' && !['open', 'capture'].includes(route)) done(() => { const box = document.querySelector('[data-find]'); if (box) { box.focus(); box.select(); } else set({ quick: route === 'files' && place.id ? { only: place.id } : true }); });
    else if (key === 'u' && !inField(el) && !['open', 'capture'].includes(route)) done(() => { const button = document.querySelector('[data-upload]'); if (button?.ariaHasPopup) set({ uploading: true }); else button?.click(); });
    else if (key === 'z' && !inField(el) && toast?.action) done(() => { untell(); Promise.resolve().then(toast.action.run).catch(showError); });
  } else if (e.altKey && !e.ctrlKey && !e.shiftKey && !inField(el) && ['arrowleft', 'arrowright'].includes(key)) done(() => (key === 'arrowleft' ? window.history.back() : window.history.forward()));
}
window.addEventListener('keydown', press);

/** For a box that searches a list: the arrow down goes on to what was found, and Esc empties it, then leaves it. */
export const findKeys = (first, clear) => ({
  'data-find': '',
  onKeyDown: (e) => {
    const one = ['ArrowDown', 'Enter'].includes(e.key) && first();
    if (one) { e.preventDefault(); one.focus(); } else if (e.key === 'Escape') { e.preventDefault(); if (e.target.value) clear(); else document.getElementById('main').focus({ preventScroll: true }); }
  },
});
