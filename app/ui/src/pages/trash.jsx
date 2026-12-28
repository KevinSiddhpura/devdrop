import { useEffect, useState } from 'react';
import { File, Folder } from 'lucide-react';
import { api, ask, showError, useApp } from '@/lib/store';
import { emptyTrash, parent, purge, restore } from '@/lib/files';
import { day, plural, size } from '@/lib/format';
import { isCloud } from '@/lib/kinds';
import { Act, ErrorNote, Panes, Screen, Section } from '@/components/common/bits';
import { Dots } from '@/components/common/pixels';
import { Places } from '@/components/files/places';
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
  return (
    <Screen><Panes cols="18rem 1fr">
      <div><Places id={id} trash /></div>
      <div><Section title={`Trash of ${name ?? 'this server'}`} bare meta={trash?.items.length > 0 && <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => ask('Empty the trash?', `${plural(trash.items.length, 'thing')} will be gone for good. Nobody can get them back.`, 'Delete for good', () => emptyTrash(id), true)}>Empty trash</Button>}>
        {error ? <div className="p-6"><ErrorNote error={error} /></div> : !trash ? <p className="flex items-center gap-3 p-6"><Dots />Opening…</p> : <>
          <p className="border-b px-6 py-3 text-muted-foreground">{trash.days ? `What you delete stays here for ${plural(trash.days, 'day')}. It still takes up space ${isCloud(from) ? 'there' : 'on the server'} until then.` : 'This server deletes everything for good right away. Set TRASH_DAYS in its .env file to change that.'}</p>
          {trash.items.length ? <ul>{trash.items.map((item) => {
            const Icon = item.type === 'folder' ? Folder : File;
            return (
              <li key={item.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b py-2 pr-3 pl-6 hover:bg-raised">
                <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <div className="min-w-0 flex-1 basis-52"><p className="wrap-anywhere">{item.name}</p><p className="text-sm text-muted-foreground">{[parent(item.path) && `From ${parent(item.path)}`, item.deleted && `Deleted on ${day(item.deleted)}`, size(item.bytes)].filter(Boolean).join(', ')}</p></div>
                <Act size="sm" variant="outline" aria-label={`Put back ${item.name}`} onError={showError} onAct={() => restore(id, [item])}>Put back</Act>
                <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" aria-label={`Delete ${item.name} for good`} onClick={() => ask(`Delete ${item.name} for good?`, 'Nobody can get it back.', 'Delete for good', () => purge(id, [item]), true)}>Delete</Button>
              </li>);
          })}</ul> : <p className="p-6 text-lg">The trash is empty.</p>}
        </>}
      </Section></div>
    </Panes></Screen>
  );
}
