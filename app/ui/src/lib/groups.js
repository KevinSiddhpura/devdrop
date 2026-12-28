// Connections in groups. A group is only a name that its connections share, so it's gone when the last one leaves.
import { change, current } from '@/lib/settings';
import { api, loadSaved, tell } from '@/lib/store';

/** Connections by group, as [name, list]. The ones without a group come first, under an empty name. */
export function byGroup(list) {
  const names = [...new Set(list.map((c) => c.group ?? ''))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  return names.map((name) => [name, list.filter((c) => (c.group ?? '') === name)]);
}
/** The group something goes to is unfolded, or it would seem to be gone. */
export const unfold = (group) => change({ closed: current().closed.filter((n) => n.toLowerCase() !== group.trim().toLowerCase()) });
/** Puts connections into a group, or takes them out of theirs with an empty name. */
export async function moveToGroup(list, group) {
  const moving = list.filter((c) => (c.group ?? '') !== group);
  if (!moving.length) return;
  try { for (const { id } of moving) await api('connections/edit', { id, group }); } finally { unfold(group); await loadSaved(); }
  tell(group ? `Moved to ${group.trim()}` : 'Taken out of the group');
}
