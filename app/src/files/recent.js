// The files that were changed last in one connection.

const FOLDERS = 4;
const newest = (items) => [...items].sort((a, b) => new Date(b.modified ?? 0) - new Date(a.modified ?? 0));

/** OneDrive has no list of them any more, and an older server doesn't know the question. The top folder and the newest folders in it are looked at then. */
async function around(kind, to) {
  const { items } = await kind.list(to, '');
  const folders = newest(items.filter((i) => i.type === 'folder')).slice(0, FOLDERS);
  const inside = await Promise.all(folders.map((f) => kind.list(to, f.path).then((r) => r.items, () => [])));
  return [...items, ...inside.flat()];
}
export async function recent(kind, to) {
  const items = kind.recent ? await kind.recent(to).then((r) => r.items, (err) => { if (err.code !== 'old') throw err; return around(kind, to); }) : await around(kind, to);
  return { items: newest(items.filter((i) => i.type === 'file')).slice(0, 24) };
}
