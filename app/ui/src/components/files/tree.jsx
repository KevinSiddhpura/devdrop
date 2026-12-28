// The folders of a connection, which unfold in the list on the left.
import { useEffect, useState } from 'react';
import { ChevronRight, Folder, Star } from 'lucide-react';
import { cn } from 'cn';
import { isStarred, star, useKept } from '@/lib/kept';
import { api, at, get, set, showError, useApp, visit } from '@/lib/store';
import { offer } from '@/components/common/right-click';
import { copyTo, MINE, moveTo, unpackDrop, upload } from '@/lib/files';

set({ unfolded: [] });
const keyOf = (id, path) => `${id}/${path}`;
export function toggle(id, path) { const key = keyOf(id, path); const { unfolded } = get(); set({ unfolded: unfolded.includes(key) ? unfolded.filter((k) => k !== key) : [...unfolded, key] }); }

/** Makes a folder in the list a place to drop on. Files of the same connection are moved there, others are copied, and files from the computer are uploaded. */
export function useCatch() {
  const [over, setOver] = useState(null);
  return {
    over,
    on: (id, folder) => {
      const key = keyOf(id, folder);
      const fits = (e) => e.dataTransfer.types.includes(MINE) || e.dataTransfer.types.includes('Files');
      return {
        'data-drop': '',
        onDragOver: (e) => { if (!fits(e)) return; e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = e.dataTransfer.types.includes(MINE) ? 'move' : 'copy'; if (over !== key) setOver(key); },
        onDragLeave: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(null); },
        onDrop: (e) => {
          if (!fits(e)) return;
          e.preventDefault(); e.stopPropagation(); setOver(null);
          const mine = e.dataTransfer.getData(MINE);
          const run = async (what) => { if (!mine) return upload(id, folder, await what); const { id: from, items } = JSON.parse(mine); return from === id ? moveTo(id, items, folder) : copyTo(from, items, id, folder); };
          run(mine ? null : unpackDrop(e.dataTransfer)).catch(showError);
        },
      };
    },
  };
}

export function Unfold({ id, path, name, style, className }) {
  const { unfolded } = useApp();
  const open = unfolded.includes(keyOf(id, path));
  return <button type="button" aria-expanded={open} aria-label={`Folders in ${name}`} title={open ? 'Fold up' : 'Show the folders in it'} className={cn('absolute top-0 z-10 grid w-6 place-items-center text-muted-foreground hover:text-foreground', className)} style={style} onClick={() => toggle(id, path)}><ChevronRight className={cn('size-4 transition-transform', open && 'rotate-90')} aria-hidden="true" /></button>;
}

/** What's in one folder, and in the unfolded ones of those. `here` is the folder that's open now. */
export function Tree({ id, path = '', name, here, catching, depth = 0 }) {
  const { unfolded, touched } = useApp();
  const kept = useKept();
  const open = unfolded.includes(keyOf(id, path));
  const [folders, setFolders] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (!open) return undefined;
    let mine = true;
    api('files/list', { id, path }).then(({ items }) => { if (mine) { setError(null); setFolders(items.filter((i) => i.type === 'folder').sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }))); } }, (e) => mine && setError(e));
    return () => { mine = false; };
  }, [open, id, path, touched]);
  if (!open) return null;
  const left = `${1.5 + depth * 0.75}rem`;
  const note = (text) => <p className="py-1 text-sm text-muted-foreground" style={{ paddingLeft: `calc(${left} + 1.5rem)` }}>{text}</p>;
  if (error) return note(error.title);
  if (!folders) return note('Opening…');
  if (!folders.length) return note('No folders in here');
  return (
    <ul aria-label={`Folders in ${name}`}>{folders.map((f) => {
      const now = here === f.path;
      return (
        <li key={f.path} {...catching.on(id, f.path)} onContextMenu={offer(() => [{ label: 'Open', Icon: Folder, run: () => visit(at('files', id, f.path)) }, { label: isStarred(kept, id, f.path) ? 'Take the star away' : 'Star', Icon: Star, run: () => star(id, [f]) }])} className={cn(catching.over === keyOf(id, f.path) && 'outline-2 -outline-offset-2 outline-to')}>
          <div className="relative">
            {!f.link && <Unfold id={id} path={f.path} name={f.name} className="h-8" style={{ left }} />}
            <a href={at('files', id, f.path)} draggable={false} aria-current={now ? 'page' : undefined} title={f.name} className={cn('flex min-h-8 items-center gap-2 pr-4 text-sm', now ? 'bg-accent' : 'hover:bg-raised')} style={{ paddingLeft: `calc(${left} + 1.5rem)` }}><Folder className="size-4 shrink-0 text-to" aria-hidden="true" /><span className="min-w-0 truncate">{f.name}</span></a>
          </div>
          {!f.link && <Tree id={id} path={f.path} name={f.name} here={here} catching={catching} depth={depth + 1} />}
        </li>);
    })}</ul>
  );
}
