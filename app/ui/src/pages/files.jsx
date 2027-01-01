import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Check, ChevronDown, ClipboardPaste, Copy, Download, File, Files, Ellipsis, Folder, FolderInput, FolderPlus, FolderUp, Eye, History, Inbox, KeyRound, ListChecks, ListFilter, PanelRight, Pencil, Plus, QrCode, Share2, Star, Scissors, SquarePen, Trash2, Upload, X } from 'lucide-react';
import { cn } from 'cn';
import { api, at, set, showError, useApp, visit } from '@/lib/store';
import { change, setView, useSettings, viewOf } from '@/lib/settings';
import { askRemove, base, canPaste, carryOut, cut, download, fromPicker, isView, MINE, moveTo, opensIn, parent, paste, touch, unpackDrop, upload } from '@/lib/files';
import { fits, KINDS, saidOf, SINCE } from '@/lib/filter';
import { byName, num, plural } from '@/lib/format';
import { isStarred, star, useKept } from '@/lib/kept';
import { aboutLink, copyPassword, saidOfCopy } from '@/lib/links';
import { sharedIn, stateOf, useShares } from '@/lib/shares';
import { above, inField, isCtrl, toPage, useAll, useKeys } from '@/lib/keys';
import { isCloud, kindOf, webOf } from '@/lib/kinds';
import { ErrorNote, Screen, Section, VIEWS, ViewSwitch } from '@/components/common/bits';
import { Empty, Lines } from '@/components/common/pixels';
import { Edge } from '@/components/common/split';
import { copyItem, MenuItems, offer } from '@/components/common/right-click';
import { FirstSteps } from '@/components/connections/dialogs';
import { Fix, useConnectionActions } from '@/components/connections/list';
import { DetailsPanel } from '@/components/files/details';
import { MoveDialog, NameDialog, SORTS } from '@/components/files/dialogs';
import { colsOf, Grid, List } from '@/components/files/items';
import { LinkDialog } from '@/components/files/link-dialog';
import { ShareDialog } from '@/components/files/share-dialog';
import { QrDialog } from '@/components/files/qr-dialog';
import { Preview } from '@/components/files/preview';
import { VersionsDialog } from '@/components/files/versions-dialog';
import { PlacesBeside } from '@/components/files/places';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';

const SHOWN = 300; // How many things are drawn at first. A folder can have thousands.
const ASIDE = 14; // The least width of the details.
const SORT = {
  name: byName,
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
    <Screen><PlacesBeside id={place.id} path={place.path}>
      {chosen ? <Browser key={chosen.id} connection={chosen} path={place.path} text={place.find} /> : !saved.length && <Section title="Files"><p className="text-lg">Where do you keep your files? Choose one to begin. You can add more later.</p><FirstSteps /></Section>}
    </PlacesBeside></Screen>
  );
}

/** How wide an element is, in the size of the text. */
function useRoom(ref) {
  const [room, setRoom] = useState(0);
  useEffect(() => {
    const look = () => setRoom(ref.current.clientWidth / parseFloat(getComputedStyle(document.documentElement).fontSize));
    const eye = new ResizeObserver(look);
    eye.observe(ref.current);
    look();
    return () => eye.disconnect();
  }, []);
  return room;
}

