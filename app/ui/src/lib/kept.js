// What was starred and what was opened lately, in every connection. It's only kept on this computer.
import { useSyncExternalStore } from 'react';
import { at, tell, visit } from '@/lib/store';
import { opensIn, parent } from '@/lib/files';

const KEY = 'devdrop-kept';
const [LATELY, STARS] = [20, 200];
let kept = { starred: [], recent: [], folded: [], held: {} };
try { kept = { ...kept, ...JSON.parse(localStorage.getItem(KEY)) }; } catch { /* storage may be off */ }
const listeners = new Set();
function keep(patch) {
  kept = { ...kept, ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(kept)); } catch { /* fine */ }
  listeners.forEach((f) => f());
}
export const useKept = () => useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, () => kept);

const same = (a) => (b) => a.id === b.id && a.path === b.path;
const entry = (id, { path, name, type, online, saveAs }) => ({ id, path, name, type, ...(online && { online, saveAs }) });
export const isStarred = ({ starred }, id, path) => starred.some(same({ id, path }));
/** Stars things, or takes the star away when all of them have one. */
export function star(id, items) {
  const all = items.every((i) => isStarred(kept, id, i.path));
  const rest = kept.starred.filter((s) => !items.some((i) => same(s)({ id, path: i.path })));
  keep({ starred: all ? rest : [...rest, ...items.map((i) => entry(id, i))].slice(-STARS) });
  tell(all ? 'Star taken away' : 'Starred. It\'s in the list on the left');
}
export const opened = (id, item) => { const one = entry(id, item); keep({ recent: [one, ...kept.recent.filter((r) => !same(r)(one))].slice(0, LATELY) }); };
export const drop = (list, one) => keep({ [list]: kept[list].filter((k) => !same(k)(one)) });
export const clearRecent = () => keep({ recent: [] });
/** How much was in each connection when it was last checked, so Home can say it before the next check is over. */
export function remember(held) { const next = { ...kept.held, ...held }; if (JSON.stringify(next) !== JSON.stringify(kept.held)) keep({ held: next }); }
export const fold = (name) => keep({ folded: kept.folded.includes(name) ? kept.folded.filter((n) => n !== name) : [...kept.folded, name] });

const inside = (k, id, path) => k.id === id && (k.path === path || k.path.startsWith(`${path}/`));
const each = (change) => keep({ starred: change(kept.starred), recent: change(kept.recent) });
/** Something was moved or renamed, so what's kept about it goes along, and so does everything in it. */
export const followed = (id, from, to) => each((list) => list.map((k) => (inside(k, id, from) ? { ...k, path: to + k.path.slice(from.length), name: k.path === from ? to.split('/').at(-1) : k.name } : k)));
/** Something was deleted. This gives back what has to be done when that is undone. */
export function gone(id, path) {
  const [starred, recent] = [kept.starred, kept.recent].map((list) => list.filter((k) => inside(k, id, path)));
  if (!starred.length && !recent.length) return () => {};
  each((list) => list.filter((k) => !inside(k, id, path)));
  return () => keep({ starred: [...kept.starred, ...starred], recent: [...recent, ...kept.recent].slice(0, LATELY) });
}
export function forget(id) { each((list) => list.filter((k) => k.id !== id)); const { [id]: _, ...held } = kept.held; keep({ held }); }

/** Opens something from one of these lists. What can't be opened in here is shown in its folder. */
export function openKept({ id, ...item }) {
  if (item.type === 'folder') visit(at('files', id, item.path)); else if (opensIn(item)) visit(at('open', id, item.path)); else visit(at('files', id, parent(item.path)));
}
