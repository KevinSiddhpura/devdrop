// Pictures of the screen, as the service keeps them.
import { api, get, setUnsaved, showError, tell, visit } from '@/lib/store';

export const WAYS = { area: 'An area', window: 'A window', screen: 'The whole screen', record: 'Record the screen', text: 'Copy text or a QR code', pin: 'Pin to the screen', color: 'Pick a colour', paste: 'Upload what\'s copied' };
const NAMES = { Control: 'Ctrl', Super: 'Win', PrintScreen: 'Print Screen', PageUp: 'Page Up', PageDown: 'Page Down' };
export const shown = (key) => (key ? key.split('+').map((k) => NAMES[k] ?? k).join('+') : 'Off');

const ALONE = /^(PrintScreen|F\d+)$/;
/** The shortcut that's pressed now, null while it isn't one yet. */
export function pressed(e) {
  const key = /^Key[A-Z]$/.test(e.code) ? e.code.slice(3) : /^Digit\d$/.test(e.code) ? e.code.slice(5) : /^(PrintScreen|F([1-9]|1\d|2[0-4])|Insert|Home|End|PageUp|PageDown)$/.test(e.code) ? e.code : null;
  if (!key) return null;
  const held = [e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Super'].filter(Boolean);
  return ALONE.test(key) || held.some((h) => h !== 'Shift') ? [...held, key].join('+') : null;
}

/** The picture itself, before it's sent. */
export async function openCapture(key) {
  const res = await fetch('/api/captures/open', { method: 'POST', headers: { 'x-devdrop': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ key }) });
  if (!res.ok) throw await res.json();
  return new Blob([await res.arrayBuffer()], { type: 'image/png' });
}
/** A film is with the service already, so it needs no `blob`. */
export async function sendCapture(blob, key, kind = 'picture') {
  const res = await fetch(`/api/captures/send?${new URLSearchParams({ key, kind })}`, { method: 'PUT', body: blob ?? '', headers: { 'x-devdrop': '1' } });
  const answer = await res.json();
  if (!res.ok) throw answer;
  return answer;
}
export async function copyLink(one) {
  try { await navigator.clipboard.writeText(one.url); } catch { throw { title: 'The link couldn\'t be copied', detail: one.url }; }
  tell(one.open ? 'The link is copied' : 'The link is copied. Only people who can open the file in your drive can use it');
}
/** After it's sent. A link that can't be copied doesn't undo the upload. */
export async function finished(one) {
  setUnsaved(null);
  if (get().route === 'capture') visit('#/captures');
  if (one.url) await copyLink(one).catch(showError); else tell('It\'s uploaded');
}
export const takeOne = (way) => api('captures/take', { way }).catch(showError);
