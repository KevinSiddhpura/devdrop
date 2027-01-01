import { useEffect, useRef, useState } from 'react';
import { ChevronRight, FileSpreadsheet, FileText, FileType, NotebookPen, Folder, FolderPlus, Laptop, Trash2 } from 'lucide-react';
import { api, ask, showError, tell, useApp } from '@/lib/store';
import { iconOf, isCloud } from '@/lib/kinds';
import { base, copyTo, join, makeFile, makeFolder, moveTo, parent, rename } from '@/lib/files';
import { byName, day } from '@/lib/format';
import { FormDialog } from '@/components/connections/dialogs';
import { ErrorNote, Field, Row } from '@/components/common/bits';
import { Dots } from '@/components/common/pixels';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

/** What a new file can be. */
export const SORTS = [
  { label: 'Word document', name: 'New document', ending: '.docx', Icon: FileText },
  { label: 'Excel workbook', name: 'New workbook', ending: '.xlsx', Icon: FileSpreadsheet },
  { label: 'text file', name: 'New text', ending: '.txt', Icon: FileType },
  { label: 'Markdown note', name: 'New note', ending: '.md', Icon: NotebookPen },
];
/** `kind` is 'folder', 'file' or 'rename'. A file of a certain `sort`, one of SORTS, gets its ending by itself. `onMade` gets what was made. */
export function NameDialog({ id, folder, kind, sort, item, onMade, onClose }) {
  const [name, setName] = useState(item?.name ?? (sort ? sort.name : kind === 'file' ? 'New file.txt' : ''));
  const whole = sort && !name.trim().toLowerCase().endsWith(sort.ending) ? `${name.trim()}${sort.ending}` : name;
  const { saved } = useApp();
  const cloud = isCloud(saved.find((c) => c.id === id));
  const title = { folder: 'New folder', file: sort ? `New ${sort.label}` : 'New file', rename: `Rename ${item?.name}` }[kind];
  // Only the part before the ending is selected, because that's what people want to change. Once, so that it never happens while somebody types.
  const selected = useRef(false);
  const select = (e) => { if (selected.current) return; selected.current = true; const dot = name.lastIndexOf('.'); e.target.setSelectionRange(0, dot > 0 && item?.type !== 'folder' ? dot : name.length); };
  return (
    <FormDialog title={title} about={kind === 'rename' ? (cloud ? 'Links to it keep working.' : 'Links to it change along with the name.') : sort ? 'It opens right away, so you can begin.' : kind === 'file' ? 'The ending says what it is: .docx for a Word document, .xlsx for a spreadsheet, .md or .txt for text.' : folder ? `In ${base(folder)}.` : 'In the top folder.'} yes={kind === 'rename' ? 'Rename' : 'Make'} ready={Boolean(name.trim()) && name !== item?.name} onClose={onClose}
      onSave={async () => { if (kind === 'rename') await rename(id, item, name); else onMade?.(await (kind === 'file' ? makeFile : makeFolder)(id, folder, whole)); }}>
      <Field label="Name" autoFocus maxLength={180} hint={sort && name.trim() ? `Saved as ${whole}` : undefined} value={name} onFocus={select} onChange={(e) => setName(e.target.value)} />
    </FormDialog>
  );
}