/** With `text`, it shows what has that in its name instead of the folder. */
function Browser({ connection, path, text }) {
  const { id, name } = connection;
  const its = kindOf(connection);
  const { touched, clip } = useApp();
  const settings = useSettings();
  const kept = useKept();
  const { list: links } = useShares(connection.does.shares ? [connection] : []);
  const isShared = useMemo(() => sharedIn(links), [links]);
  const { sort, details, aside } = settings;
  const view = viewOf(settings, id, path);
  const whole = useRef(null);
  const room = useRoom(whole);
  const beside = details && room >= 54;
  const [dragged, setDragged] = useState(null);
  const widest = Math.max(ASIDE, Math.min(40, room - 30)); // The files next to it need the rest.
  const side = Math.min(widest, dragged ?? aside);
  const wide = room - (beside ? side : 0) >= 36;
  // Deeper folders come in from the right, and the ones above from the left.
  const [was, setWas] = useState({ path, way: 0 });
  if (was.path !== path) setWas({ path, way: path.length > was.path.length ? 24 : -24 });
  const { way } = was;
  const [items, setItems] = useState(null);
  const [error, setError] = useState(null);
  const [found, setFound] = useState(null);
  const fix = useConnectionActions();
  const [filter, setFilter] = useState({});
  const filtered = Boolean(filter.kind || filter.since || filter.shared);
  const [picked, setPicked] = useState(new Set());
  const [marked, setMarked] = useState(null); // What the keys or a right-click are on. It isn't ticked by that.
  const [looking, setLooking] = useState(null); // What the preview shows: { items, first }.
  const [shown, setShown] = useState(SHOWN);
  const [naming, setNaming] = useState(null);
  const [moving, setMoving] = useState(null);
  const [coding, setCoding] = useState(null);
  const [sharing, setSharing] = useState(null);
  const [linking, setLinking] = useState(null);
  const [asking, setAsking] = useState(null); // The folder that others can put files in.
  const [older, setOlder] = useState(null);
  const [over, setOver] = useState(null); // The folder that something is held above.
  const [bringing, setBringing] = useState(false); // Whether that comes from the computer.
  const picker = useRef(null);
  const folderPicker = useRef(null);
  const into = useRef(path); // Where what's picked goes.
  const last = useRef(null); // What was chosen last. With Shift, everything from there on is chosen.

  useEffect(() => setItems(null), [path]);
  useEffect(() => { setFound(null); setFilter({}); setPicked(new Set()); setMarked(null); setShown(SHOWN); }, [path, text]);
  useEffect(() => {
    let mine = true;
    api('files/list', { id, path }).then((r) => { if (mine) { setItems(r.items); setError(null); } }, (e) => { if (mine) setError(e); });
    return () => { mine = false; };
  }, [id, path, touched, connection.status]);
  useEffect(() => {
    if (!text) return undefined;
    let mine = true;
    api('files/search', { id, text }).then((r) => mine && setFound(r), (e) => mine && setError(e));
    return () => { mine = false; };
  }, [id, text, touched]);

  const rows = useMemo(() => {
    const list = (found ? found.items : items ?? []).filter((i) => fits(i, filter) && (!filter.shared || isShared(i)));
    const way = sort.down ? -1 : 1;
    return list.sort((a, b) => (a.type !== b.type ? (a.type === 'folder' ? -1 : 1) : way * (SORT[sort.by](a, b) || SORT.name(a, b))));
  }, [items, found, sort, filter, isShared]);
  const chosen = rows.filter((r) => picked.has(r.path));
  const about = chosen.length ? chosen : rows.filter((r) => r.path === marked);
  const clear = () => { setPicked(new Set()); setMarked(null); last.current = null; };
  const cloud = isCloud(connection);

  const onWeb = (item) => window.open(item.web ?? webOf(connection), '_blank', 'noopener');
  const open = (item) => {
    if (item.type === 'folder') visit(at('files', id, item.path));
    else if (item.online && !opensIn(item)) onWeb(item);
    else if (opensIn(item)) { set({ beside: { id, folder: found ? null : path, items: rows } }); visit(at('open', id, item.path)); } else download(id, [item]).catch(showError);
  };
  const opening = (item) => (item.type === 'folder' ? 'Open' : opensIn(item) ? 'Open' : item.online ? `Open in ${its.name}` : 'Download');
  /** Looks at something above the list. What was ticked can be gone through one after another, to see whether it's right. */
  const look = (item, among = rows) => { const items = among.filter(opensIn); if (items.length) setLooking({ items, first: item }); };
  const range = (item) => {
    const [a, b] = [rows.findIndex((r) => r.path === last.current), rows.indexOf(item)];
    return a < 0 ? [item] : rows.slice(Math.min(a, b), Math.max(a, b) + 1);
  };
  const tick = (item, e) => {
    const next = new Set(picked);
    const on = !picked.has(item.path);
    for (const r of e.nativeEvent.shiftKey ? range(item) : [item]) if (on) next.add(r.path); else next.delete(r.path);
    last.current = item.path;
    setPicked(next);
  };
  /** What a right-click is on is marked, so it's clear what the menu is about. */
  const point = (item) => setMarked(item.path);
  /** A click opens something. Once anything is ticked, it ticks or unticks instead. With Ctrl it always does, and with Shift everything in between comes along. */
  const pick = (item, e) => {
    setMarked(item.path);
    if (e.shiftKey) { setPicked(new Set([...picked, ...range(item).map((r) => r.path)])); last.current ??= item.path; } else if (e.ctrlKey || e.metaKey || chosen.length) tick(item, { nativeEvent: {} });
    else if (!(e.detail > 1)) open(item); // The second click of a double-click would open what's in the folder that the first one opened.
  };

  // ---------- drag and drop ----------
  const add = (to, what) => Promise.resolve(what).then((w) => upload(id, to, w)).catch(showError);
  /** Makes something a place to drop on: files from the computer are uploaded there, and things in the app are moved there. */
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
        if (mine) { clear(); Promise.resolve(moveTo(id, JSON.parse(mine).items, folder)).catch(showError); } else add(folder, unpackDrop(e.dataTransfer));
      },
    };
  };
  const source = (item) => ({
    draggable: true,
    onDragStart: (e) => carryOut(e, id, picked.has(item.path) ? chosen : [item]),
    onDragEnd: () => setOver(null),
  });

  /** One window for everything about a link. What's shared already opens with the link it has. */
  const share = (all) => {
    const [one] = all;
    const had = links?.find((s) => s.kind === 'page' && stateOf(s) === 'open' && s.paths.length === all.length && all.every((i) => s.paths.includes(i.path)));
    if (had) setSharing({ share: had }); else if (all.length === 1 && one.type === 'file' && connection.does.links) setLinking(one); else setSharing({ items: all });
  };
  const menu = (item) => {
    const all = picked.has(item.path) && chosen.length > 1 ? chosen : [item];
    const one = all.length === 1;
    // Its own link, or the page that shares nothing else.
    const locked = one && (item.limit?.password ? { ...item.limit, url: item.url } : links?.find((s) => s.kind === 'page' && s.url && s.password && s.paths.length === 1 && s.paths[0] === item.path));
    const there = (list) => list.filter((x) => x !== false && x !== undefined && x !== '');
    const more = there([
      { label: 'Cut', keys: 'Ctrl+X', Icon: Scissors, run: () => cut(id, all) },
      { label: 'Copy', keys: 'Ctrl+C', Icon: Copy, run: () => cut(id, all, true) },
      one && item.type === 'folder' && canPaste(id, item.path) && { label: 'Paste into it', Icon: ClipboardPaste, run: () => paste(id, item.path) },
      one && item.url && !connection.does.links && { label: 'Show as a QR code', Icon: QrCode, run: () => setCoding(item) },
      one && item.url && !connection.does.links && { label: 'Open link in browser', Icon: ArrowUpRight, run: () => window.open(item.url) },
      one && item.web && !item.online && { label: `Show in ${its.name}`, Icon: ArrowUpRight, run: () => window.open(item.web, '_blank', 'noopener') },
      one && found && { label: 'Show its folder', Icon: Folder, run: () => visit(at('files', id, parent(item.path))) },
      one && item.type === 'folder' && connection.does.shares && { label: 'Ask for files…', Icon: Inbox, run: () => setAsking(item.path) },
      one && item.type === 'file' && !item.online && connection.does.history && { label: 'Older versions…', Icon: History, run: () => setOlder(item) },
    ]);
    return there([
      one && (item.type === 'folder' || opensIn(item)) && { label: 'Open', keys: 'Enter', Icon: item.type === 'folder' ? Folder : isView(opensIn(item)) ? File : SquarePen, run: () => open(item) },
      one && opensIn(item) && { label: 'Preview', keys: 'Shift+Enter', Icon: Eye, run: () => look(item) },
      one && item.online && { label: `Open in ${its.name}`, Icon: ArrowUpRight, run: () => onWeb(item) },
      (!one || !item.online || (item.saveAs && item.saveAs !== item.name)) && { label: one ? (item.online ? `Download as ${item.saveAs.split('.').at(-1).toUpperCase()}` : 'Download') : `Download ${all.length} things`, Icon: Download, run: () => download(id, all) },
      null,
      connection.does.shares && { label: one ? 'Share…' : `Share ${all.length} things…`, Icon: Share2, run: () => share(all) },
      one && item.url && !connection.does.links && copyItem('Copy link', item.url, saidOfCopy(item.limit)),
      locked && { label: 'Copy password', Icon: KeyRound, run: () => copyPassword(id, locked) },
      { label: all.every((i) => isStarred(kept, id, i.path)) ? 'Take the star away' : 'Star', Icon: Star, run: () => star(id, all) },
      null,
      one && { label: 'Rename', keys: 'F2', Icon: Pencil, run: () => setNaming({ kind: 'rename', item }) },
      { label: 'Move to…', Icon: FolderInput, run: () => setMoving({ items: all }) },
      { label: 'Copy to…', Icon: Files, run: () => setMoving({ items: all, copy: true }) },
      { label: 'More', Icon: Ellipsis, items: more },
      null,
      { label: one ? 'Delete' : `Delete ${all.length} things`, keys: 'Del', Icon: Trash2, danger: true, run: () => askRemove(id, all, clear) },
    ]);
  };

  const choose = (folder, by = picker) => { into.current = folder; by.current.click(); };
  const files = () => [...SORTS.map((sort) => ({ label: sort.label[0].toUpperCase() + sort.label.slice(1), Icon: sort.Icon, run: () => setNaming({ kind: 'file', sort }) })), { label: 'Another kind…', Icon: File, run: () => setNaming({ kind: 'file' }) }];
  /** For a folder itself: one in the path above the list, or the empty space in the open one. */
  const folderMenu = (folder) => [
    folder !== path && { label: 'Open', Icon: Folder, run: () => visit(at('files', id, folder)) },
    canPaste(id, folder) && { label: `Paste ${clip.items.length === 1 ? clip.items[0].name : `${num(clip.items.length)} things`}`, keys: folder === path ? 'Ctrl+V' : undefined, Icon: ClipboardPaste, run: () => paste(id, folder) },
    { label: 'New folder', keys: folder === path ? 'Ctrl+Shift+N' : undefined, Icon: FolderPlus, run: () => setNaming({ kind: 'folder', folder }) },
    { label: 'Upload files', keys: folder === path ? 'Ctrl+U' : undefined, Icon: Upload, run: () => choose(folder) },
    { label: 'Upload a folder', keys: folder === path ? 'Ctrl+Shift+U' : undefined, Icon: FolderUp, run: () => choose(folder, folderPicker) },
    connection.does.shares && { label: 'Ask for files…', Icon: Inbox, run: () => setAsking(folder) },
  ];
  const emptyMenu = () => (found ? [] : [...folderMenu(path), { label: 'New file', Icon: File, items: files() }, null, rows.length > 0 && { label: 'Choose everything', keys: 'Ctrl+A', Icon: ListChecks, run: all }, null, ...VIEWS.filter(([v]) => v !== view).map(([v, label, Icon]) => ({ label: `Show as ${label.toLowerCase()}`, Icon, run: () => setView(id, path, v) }))]).filter((x) => x !== false);
  const all = () => { setPicked(new Set(rows.map((r) => r.path))); toPage(); };
  useAll(whole, all);

  // ---------- the keyboard ----------
  const typed = useRef({ text: '', at: 0 });
  const faces = () => [...whole.current.querySelectorAll('[data-open]')];
  /** The thing next to `from` in the direction of an arrow, as it's drawn. */
  const beyond = (from, key) => {
    const list = faces();
    if (!from) return list[0];
    if (view === 'list' ? ['ArrowUp', 'ArrowDown'].includes(key) : ['ArrowLeft', 'ArrowRight'].includes(key)) return list[list.indexOf(from) + (['ArrowUp', 'ArrowLeft'].includes(key) ? -1 : 1)];
    if (view === 'list') return null;
    const [way, me] = [key === 'ArrowUp' ? -1 : 1, from.getBoundingClientRect()];
    const far = (el) => { const b = el.getBoundingClientRect(); return [way * (b.top - me.top), Math.abs(b.left - me.left)]; };
    return list.map((el) => [el, ...far(el)]).filter(([, down]) => down > 4).sort((a, b) => a[1] - b[1] || a[2] - b[2])[0]?.[0];
  };
  const goTo = (el) => { el.focus(); el.scrollIntoView({ block: 'nearest' }); };
  /** Goes to the next thing whose name starts with what's typed quickly, one letter after another. Says whether it was that. */
  const byLetter = (letter, from) => {
    const now = Date.now();
    const soon = now - typed.current.at < 800 ? typed.current.text : '';
    if (letter === ' ' && !soon) return false;
    const before = soon === letter.toLowerCase() ? '' : soon; // The same letter again goes on to the next one.
    const text = before + letter.toLowerCase();
    const list = faces();
    const start = Math.max(0, list.indexOf(from) + (before ? 0 : 1));
    const to = [...list.slice(start), ...list.slice(0, start)].find((el) => base(el.dataset.open).toLowerCase().startsWith(text));
    if (letter === ' ' && !to) return false;
    typed.current = { text, at: now };
    if (to) { goTo(to); setMarked(to.dataset.open); }
    return true;
  };
  useKeys((e) => {
    const el = e.target;
    const done = (run) => { e.preventDefault(); if (!e.repeat) run(); };
    const key = e.key.toLowerCase();
    if (isCtrl(e) && !found && key === 'n' && e.shiftKey) { done(() => setNaming({ kind: 'folder' })); return; }
    if (isCtrl(e) && !found && key === 'u' && e.shiftKey) { done(() => choose(path, folderPicker)); return; }
    const free = el === document.body || el.id === 'main';
    if (!free && !whole.current.contains(el)) return;
    const face = el.closest('[data-open]');
    const item = face && rows.find((r) => r.path === face.dataset.open);
    const about = item && !picked.has(item.path) ? [item] : chosen;
    if (isCtrl(e)) {
      if (e.shiftKey || !about.length || window.getSelection().toString()) return;
      if (key === 'x') done(() => cut(id, about));
      if (key === 'c') done(() => cut(id, about, true));
      return;
    }
    if ((face || free) && e.key.length === 1 && !e.altKey && byLetter(e.key, face)) e.preventDefault();
    else if (e.key === ' ' && item) done(() => tick(item, { nativeEvent: e }));
    else if (e.key === 'Enter' && item) done(() => { if (!e.shiftKey) open(item); else if (opensIn(item)) look(item); });
    else if (e.key === 'Escape' && (chosen.length || marked)) clear();
    else if (e.key === 'Delete' && about.length) done(() => askRemove(id, about, clear));
    else if (e.key === 'F2' && about.length === 1) done(() => setNaming({ kind: 'rename', item: about[0] }));
    else if (((e.altKey && e.key === 'ArrowUp') || e.key === 'Backspace') && path && !found) done(() => visit(at('files', id, parent(path))));
    else if ((e.key.startsWith('Arrow') || ['Home', 'End'].includes(e.key)) && !e.altKey && (face || free)) {
      const next = e.key === 'Home' ? faces()[0] : e.key === 'End' ? faces().at(-1) : beyond(face, e.key);
      if (!next) return;
      e.preventDefault();
      goTo(next);
      const to = rows.find((r) => r.path === next.dataset.open);
      if (e.shiftKey) { last.current ??= item?.path; pick(to, e); } else setMarked(to.path);
    }
  });
  const pasted = useRef(null);
  pasted.current = (e) => {
    if (inField(e.target) || above() || found) return;
    if (e.clipboardData.files.length) { e.preventDefault(); add(path, unpackDrop(e.clipboardData)); } else if (clip) { e.preventDefault(); paste(id, path).catch(showError); }
  };
  useEffect(() => {
    const put = (e) => pasted.current(e);
    document.addEventListener('paste', put);
    return () => document.removeEventListener('paste', put);
  }, []);

  const parts = path ? path.split('/') : [];
  const head = (by, label, className) => <button type="button" aria-pressed={sort.by === by} className={cn('label min-h-9 text-left text-muted-foreground hover:text-foreground', sort.by === by && 'text-foreground', className)} onClick={() => change({ sort: { by, down: sort.by === by && !sort.down } })}>{label}{sort.by === by && <span aria-label={sort.down ? ', largest or last first' : ', smallest or first first'}>{sort.down ? ' ↓' : ' ↑'}</span>}</button>;
  const does = { menu, point, open, opening, look, tick, pick, source, target, shared: isShared };
  const shared = { rows: rows.slice(0, shown), picked, marked, over, found, on: does, faded: (item) => clip?.id === id && !clip.copy && clip.items.some((i) => i.path === item.path) };
  /** The choices of one kind of filter. The one that's on is ticked, and turns off when it's chosen again. */
  const filters = (what, all) => Object.entries(all).map(([value, label]) => ({ label, Icon: filter[what] === value ? Check : undefined, run: () => { setPicked(new Set()); setFilter({ ...filter, [what]: filter[what] === value ? undefined : value }); } }));
  const act = (label, Icon, run, className) => <Button size="icon" variant="ghost" className={cn('size-9', className)} aria-label={label} title={label} onClick={run}><Icon aria-hidden="true" /></Button>;

  return (
    <section ref={whole} aria-label={name} className="browser">
      <div className="part-bar flex min-h-11 shrink-0 items-center justify-between gap-4 px-6 py-1"><h2 className="label wrap-anywhere">{name}</h2>{items && !found && <div className="label text-right text-muted-foreground">{plural(items.length, 'thing')}</div>}<span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-px bg-border" /></div>
      <div className="flex flex-wrap items-center gap-3 border-b px-6 py-3">
        {[[picker, undefined], [folderPicker, '']].map(([ref, folder]) => <input key={String(folder)} ref={ref} type="file" multiple hidden webkitdirectory={folder} onChange={(e) => { const list = fromPicker(e.target.files); e.target.value = ''; add(into.current, list); }} />)}
        <DropdownMenu><DropdownMenuTrigger asChild><Button size="sm" variant="outline"><Plus aria-hidden="true" />New<ChevronDown aria-hidden="true" /></Button></DropdownMenuTrigger><DropdownMenuContent align="start"><MenuItems items={[{ label: 'Folder', keys: 'Ctrl+Shift+N', Icon: FolderPlus, run: () => setNaming({ kind: 'folder' }) }, { label: 'Upload files', keys: 'Ctrl+U', Icon: Upload, run: () => choose(path) }, { label: 'Upload a folder', keys: 'Ctrl+Shift+U', Icon: FolderUp, run: () => choose(path, folderPicker) }, connection.does.shares && { label: 'Ask for files…', Icon: Inbox, run: () => setAsking(path) }, null, ...files()]} /></DropdownMenuContent></DropdownMenu>
        <div className="ml-auto flex items-center">
          <DropdownMenu><DropdownMenuTrigger asChild><Button size="sm" variant={filtered ? 'outline' : 'ghost'} className={cn(filtered && 'border-to')}><ListFilter aria-hidden="true" />{filtered ? saidOf(filter) : 'Filter'}</Button></DropdownMenuTrigger><DropdownMenuContent align="end"><MenuItems items={[...(connection.does.shares ? filters('shared', { yes: 'Shared with a link' }) : []), null, ...filters('kind', KINDS), null, ...filters('since', SINCE)]} /></DropdownMenuContent></DropdownMenu>
          {filtered && act('Show everything again', X, () => setFilter({}))}
        </div>
      </div>
      <div className="flex min-h-11 items-center gap-x-3 border-b py-1 pr-3 pl-6">
        {text ? <div className="flex min-w-0 flex-1 items-center gap-2"><p className="min-w-0">{found ? `${num(found.items.length)}${found.more ? ' or more' : ''} found for “${text}”` : `Looking for “${text}”`}</p><Button size="sm" variant="ghost" onClick={() => visit(at('files', id, path))}><X aria-hidden="true" />Back to the folder</Button></div>
          : <nav aria-label="Folder" className="min-w-0 flex-1"><ol className="flex flex-wrap items-center">{['', ...parts].map((part, i) => {
            const to = parts.slice(0, i).join('/');
            const here = i === parts.length;
            return <li key={to} onContextMenu={offer(() => folderMenu(to).filter(Boolean))} className="flex min-w-0 items-center">{i > 0 && <span aria-hidden="true" className="text-muted-foreground">/</span>}<a href={at('files', id, to)} aria-current={here ? 'page' : undefined} {...(here ? {} : target(to))} className={cn('px-2 py-1 wrap-anywhere', i === 0 && '-ml-2', here ? 'font-semibold' : 'text-muted-foreground hover:text-foreground', over === to && !here && 'bg-to text-on-badge')}>{part || 'All files'}</a></li>;
          })}</ol></nav>}
        {/* It keeps its room, or everything would jump at the first tick. */}
        <div role="group" aria-label="What's chosen" className={cn('flex shrink-0 items-center', !chosen.length && 'invisible')}>
          <span className="mr-1 text-sm whitespace-nowrap">{num(chosen.length)} chosen</span>
          {act('Preview what\'s chosen', Eye, () => look(chosen.find(opensIn), chosen), !chosen.some(opensIn) && 'invisible')}
          {act('Download', Download, () => download(id, chosen).then(clear, showError))}
          {connection.does.shares && act('Share', Share2, () => share(chosen))}
          {act('Move', FolderInput, () => setMoving({ items: chosen }))}
          {act('Delete', Trash2, () => askRemove(id, chosen, clear), 'text-destructive hover:text-destructive')}
          {act('Choose nothing', X, clear)}
        </div>
        <ViewSwitch value={view} onChange={(v) => setView(id, path, v)} />
        {room >= 54 && <Button size="icon" variant="ghost" className={cn('size-9', details && 'text-to')} aria-label="Details" aria-pressed={details} title={details ? 'Hide the details' : 'Show the details'} onClick={() => change({ details: !details })}><PanelRight aria-hidden="true" /></Button>}
      </div>
      <div className="browser-body" style={{ gridTemplateColumns: beside ? `minmax(0, 1fr) ${side}rem` : 'minmax(0, 1fr)' }}>
        <div key={path} style={{ '--way': `${way}px`, '--down': way ? '0px' : undefined }} {...(found ? {} : target(path))} onContextMenu={offer(emptyMenu)} onClick={(e) => { if (e.currentTarget.contains(e.target) && !e.target.closest('li, button, label')) clear(); }} className={cn(over === path && !found && 'outline-2 -outline-offset-2 outline-to')}>
          {error ? <div className="grid gap-4 p-6"><ErrorNote error={error} /><div>{connection.status === 'ok' && error.code !== 'token' ? <Button onClick={touch}>Try again</Button> : <Fix c={error.code === 'token' ? { ...connection, status: 'locked' } : connection} on={fix.on} />}</div>{fix.dialogs}</div> : !items || (text && !found) ? <Lines /> : !rows.length && filtered ? (
            <div className="grid min-h-72 place-content-center justify-items-center gap-3 p-6 text-center"><ListFilter className="size-8 text-muted-foreground" aria-hidden="true" /><p className="text-lg">Nothing here fits the filter</p><Button variant="outline" onClick={() => setFilter({})}>Show everything</Button></div>
          ) : !rows.length ? (
            <Empty title={found ? 'Nothing has that in its name' : 'This folder is empty'} text={!found && 'Drop files or folders here, or choose Upload at the top.'} />
          ) : <>
            <div className={cn('stick items-center border-b pl-3', view === 'list' ? cn('grid', colsOf(wide)) : 'flex gap-x-5')}>
              <label className="grid size-11 place-items-center"><input type="checkbox" className="size-4 accent-(--to)" aria-label="Choose everything" checked={chosen.length === rows.length} ref={(el) => { if (el) el.indeterminate = chosen.length > 0 && chosen.length < rows.length; }} onChange={(e) => (e.target.checked ? all() : clear())} /></label>
              {head('name', 'Name')}{(wide || view !== 'list') && head('bytes', 'Size', view === 'list' && 'text-right')}{(wide || view !== 'list') && head('modified', 'Changed', view === 'list' && 'pl-6')}{view === 'list' && <span />}
            </div>
            {view === 'grid' ? <Grid {...shared} id={id} cloud={cloud} /> : <List {...shared} id={id} wide={wide} />}
            {rows.length > shown && <div className="p-6"><Button variant="outline" onClick={() => setShown(shown + 1000)}>Show more, {num(rows.length - shown)} left</Button></div>}
          </>}
        </div>
        {beside && <DetailsPanel connection={connection} path={path} items={items} chosen={about} on={does} />}
        {beside && <Edge name="aside" side="right" width={side} least={ASIDE} most={() => widest} label="Width of the details" far={() => whole.current.getBoundingClientRect().right} onDrag={setDragged} className="after:left-1.5" style={{ right: `calc(${side}rem - .375rem)` }} />}
      </div>
      {over !== null && <p aria-hidden="true" className="pointer-events-none fixed bottom-16 left-1/2 z-40 max-w-[80vw] -translate-x-1/2 truncate border border-to bg-raised px-5 py-3 font-medium">{bringing ? 'Drop to upload to' : 'Drop to move to'} <span className="text-to">{over ? base(over) : name}</span></p>}
      {naming && <NameDialog id={id} folder={path} {...naming} onClose={() => setNaming(null)} onMade={(made) => { if (naming.kind === 'file' && opensIn(made)) visit(at('open', id, made.path)); }} />}
      {looking && <Preview id={id} {...looking} picked={picked} onTick={(item) => tick(item, { nativeEvent: {} })} onOpen={(item) => { setLooking(null); open(item); }} onClose={() => setLooking(null)} />}
      {coding && <QrDialog name={coding.name} url={coding.url} about={`${aboutLink(coding.limit)}.`} onClose={() => setCoding(null)} />}
      {sharing && <ShareDialog id={id} {...sharing} onClose={() => setSharing(null)} />}
      {asking !== null && <ShareDialog id={id} into={asking} onClose={() => setAsking(null)} />}
      {older && <VersionsDialog id={id} item={older} onClose={() => setOlder(null)} />}
      {linking && <LinkDialog id={id} item={linking} onClose={() => setLinking(null)} />}
      {moving && <MoveDialog id={id} {...moving} onClose={() => setMoving(null)} onMoved={clear} />}
    </section>
  );
}
