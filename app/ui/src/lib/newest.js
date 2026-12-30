// The files that were changed last, in every connection. They're kept in memory only, so the home page has them at once when you come back.
import { useEffect, useSyncExternalStore } from 'react';
import { api, useApp } from '@/lib/store';

let known = {}; // connection -> its files, or null when it didn't answer
const asked = new Map(); // connection -> what was asked last, so an older answer can't take its place
const listeners = new Set();
function put(id, items) { known = { ...known, [id]: items }; listeners.forEach((f) => f()); }
function load(id) {
  const mine = Symbol(id);
  asked.set(id, mine);
  api('files/recent', { id }).then(({ items }) => items, () => known[id] ?? null).then((items) => { if (asked.get(id) === mine) put(id, items); });
}

/** `files` has what's there so far, and `waiting` the connections that haven't answered yet. None of them waits for another. */
export function useNewest(connections, most) {
  const { touched } = useApp();
  const all = useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, () => known);
  const works = connections.filter((c) => !['locked', 'problem'].includes(c.status));
  const ids = works.map((c) => c.id).join(' ');
  useEffect(() => { for (const id of ids.split(' ').filter(Boolean)) load(id); }, [ids, touched]);
  return {
    files: works.flatMap((c) => (all[c.id] ?? []).map((item) => ({ item, from: c }))).sort((a, b) => new Date(b.item.modified ?? 0) - new Date(a.item.modified ?? 0)).slice(0, most),
    waiting: works.filter((c) => all[c.id] === undefined),
  };
}
