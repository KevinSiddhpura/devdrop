import { useEffect, useMemo, useRef, useState } from 'react';
import { File, Folder, RotateCcw, Trash2, X } from 'lucide-react';
import { cn } from 'cn';
import { api, ask, showError, useApp } from '@/lib/store';
import { emptyTrash, parent, purge, restore } from '@/lib/files';
import { day, num, plural, size } from '@/lib/format';
import { isCloud } from '@/lib/kinds';
import { useTicks } from '@/lib/ticks';
import { Act, ErrorNote, Screen, Section } from '@/components/common/bits';
import { Lines } from '@/components/common/pixels';
import { PlacesBeside } from '@/components/files/places';
import { Button } from '@/components/ui/button';

export function TrashPage() {
  const { place: { id }, touched, saved } = useApp();
  const [trash, setTrash] = useState(null);
  const [error, setError] = useState(null);
  const from = saved.find((c) => c.id === id);
  const name = from?.name;
  useEffect(() => {
    let mine = true;
    api('files/trash', { id }).then((t) => { if (mine) { setTrash(t); setError(null); } }, (e) => mine && setError(e));
    return () => { mine = false; };
  }, [id, touched]);
  const remove = (some) => ask(some.length === 1 ? `Delete ${some[0].name} for good?` : `Delete ${num(some.length)} things for good?`, `Nobody can get ${some.length === 1 ? 'it' : 'them'} back.`, 'Delete for good', () => { clear(); return purge(id, some); }, true);
  const rows = useMemo(() => (trash?.items ?? []).map((i) => ({ ...i, key: i.id })), [trash]);
  const box = useRef(null);
  const { picked, chosen, clear, onRow, box: tickbox, head } = useTicks(box, rows, { remove });
  useEffect(() => clear(), [id]);
  return (
    <Screen><PlacesBeside id={id} path="" trash><Section title={`Trash of ${name ?? 'this server'}`} bare meta={trash?.items.length > 0 && <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => ask('Empty the trash?', `${plural(trash.items.length, 'thing')} will be gone for good. Nobody can get them back.`, 'Delete for good', () => emptyTrash(id), true)}>Empty trash</Button>}>
        {error ? <div className="p-6"><ErrorNote error={error} /></div> : !trash ? <Lines /> : <>
          <p className="border-b px-6 py-3 text-muted-foreground">{trash.days ? `What you delete stays here for ${plural(trash.days, 'day')}. It still takes up space ${isCloud(from) ? 'there' : 'on the server'} until then.` : 'This server deletes everything for good right away. Set TRASH_DAYS in its .env file to change that.'}</p>
          {rows.length ? <div ref={box}><div className="flex min-h-11 items-center gap-3 border-b pr-3 pl-3">
            <label className="grid size-11 place-items-center"><input {...head} /></label>
            {chosen.length > 0 ? <><span className="text-sm">{num(chosen.length)} chosen</span><Act size="sm" variant="ghost" onError={showError} onAct={() => restore(id, chosen).then(clear)}><RotateCcw aria-hidden="true" />Put back</Act><Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => remove(chosen)}><Trash2 aria-hidden="true" />Delete</Button><Button size="icon" variant="ghost" className="size-9" aria-label="Choose nothing" title="Choose nothing" onClick={clear}><X aria-hidden="true" /></Button></> : <span className="label text-muted-foreground">Name</span>}
          </div><ul className="rows">{rows.map((item) => {
            const Icon = item.type === 'folder' ? Folder : File;
            return (
              <li key={item.id} onClick={onRow(item)} className={cn('flex flex-wrap items-center gap-x-4 gap-y-1 border-b select-none py-2 pr-3 pl-3', picked.has(item.id) ? 'bg-accent' : 'hover:bg-raised')}>
                <label className="-mr-4 grid size-11 place-items-center"><input {...tickbox(item)} /></label>
                <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <div className="min-w-0 flex-1 basis-52"><p className="wrap-anywhere">{item.name}</p><p className="text-sm text-muted-foreground">{[parent(item.path) && `From ${parent(item.path)}`, item.deleted && `Deleted on ${day(item.deleted)}`, size(item.bytes)].filter(Boolean).join(', ')}</p></div>
                <Act size="sm" variant="outline" aria-label={`Put back ${item.name}`} onError={showError} onAct={() => restore(id, [item])}>Put back</Act>
                <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" aria-label={`Delete ${item.name} for good`} onClick={() => remove([item])}>Delete</Button>
              </li>);
          })}</ul></div> : <p className="p-6 text-lg">The trash is empty.</p>}
        </>}
      </Section></PlacesBeside></Screen>
  );
}
