// Everything that others can open with a link: what was shared as a page, single files whose link ends or needs a password, and folders that they can put files in.
import { useCallback, useEffect, useState } from 'react';
import { api, ask, tell, useApp } from '@/lib/store';
import { base, touch } from '@/lib/files';
import { num, plural, size } from '@/lib/format';

/** Whether something is behind an open link, by itself or in a shared folder. */
export const sharedIn = (list) => { const paths = (list ?? []).filter((s) => stateOf(s) === 'open').flatMap((s) => s.paths); return ({ path }) => paths.some((p) => path === p || path.startsWith(`${p}/`)); };

const DAY = 24 * 60 * 60 * 1000;
/** 'open' when somebody with the link gets in now, and otherwise 'closed'. */
export const stateOf = (one) => (one.off || one.ended ? 'closed' : 'open');
/** Ends within two days. */
export const endsSoon = (one) => stateOf(one) === 'open' && Boolean(one.expires) && new Date(one.expires) - Date.now() < 2 * DAY;

/** What's said about how often it was used, or null when the server doesn't count that. */
export function usedOf(one) {
  if (one.kind === 'request') return one.received ? `${plural(one.received, 'file')}, ${size(one.receivedBytes)}` : 'Nothing sent yet';
  if (one.opened === undefined) return null;
  return one.opened ? `Opened ${plural(one.opened, 'time')}${one.downloads ? `, ${plural(one.downloads, 'download')}` : ''}` : 'Not opened yet';
}

/** Asks first, and then nobody can open them any more. `then` runs right after the yes. */
export const stopSharing = (some, then) => ask(some.length === 1 ? `Stop sharing ${some[0].name}?` : `Stop sharing ${num(some.length)} things?`, `${some.length === 1 ? 'Its link stops' : 'Their links stop'} working. The files stay where they are.`, 'Stop sharing', async () => {
  const end = (s) => (s.kind === 'file' ? api('files/link', { id: s.from, path: s.paths[0], wish: { off: true } }) : api('shares/remove', { id: s.from, share: s.id }));
  try { for (const s of some) await end(s); tell(some.length === 1 ? 'It isn\'t shared any more' : `${num(some.length)} things aren't shared any more`); } finally { then?.(); touch(); }
}, true);

function told(connection, { items, links, requests = [] }) {
  const from = { from: connection.id, server: connection.name };
  return [
    ...items.map((s) => ({ ...from, ...s, key: `${connection.id}/${s.id}`, kind: 'page', paths: s.items })),
    ...requests.map((r) => ({ ...from, ...r, key: `${connection.id}/${r.id}`, kind: 'request', paths: [] })),
    ...links.map((l) => ({ ...from, ...l.limit, opened: l.opened, lastOpened: l.lastOpened, downloads: l.downloads, url: l.url, key: `${connection.id}//${l.path}`, kind: 'file', name: base(l.path), paths: [l.path] })),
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