/** The folders of one connection to walk through, and a choice of connections when there's more than one. */
function Walk({ id, at, again = 0, connections, closed = () => false, onGo, onConnection, onError }) {
  const [folders, setFolders] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let mine = true;
    setFolders(null); setFailed(false); onError(null);
    api('files/list', { id, path: at }).then((r) => mine && setFolders(r.items.filter((i) => i.type === 'folder').sort(byName)), (e) => { if (mine) { setFailed(true); onError(e); } });
    return () => { mine = false; };
  }, [id, at, again]);
  const row = 'flex min-h-11 w-full items-center gap-3 px-4 text-left hover:bg-raised disabled:opacity-50';
  return (
    <>
      {connections?.length > 1 && <div role="group" aria-label="Connection" className="flex max-h-32 flex-wrap gap-2 overflow-y-auto">{connections.map((c) => { const Kind = iconOf(c); return <Button key={c.id} type="button" size="sm" variant={c.id === id ? 'default' : 'outline'} aria-pressed={c.id === id} onClick={() => onConnection(c.id)}><Kind aria-hidden="true" />{c.name}</Button>; })}</div>}
      <ul className="h-[min(28rem,45dvh)] overflow-y-auto border">
        {at && <li><button type="button" className={row} onClick={() => onGo(parent(at))}><ChevronRight className="size-4 -rotate-90 text-muted-foreground" aria-hidden="true" />One folder up</button></li>}
        {folders?.map((f) => <li key={f.path} className="border-t first:border-t-0"><button type="button" disabled={closed(f.path)} className={row} onClick={() => onGo(f.path)}><Folder className="size-4 shrink-0 text-to" aria-hidden="true" /><span className="min-w-0 flex-1 break-words">{f.name}</span><ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" /></button></li>)}
        {folders?.length === 0 && <li className="border-t px-4 py-3 text-muted-foreground first:border-t-0">No folders in here</li>}
        {!folders && !failed && <li className="p-4"><Dots /></li>}
      </ul>
    </>
  );
}
/** Chooses a connection and a folder in it. `folder` is offered in a connection that doesn't have it yet too, and is made when it's used. */
export function PlaceDialog({ title, yes, id: first, folder = '', fits = () => true, onChoose, onClose }) {
  const saved = useApp().saved.filter(fits);
  const [id, setId] = useState(first ?? (saved.find((c) => c.kind === 'server' && c.status === 'ok') ?? saved[0])?.id);
  const [at, setAt] = useState(first ? folder : '');
  const [own, setOwn] = useState(!first && Boolean(folder)); // Whether it's the folder that DevDrop makes itself.
  const [error, setError] = useState(null);
  const [adding, setAdding] = useState(false);
  const [again, setAgain] = useState(0);
  if (!id) return <Dialog open onOpenChange={(o) => !o && onClose()}><DialogContent><DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>Connect a place with files first. Your capture is kept until then.</DialogDescription></DialogHeader></DialogContent></Dialog>;
  const missing = error?.code === 'not_found'; // It's made when something is sent there.
  const to = own ? folder : at;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{own ? `A folder named ${folder}, which DevDrop makes for you` : at ? at.split('/').join(' / ') : 'The top folder'}</DialogDescription></DialogHeader>
        <DialogBody><Walk id={id} at={at} again={again} connections={saved} onError={setError} onGo={(path) => { setOwn(false); setAt(path); }} onConnection={(next) => { setId(next); setAt(''); setOwn(Boolean(folder)); }} />
        {missing ? <p className="text-muted-foreground">This folder isn't there yet. DevDrop makes it for you.</p> : <ErrorNote error={error} />}</DialogBody>
        <DialogFooter className="justify-between"><Button type="button" variant="ghost" onClick={() => setAdding(true)}><FolderPlus aria-hidden="true" />New folder</Button><Row><Button type="button" variant="outline" onClick={onClose}>Go back</Button><Button disabled={Boolean(error) && !missing} onClick={() => { onClose(); Promise.resolve(onChoose(id, to)).catch(showError); }}>{yes}</Button></Row></DialogFooter>
        {adding && <NameDialog id={id} folder={at} kind="folder" onClose={() => setAdding(false)} onMade={(f) => { setAgain((n) => n + 1); setOwn(false); setAt(join(at, f.name)); }} />}
      </DialogContent>
    </Dialog>
  );
}

/** Walks through the folders to choose one. It does what dragging does, for everybody who doesn't drag. With `copy`, the things stay where
 *  they are, and can go to another connection. */
export function MoveDialog({ id: from, items, copy, onClose, onMoved }) {
  const { saved } = useApp();
  const [id, setId] = useState(from);
  const [at, setAt] = useState(parent(items[0].path));
  const [error, setError] = useState(null);
  const [adding, setAdding] = useState(false);
  const [again, setAgain] = useState(0);
  const inside = (path) => id === from && items.some((i) => i.type === 'folder' && (path === i.path || path.startsWith(`${i.path}/`)));
  const already = !copy && items.every((i) => parent(i.path) === at);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{copy ? 'Copy' : 'Move'} {items.length === 1 ? items[0].name : `${items.length} things`}</DialogTitle><DialogDescription>To {at ? at.split('/').join(' / ') : 'the top folder'}</DialogDescription></DialogHeader>
        <DialogBody><Walk id={id} at={at} again={again} connections={copy ? saved : undefined} closed={inside} onGo={setAt} onError={setError} onConnection={(next) => { setId(next); setAt(next === from ? parent(items[0].path) : ''); }} />
        <ErrorNote error={error} /></DialogBody>
        <DialogFooter className="justify-between"><Button type="button" variant="ghost" onClick={() => setAdding(true)}><FolderPlus aria-hidden="true" />New folder</Button><Row><Button type="button" variant="outline" onClick={onClose}>Go back</Button><Button disabled={already || inside(at) || Boolean(error)} onClick={() => { onClose(); onMoved?.(); Promise.resolve(copy ? copyTo(from, items, id, at) : moveTo(id, items, at)).catch(showError); }}>{copy ? 'Copy' : 'Move'} here</Button></Row></DialogFooter>
        {adding && <NameDialog id={id} folder={at} kind="folder" onClose={() => setAdding(false)} onMade={(f) => { setAgain((n) => n + 1); setAt(join(at, f.name)); }} />}
      </DialogContent>
    </Dialog>
  );
}

/** Which computers a server lets in. A lost one can be shut out from here. */
export function ComputersDialog({ id, name, onClose }) {
  const [list, setList] = useState(null);
  const [error, setError] = useState(null);
  const load = () => api('computers/list', { id }).then(setList, setError);
  useEffect(() => { load(); }, [id]);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>Computers on {name}</DialogTitle><DialogDescription>Each computer that you connect gets its own token. Remove one that you lost or don't use any more, and it's shut out right away.</DialogDescription></DialogHeader>
        <DialogBody><ErrorNote error={error} />
        {!list && !error && <Dots />}
        {list && <ul className="border">{list.items.map((c) => (
          <li key={c.id} className="flex items-center gap-3 border-t py-2 pr-2 pl-4 first:border-t-0"><Laptop className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" /><div className="min-w-0 flex-1"><p className="break-words">{c.name}{c.id === list.current && <span className="text-good"> (this one)</span>}</p><p className="text-sm text-muted-foreground">Connected on {day(c.added)}{c.used && `, last used on ${day(c.used)}`}</p></div>
            {c.id !== list.current && <Button size="icon" variant="ghost" aria-label={`Remove ${c.name}`} title="Remove" onClick={() => ask(`Shut out ${c.name}?`, 'It can\'t reach this server any more, until somebody types AUTH_TOKEN there again.', 'Remove', async () => { await api('computers/remove', { id, computer: c.id }); tell('Computer removed'); await load(); }, true)}><Trash2 aria-hidden="true" /></Button>}
          </li>))}{!list.items.length && <li className="px-4 py-3 text-muted-foreground">None have their own token yet.</li>}</ul>}</DialogBody>
        <DialogFooter><Button variant="outline" onClick={onClose}>Close</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
