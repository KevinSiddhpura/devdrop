// What people can send with a link that asks for files, and the folders it goes to.
import { useEffect, useState } from 'react';
import { ChevronDown, FolderInput, FolderPlus, Trash2 } from 'lucide-react';
import { cn } from 'cn';
import { api } from '@/lib/store';
import { byName, size } from '@/lib/format';
import { inWords, KINDS, MOST_FOLDERS, toFolder, wrongEndings, wrongSize } from '@/lib/asking';
import { Field, Row } from '@/components/common/bits';
import { SwitchSetting } from '@/components/common/setting';
import { Button } from '@/components/ui/button';

const Pick = ({ on, ...props }) => <Button type="button" size="sm" variant={on ? 'default' : 'outline'} aria-pressed={on} className="px-3" {...props} />;

/** Which kinds of files fit, and how large they can be. `title` is left out where it's said already. */
export function Rules({ form, onChange, largest, title }) {
  const { kinds, own, mb } = form;
  const turn = (kind) => onChange({ kinds: kinds.includes(kind) ? kinds.filter((one) => one !== kind) : [...kinds, kind] });
  return (
    <>
      <div className="grid gap-2">
        {title && <p className="font-medium">{title}</p>}
        <div role="group" aria-label="What can be sent?" className="flex flex-wrap gap-2">
          <Pick on={!kinds.length && !own.trim()} onClick={() => onChange({ kinds: [], own: '' })}>Any files</Pick>
          {KINDS.map(([kind, name]) => <Pick key={kind} on={kinds.includes(kind)} onClick={() => turn(kind)}>{name}</Pick>)}
        </div>
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Other endings" placeholder=".psd, .ai" maxLength={200} value={own} aria-invalid={wrongEndings(form)} hint={wrongEndings(form) ? 'Write them like .psd, .ai' : undefined} onChange={(e) => onChange({ own: e.target.value })} />
        <Field label="Largest file, in MB" inputMode="decimal" maxLength={8} placeholder="No limit of its own" value={mb} aria-invalid={wrongSize(form)} hint={wrongSize(form) ? 'Write a number, such as 10' : largest ? `Your server takes up to ${size(largest)}` : undefined} onChange={(e) => onChange({ mb: e.target.value })} />
      </div>
    </>
  );
}

function OneFolder({ one, open, onOpen, onChange, onRemove, largest }) {
  const gone = one.path === null;
  const name = gone ? 'A deleted folder' : one.name.trim() || 'New folder';
  return (
    <li className="border-b last:border-b-0" aria-label={name}>
      <div className={cn('flex items-center gap-1 pr-1', open && 'bg-raised')}>
        <button type="button" aria-expanded={open} className="flex min-h-14 min-w-0 flex-1 items-center gap-3 px-3 py-2 text-left hover:bg-raised" onClick={onOpen}>
          <ChevronDown className={cn('size-4 shrink-0 transition-transform', !open && '-rotate-90')} aria-hidden="true" />
          <span className="min-w-0"><span className="block truncate font-medium">{name}</span><span className="block truncate text-sm text-muted-foreground">{gone ? 'Nothing can be sent to it any more' : `${one.needed ? 'Needed. ' : ''}${inWords(one)}`}</span></span>
        </button>
        <Button type="button" size="icon" variant="ghost" aria-label={`Don't ask for ${name}`} title="Don't ask for it" onClick={onRemove}><Trash2 aria-hidden="true" /></Button>
      </div>
      {open && !gone && (
        <div className="grid gap-5 border-t p-4">
          {one.id ? <p className="text-sm text-muted-foreground">To give the folder another name, rename it in Files. This link follows it.</p> : <Field label="Name of the folder" placeholder="Passport" maxLength={100} autoFocus value={one.name} onChange={(e) => onChange({ name: e.target.value })} />}
          <Field label="Note for them" placeholder="Both sides, in colour" maxLength={300} value={one.note} onChange={(e) => onChange({ note: e.target.value })} />
          <Rules title="What can be sent?" form={one} onChange={onChange} largest={largest} />
          <SwitchSetting title="Needed" text="The page says so while it's empty." checked={one.needed} onChange={(needed) => onChange({ needed })} />
        </div>
      )}
    </li>
  );
}

/** The folders of a link. `into` is the folder that they are in, on the connection `id`. */
export function Folders({ id, into, folders, setFolders, largest }) {
  const [open, setOpen] = useState(folders.find((one) => !one.id)?.key);
  const [there, setThere] = useState([]);
  useEffect(() => {
    let mine = true;
    api('files/list', { id, path: into }).then(({ items }) => mine && setThere(items.filter((i) => i.type === 'folder' && !i.name.startsWith('.')).sort(byName)), () => {}); // It's only an offer.
    return () => { mine = false; };
  }, []);
  const names = new Set(folders.map((one) => one.name.trim().toLowerCase()));
  const others = there.filter((one) => !names.has(one.name.toLowerCase())).slice(0, MOST_FOLDERS - folders.length);
  const add = () => { const one = toFolder(); setFolders([...folders, one]); setOpen(one.key); };
  const addThose = () => { setFolders([...folders.filter((one) => one.id || one.name.trim()), ...others.map(({ name }) => toFolder({ name }))]); setOpen(null); };
  return (
    <div className="grid gap-3">
      {folders.length > 0 && <ul className="border">{folders.map((one) => (
        <OneFolder key={one.key} one={one} largest={largest} open={open === one.key} onOpen={() => setOpen(open === one.key ? null : one.key)}
          onChange={(next) => setFolders(folders.map((it) => (it === one ? { ...it, ...next } : it)))} onRemove={() => setFolders(folders.filter((it) => it !== one))} />
      ))}</ul>}
      <Row>
        <Button type="button" size="sm" variant="outline" disabled={folders.length >= MOST_FOLDERS} onClick={add}><FolderPlus aria-hidden="true" />Add a folder</Button>
        {others.length > 0 && <Button type="button" size="sm" variant="ghost" onClick={addThose}><FolderInput aria-hidden="true" />{others.length === 1 ? `Use ${others[0].name}` : `Use the ${others.length} that are there`}</Button>}
      </Row>
    </div>
  );
}
