import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, ChevronDown, Cloud, Download, Ellipsis, File, FileText, Folder, FolderInput, FolderPlus, Image, Pencil, FilePlus, SquarePen, Trash2, Upload, X } from 'lucide-react';
import { cn } from 'cn';
import { api, at, go, showError, useApp, visit } from '@/lib/store';
import { askRemove, base, download, fromPicker, moveTo, opensIn, parent, unpackDrop, upload } from '@/lib/files';
import { num, plural, size, when } from '@/lib/format';
import { kindOf, webOf } from '@/lib/kinds';
import { ErrorNote, Panes, Row, Screen, Section, useWide } from '@/components/common/bits';
import { Dots } from '@/components/common/pixels';
import { copyItem, MenuItems, offer } from '@/components/common/right-click';
import { AddButton } from '@/components/connections/dialogs';
import { MoveDialog, NameDialog, SORTS } from '@/components/files/dialogs';
import { Places } from '@/components/files/places';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';

const MINE = 'application/x-devdrop'; // What is dragged inside the app, so it isn't taken for a file from the computer.
const SHOWN = 300; // How many rows are drawn at first. A folder can have thousands.
const ICON = { text: FileText, picture: Image };
const SORT = {
  name: (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }),
  bytes: (a, b) => (a.bytes ?? 0) - (b.bytes ?? 0),
  modified: (a, b) => new Date(a.modified) - new Date(b.modified),
};

