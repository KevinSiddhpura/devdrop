// Everything that others can open with a link: what was shared as a page, and single files whose link ends or needs a password.
import { useCallback, useEffect, useState } from 'react';
import { api, useApp } from '@/lib/store';
import { base } from '@/lib/files';

/** Whether something is behind an open link, by itself or in a shared folder. */
export const sharedIn = (list) => { const paths = (list ?? []).filter((s) => stateOf(s) === 'open').flatMap((s) => s.paths); return ({ path }) => paths.some((p) => path === p || path.startsWith(`${p}/`)); };

const DAY = 24 * 60 * 60 * 1000;
/** 'open' when somebody with the link gets in now, and otherwise 'closed'. */
export const stateOf = (one) => (one.off || one.ended ? 'closed' : 'open');
/** Ends within two days. */
export const endsSoon = (one) => stateOf(one) === 'open' && Boolean(one.expires) && new Date(one.expires) - Date.now() < 2 * DAY;

function told(connection, { items, links }) {
  const from = { from: connection.id, server: connection.name };
  return [
    ...items.map((s) => ({ ...from, ...s, key: `${connection.id}/${s.id}`, kind: 'page', paths: s.items })),
    ...links.map((l) => ({ ...from, ...l.limit, url: l.url, key: `${connection.id}//${l.path}`, kind: 'file', name: base(l.path), paths: [l.path] })),
  ];
}
/** `list` is null until the first answer. `failed` are the connections that didn't answer, with why. */
export function useShares(connections) {
  const { touched } = useApp();
  const [found, setFound] = useState({ list: null, failed: [] });
  const ids = connections.map((c) => c.id).join(' ');
  const load = useCallback(async () => {
    const failed = [];
    const parts = await Promise.all(connections.map((c) => api('shares/list', { id: c.id }).then((r) => told(c, r), (error) => { failed.push({ connection: c, error }); return []; })));
    // The newest pages first, and then the files by name.
    return { list: parts.flat().sort((a, b) => (b.created ?? '').localeCompare(a.created ?? '') || a.name.localeCompare(b.name)), failed };
  }, [ids]);
  useEffect(() => {
    let mine = true;
    load().then((next) => mine && setFound(next));
    return () => { mine = false; };
  }, [load, touched]);
  return found;
}