export function FilesPage() {
  const { saved, place } = useApp();
  const chosen = saved.find((c) => c.id === place.id);
  // The menu goes to the files of a connection that works.
  const usual = chosen ? null : (saved.find((c) => c.status === 'ok') ?? saved[0]);
  useEffect(() => { if (usual) window.location.replace(at('files', usual.id)); }, [usual?.id]);
  return (
    <Screen><Panes cols="18rem 1fr">
      <div><Places id={place.id} /></div>
      <div>{chosen ? <Browser key={chosen.id} connection={chosen} path={place.path} /> : !saved.length && <Section title="Files"><p className="text-lg">Connect a place with files first. They're shown here.</p><div><AddButton>Connect your files</AddButton></div></Section>}</div>
    </Panes></Screen>
  );
}

function Browser({ connection, path }) {
  const { id, name } = connection;
  const its = kindOf(connection);
  const { touched } = useApp();
  const wide = useWide(76);
  const [items, setItems] = useState(null);
  const [error, setError] = useState(null);
  const [text, setText] = useState('');
  const [found, setFound] = useState(null);
  const [picked, setPicked] = useState(new Set());
  const [sort, setSort] = useState({ by: 'name', down: false });
  const [shown, setShown] = useState(SHOWN);
  const [naming, setNaming] = useState(null);
  const [moving, setMoving] = useState(null);
  const [over, setOver] = useState(null); // The folder that something is held above.
  const [bringing, setBringing] = useState(false); // Whether that comes from the computer.
  const picker = useRef(null);
  const last = useRef(null); // The row that was ticked last, for ticking a range with Shift.

  useEffect(() => { setItems(null); setText(''); setPicked(new Set()); setShown(SHOWN); }, [path]);
  useEffect(() => {
    let mine = true;
    api('files/list', { id, path }).then((r) => { if (mine) { setItems(r.items); setError(null); } }, (e) => { if (mine) setError(e); });
    return () => { mine = false; };
  }, [id, path, touched]);
  useEffect(() => {
    if (!text.trim()) { setFound(null); return undefined; }
    let mine = true;
    const t = setTimeout(() => api('files/search', { id, text }).then((r) => mine && setFound(r), (e) => mine && setError(e)), 300);
    return () => { mine = false; clearTimeout(t); };
  }, [id, text, touched]);

  const rows = useMemo(() => {
    const list = [...(found ? found.items : items ?? [])];
    const way = sort.down ? -1 : 1;
    return list.sort((a, b) => (a.type !== b.type ? (a.type === 'folder' ? -1 : 1) : way * (SORT[sort.by](a, b) || SORT.name(a, b))));
  }, [items, found, sort]);
  const chosen = rows.filter((r) => picked.has(r.path));
  const clear = () => setPicked(new Set());

  const open = (item) => {
    if (item.type === 'folder') visit(at('files', id, item.path));
    else if (item.online) window.open(item.web ?? webOf(connection), '_blank', 'noopener');
    else if (opensIn(item)) visit(at('open', id, item.path));
    else download(id, [item]).catch(showError);
  };
  const tick = (item, e) => {
    const next = new Set(picked);
    const on = !picked.has(item.path);
    const [a, b] = [rows.findIndex((r) => r.path === last.current), rows.indexOf(item)];
    for (const r of e.nativeEvent.shiftKey && a >= 0 ? rows.slice(Math.min(a, b), Math.max(a, b) + 1) : [item]) if (on) next.add(r.path); else next.delete(r.path);
    last.current = item.path;
    setPicked(next);
  };

  // ---------- drag and drop ----------
  const add = (to, what) => Promise.resolve(what).then((w) => upload(id, to, w)).catch(showError);
  /** Makes something a place to drop on: files from the computer are uploaded there, and rows are moved there. */
  const target = (folder) => {
    const fits = (e) => e.dataTransfer.types.includes('Files') || e.dataTransfer.types.includes(MINE);
    return {
      'data-drop': '',
      onDragOver: (e) => { if (!fits(e)) return; e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = e.dataTransfer.types.includes(MINE) ? 'move' : 'copy'; if (over !== folder) setOver(folder); setBringing(!e.dataTransfer.types.includes(MINE)); },
      onDragLeave: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(null); },
      onDrop: (e) => {
        if (!fits(e)) return;
        e.preventDefault(); e.stopPropagation(); setOver(null);
        const mine = e.dataTransfer.getData(MINE);
        if (mine) { clear(); Promise.resolve(moveTo(id, JSON.parse(mine), folder)).catch(showError); } else add(folder, unpackDrop(e.dataTransfer));
      },
    };
  };
  const source = (item) => ({
    draggable: true,
    onDragStart: (e) => { const all = picked.has(item.path) ? chosen : [item]; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData(MINE, JSON.stringify(all.map(({ path: p, name: n, type }) => ({ path: p, name: n, type })))); },
    onDragEnd: () => setOver(null),
  });

  const menu = (item) => {
    const all = picked.has(item.path) && chosen.length > 1 ? chosen : [item];
    const one = all.length === 1;
    return [
      one && item.type === 'folder' && { label: 'Open', Icon: Folder, run: () => open(item) },
      one && opensIn(item) && { label: opensIn(item) === 'picture' ? 'Look at it' : 'Open and edit', Icon: opensIn(item) === 'picture' ? Image : SquarePen, run: () => open(item) },
      one && item.online && { label: `Open in ${its.name}`, Icon: ArrowUpRight, run: () => open(item) },
      (!one || !item.online || (item.saveAs && item.saveAs !== item.name)) && { label: one ? (item.online ? `Download as ${item.saveAs.split('.').at(-1).toUpperCase()}` : 'Download') : `Download ${all.length} things`, Icon: Download, run: () => download(id, all) },
      one && item.url && copyItem('Copy link', item.url, 'Link copied. Anyone who has it can open the file'),
      one && item.url && { label: 'Open link in browser', Icon: ArrowUpRight, run: () => window.open(item.url) },
      one && item.web && !item.online && { label: `Show in ${its.name}`, Icon: ArrowUpRight, run: () => window.open(item.web, '_blank', 'noopener') },
      null,
      one && { label: 'Rename', Icon: Pencil, run: () => setNaming({ kind: 'rename', item }) },
      { label: 'Move to…', Icon: FolderInput, run: () => setMoving(all) },
      one && found && { label: 'Show its folder', Icon: Folder, run: () => { setText(''); visit(at('files', id, parent(item.path))); } },
      null,
      { label: one ? 'Delete' : `Delete ${all.length} things`, Icon: Trash2, danger: true, run: () => askRemove(id, all, clear) },
    ].filter((x) => x !== false && x !== undefined && x !== '');
  };

  const parts = path ? path.split('/') : [];
  const head = (by, label, className) => <button type="button" aria-pressed={sort.by === by} className={cn('caps min-h-9 text-left text-muted-foreground hover:text-foreground', sort.by === by && 'text-foreground', className)} onClick={() => setSort({ by, down: sort.by === by && !sort.down })}>{label}{sort.by === by && <span aria-label={sort.down ? ', largest or last first' : ', smallest or first first'}>{sort.down ? ' ↓' : ' ↑'}</span>}</button>;
  const cols = wide ? 'grid-cols-[2.75rem_minmax(0,1fr)_6rem_10rem_3rem]' : 'grid-cols-[2.75rem_minmax(0,1fr)_3rem]';
  const box = 'size-4 accent-(--to)';

  return (
    <Section title={name} bare meta={items && !found && <span>{plural(items.length, 'thing')}</span>}>
      <div className="flex flex-wrap items-center gap-3 border-b px-6 py-3">
        <Button size="sm" onClick={() => picker.current.click()}><Upload aria-hidden="true" />Upload</Button>
        <input ref={picker} type="file" multiple hidden onChange={(e) => { const list = fromPicker(e.target.files); e.target.value = ''; add(path, list); }} />
        <Button size="sm" variant="outline" onClick={() => setNaming({ kind: 'folder' })}><FolderPlus aria-hidden="true" />New folder</Button>
        <DropdownMenu><DropdownMenuTrigger asChild><Button size="sm" variant="outline"><FilePlus aria-hidden="true" />New file<ChevronDown aria-hidden="true" /></Button></DropdownMenuTrigger><DropdownMenuContent align="start"><MenuItems items={[...SORTS.map((sort) => ({ label: sort.label[0].toUpperCase() + sort.label.slice(1), Icon: sort.Icon, run: () => setNaming({ kind: 'file', sort }) })), null, { label: 'Another kind…', Icon: File, run: () => setNaming({ kind: 'file' }) }]} /></DropdownMenuContent></DropdownMenu>
        <Input type="search" aria-label="Search every folder" placeholder="Search every folder" className="ml-auto h-9 w-full max-w-60" value={text} onChange={(e) => setText(e.target.value)} />
      </div>
      <div className="flex min-h-11 flex-wrap items-center gap-x-1 border-b px-6">
        {chosen.length > 0 ? <Row className="w-full gap-2 py-1">
          <span className="mr-auto">{num(chosen.length)} chosen</span>
          <Button size="sm" variant="ghost" onClick={() => download(id, chosen).then(clear, showError)}><Download aria-hidden="true" />Download</Button>
          <Button size="sm" variant="ghost" onClick={() => setMoving(chosen)}><FolderInput aria-hidden="true" />Move</Button>
          <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => askRemove(id, chosen, clear)}><Trash2 aria-hidden="true" />Delete</Button>
          <Button size="icon" variant="ghost" className="size-9" aria-label="Choose nothing" title="Choose nothing" onClick={clear}><X aria-hidden="true" /></Button>
        </Row> : found ? <p>{num(found.items.length)}{found.more ? ' or more' : ''} found for “{text.trim()}”</p>
          : <nav aria-label="Folder"><ol className="flex flex-wrap items-center">{['', ...parts].map((part, i) => {
            const to = parts.slice(0, i).join('/');
            const here = i === parts.length;
            return <li key={to} className="flex items-center">{i > 0 && <span aria-hidden="true" className="text-muted-foreground">/</span>}<a href={at('files', id, to)} aria-current={here ? 'page' : undefined} {...(here ? {} : target(to))} className={cn('px-2 py-1 break-words', i === 0 && '-ml-2', here ? 'font-semibold' : 'text-muted-foreground hover:text-foreground', over === to && !here && 'bg-to text-on-badge')}>{part || 'All files'}</a></li>;
          })}</ol></nav>}
      </div>
      <div {...(found ? {} : target(path))} className={cn('min-h-80', over === path && !found && 'outline-2 -outline-offset-2 outline-to')}>
        {error ? <div className="grid gap-4 p-6"><ErrorNote error={error} />{error.code === 'token' && <div><Button variant="outline" onClick={() => go('connections')}>Go to Connections</Button></div>}</div> : !items ? <p className="flex items-center gap-3 p-6"><Dots />Opening…</p> : !rows.length ? (
          <div className="grid min-h-72 place-content-center justify-items-center gap-3 p-6 text-center"><Upload className="size-8 text-muted-foreground" aria-hidden="true" /><p className="text-lg">{found ? 'Nothing has that in its name' : 'This folder is empty'}</p>{!found && <p className="text-muted-foreground">Drop files or folders here, or choose Upload.</p>}</div>
        ) : <>
          <div className={cn('grid items-center border-b pl-3', cols)}>
            <label className="grid size-11 place-items-center"><input type="checkbox" className={box} aria-label="Choose everything" checked={chosen.length === rows.length} ref={(el) => { if (el) el.indeterminate = chosen.length > 0 && chosen.length < rows.length; }} onChange={(e) => setPicked(new Set(e.target.checked ? rows.map((r) => r.path) : []))} /></label>
            {head('name', 'Name')}{wide && head('bytes', 'Size', 'text-right')}{wide && head('modified', 'Changed', 'pl-6')}<span />
          </div>
          <ul>{rows.slice(0, shown).map((item) => {
            const Icon = item.type === 'folder' ? Folder : item.online ? Cloud : ICON[opensIn(item)] ?? File;
            const isOver = item.type === 'folder' && over === item.path;
            return (
              <li key={item.path} {...source(item)} {...(item.type === 'folder' ? target(item.path) : {})} onContextMenu={offer(() => menu(item))} onKeyDown={(e) => { if (e.target.closest('[data-open]')) { if (e.key === 'Delete') askRemove(id, [item], clear); if (e.key === 'F2') setNaming({ kind: 'rename', item }); } }}
                className={cn('grid min-h-11 items-center border-b pl-3', cols, isOver ? 'bg-to text-on-badge [&_*]:text-on-badge' : picked.has(item.path) ? 'bg-accent' : 'hover:bg-raised')}>
                <label className="grid size-11 place-items-center"><input type="checkbox" className={box} aria-label={`Choose ${item.name}`} checked={picked.has(item.path)} onChange={(e) => tick(item, e)} /></label>
                <button type="button" data-open="" title={item.online ? `Open ${item.name} in ${its.name}` : item.type === 'file' && !opensIn(item) ? `Download ${item.name}` : item.name} className="flex min-h-11 min-w-0 items-center gap-3 text-left" onClick={() => open(item)}>
                  <Icon className={cn('size-4 shrink-0', isOver ? '' : item.type === 'folder' ? 'text-to' : 'text-muted-foreground')} aria-hidden="true" />
                  <span className="min-w-0"><span className="block truncate">{item.name}</span>{(found || !wide) && <span className="block truncate text-sm text-muted-foreground">{found ? parent(item.path) || 'All files' : [size(item.bytes), when(item.modified)].filter(Boolean).join(', ')}</span>}</span>
                </button>
                {wide && <span className="text-right text-sm text-muted-foreground tabular-nums">{size(item.bytes)}</span>}
                {wide && <span className="pl-6 text-sm text-muted-foreground tabular-nums">{when(item.modified)}</span>}
                <DropdownMenu><DropdownMenuTrigger asChild><Button size="icon" variant="ghost" className="size-10" aria-label={`More for ${item.name}`} title="More"><Ellipsis aria-hidden="true" /></Button></DropdownMenuTrigger><DropdownMenuContent align="end"><MenuItems items={menu(item)} /></DropdownMenuContent></DropdownMenu>
              </li>);
          })}</ul>
          {rows.length > shown && <div className="p-6"><Button variant="outline" onClick={() => setShown(shown + 1000)}>Show more, {num(rows.length - shown)} left</Button></div>}
        </>}
      </div>
      {over !== null && <p aria-hidden="true" className="pointer-events-none fixed bottom-16 left-1/2 z-40 max-w-[80vw] -translate-x-1/2 truncate border border-to bg-raised px-5 py-3 font-medium">{bringing ? 'Drop to upload to' : 'Drop to move to'} <span className="text-to">{over ? base(over) : name}</span></p>}
      {naming && <NameDialog id={id} folder={path} {...naming} onClose={() => setNaming(null)} onMade={(made) => { if (naming.kind === 'file' && opensIn(made)) visit(at('open', id, made.path)); }} />}
      {moving && <MoveDialog id={id} items={moving} onClose={() => setMoving(null)} onMoved={clear} />}
    </Section>
  );
}
