import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { ArrowUpRight, ChevronLeft, ChevronRight, Download, Save } from 'lucide-react';
import { api, at, set, showError, setUnsaved, tell, useApp, visit } from '@/lib/store';
import { base, download, editable, ending, isView, opensIn, parent, read, send, toText } from '@/lib/files';
import { convert } from '@/lib/to-pdf';
import { byName, listed, size } from '@/lib/format';
import { opened } from '@/lib/kept';
import { isCloud, kindOf } from '@/lib/kinds';
import { Act, Back, ErrorNote, Row, Screen, Segments, useWide } from '@/components/common/bits';
import { Dots } from '@/components/common/pixels';
import { FormDialog } from '@/components/connections/dialogs';
import { Field } from '@/components/common/bits';
import { Picture, Player, Tool } from '@/components/files/view';
import { Button } from '@/components/ui/button';

// Only loaded when a file is opened, so the app itself starts just as fast.
const Code = lazy(() => import('@/components/files/code').then((m) => ({ default: m.Code })));
const Word = lazy(() => import('@/components/files/word').then((m) => ({ default: m.Word })));
const Sheet = lazy(() => import('@/components/files/sheet').then((m) => ({ default: m.Sheet })));
const Pdf = lazy(() => import('@/components/files/pdf').then((m) => ({ default: m.Pdf })));
const Pages = lazy(() => import('@/components/files/pages').then((m) => ({ default: m.Pages })));
const Markdown = lazy(() => import('@/components/files/markdown').then((m) => ({ default: m.Markdown })));

/** What else can be looked at in the same folder, in the order in which the list showed it. */
function useBeside(id, path) {
  const { beside } = useApp();
  const folder = parent(path);
  const known = beside?.id === id && (beside.folder === folder || (beside.folder === null && beside.items.some((i) => i.path === path)));
  useEffect(() => {
    if (known) return;
    api('files/list', { id, path: folder }).then(({ items }) => set({ beside: { id, folder, items: [...items].sort(byName) } }), () => set({ beside: { id, folder, items: [] } }));
  }, [known]);
  return known ? beside.items : null;
}

export function OpenPage() {
  const { place: { id, path }, saved } = useApp();
  const [file, setFile] = useState(null);
  const [error, setError] = useState(null);
  const name = base(path);
  const connection = saved.find((c) => c.id === id);
  const items = useBeside(id, path);
  const item = items?.find((i) => i.path === path);
  // One of Google's own documents can have any name, so what the list says about it comes first.
  const kind = item?.online ? opensIn(item) : opensIn({ name, type: 'file', bytes: item?.bytes }) ?? opensIn({ name, type: 'file' });
  const sure = !isCloud(connection) || Boolean(items);
  const played = kind === 'video' || kind === 'audio';
  useEffect(() => {
    if (!sure || !kind || played) return undefined;
    let mine = true;
    read(id, path, kind === 'preview').then((f) => { if (mine) setFile(f); }, (e) => { if (mine) setError(e); });
    return () => { mine = false; };
  }, [sure, kind]);
  // Once it's really there. What the list knows about it comes along, for its icon.
  const known = Boolean(items);
  useEffect(() => { if (known && (file || (played && item))) opened(id, item ?? { path, name, type: 'file' }); }, [known, Boolean(file)]);
  const views = isView(kind) ? (items ?? []).filter((i) => isView(opensIn(i))) : [];
  const here = views.findIndex((i) => i.path === path);
  const step = (by) => { const to = here >= 0 && views[here + by]; if (to) visit(at('open', id, to.path)); };
  const back = () => visit(at('files', id, parent(path)));
  const press = useRef(null);
  press.current = (e) => {
    if (!isView(kind) || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || document.querySelector('[data-editing]') || e.target.closest?.('input, textarea, select, video, audio, [contenteditable=true], [role=menu], [role=dialog], [role=alertdialog], [role=radiogroup]')) return;
    if (e.key === 'ArrowLeft') step(-1); else if (e.key === 'ArrowRight') step(1); else if (e.key === 'Escape') back(); else return;
    e.preventDefault();
  };
  useEffect(() => { const run = (e) => press.current(e); window.addEventListener('keydown', run); return () => window.removeEventListener('keydown', run); }, []);
  const bar = (children, about) => (
    <header className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b px-6 py-2">
      <Back onBack={back}>{parent(path) ? base(parent(path)) : connection?.name ?? 'Files'}</Back>
      <div className="min-w-0 flex-1 basis-60"><h1 className="truncate text-lg font-semibold" title={path}>{name}</h1></div>
      {about}
      {views.length > 1 && <div className="flex items-center"><Tool label="File before" title="File before (left arrow)" Icon={ChevronLeft} disabled={here <= 0} onClick={() => step(-1)} /><span className="text-sm whitespace-nowrap text-muted-foreground tabular-nums">{here + 1} of {views.length}</span><Tool label="Next file" title="Next file (right arrow)" Icon={ChevronRight} disabled={here === views.length - 1} onClick={() => step(1)} /></div>}
      <Row className="gap-2">{children}</Row>
    </header>
  );
  const get = <Button size="sm" variant="outline" onClick={() => download(id, [item ?? { path, name, type: 'file', bytes: file?.bytes.length }]).catch(showError)}><Download aria-hidden="true" />Download</Button>;
  const text = file && kind === 'text' ? toText(file.bytes) : null;
  const opening = <p className="flex items-center gap-3 p-6"><Dots />Opening…</p>;
  const about = file && <span className="text-sm text-muted-foreground">{size(file.bytes.length)}</span>;
  let page;
  if (error) page = <>{bar(null)}<div className="p-6"><ErrorNote error={error} /></div></>;
  else if (!sure) page = <>{bar(null)}{opening}</>;
  else if (!kind) page = <>{bar(get)}<div className="p-6"><ErrorNote error={{ title: 'This kind of file can\'t be opened here', fix: 'Download it to open it with another program.' }} /></div></>;
  else if (played) page = <>{bar(get)}<Player id={id} path={path} name={name} kind={kind} /></>;
  else if (!file) page = <>{bar(null)}{opening}</>;
  else if (kind === 'picture') page = <>{bar(get, about)}<Picture name={name} bytes={file.bytes} /></>;
  else if (kind === 'pdf') page = <PdfFile id={id} path={path} name={name} first={file} files={(items ?? []).filter((i) => i.path !== path && opensIn(i) === 'pdf')} bar={bar} get={get} onError={setError} />;
  else if (kind === 'preview') page = <>{bar(<>{get}{item.web && <Button asChild size="sm"><a href={item.web} target="_blank" rel="noreferrer"><ArrowUpRight aria-hidden="true" />Edit in {kindOf(connection).name}</a></Button>}</>, <span className="text-sm text-muted-foreground">Only for reading</span>)}<Suspense fallback={opening}><Pdf name={name} bytes={file.bytes} onError={setError} /></Suspense></>;
  else if (kind === 'pages') page = <PagesFile id={id} path={path} name={name} bytes={file.bytes} bar={bar} get={get} />;
  else if (kind === 'word' || kind === 'sheet') page = <OfficeFile id={id} path={path} name={name} kind={kind} first={file} bar={bar} get={get} />;
  else if (!text) page = <>{bar(get)}<div className="p-6"><ErrorNote error={{ title: 'This file can\'t be edited here', detail: 'It isn\'t plain text, or it uses an old way of writing letters that would be damaged by saving.', fix: 'Download it, and open it with another program.' }} /></div></>;
  else page = <TextFile key="text" id={id} path={path} name={name} first={file} start={text} bar={bar} get={get} />;
  return <Screen>{page}</Screen>;
}

const SaveButton = ({ save }) => { const { unsaved } = useApp(); return <Act size="sm" busy="Saving…" disabled={!unsaved} onAct={save}><Save aria-hidden="true" />Save</Act>; };
const Saved = () => { const { unsaved } = useApp(); return <span className="text-sm text-muted-foreground" role="status">{unsaved ? 'Not saved yet' : 'Saved'}</span>; };

/**
 * What every editor needs to save. `make` gives `{ body }`, along with `lost` for what the file has that couldn't be kept.
 * Such a file is never saved over the one that was opened.
 */
function useSaving({ id, path, name, first, make }) {
  const [copying, setCopying] = useState(null);
  const version = useRef(first.version), saving = useRef(null);
  const count = useRef(0); // Counts changes, so what's typed while saving still counts as unsaved.
  useEffect(() => () => setUnsaved(null), []);
  const changed = () => { count.current++; setUnsaved(name); };
  const save = () => {
    saving.current ??= (async () => {
      const { body, lost = [] } = await make();
      const before = count.current;
      if (lost.length) { setCopying({ lost }); return; }
      const made = await send(body, { id, path, conflict: 'replace', version: version.current ?? undefined, quiet: true });
      version.current = made.version;
      if (count.current === before) setUnsaved(null);
      tell('Saved');
    })().catch((err) => { if (err.code === 'changed') setCopying({}); else showError(err.title ? err : { title: 'This couldn\'t be saved', detail: String(err?.message ?? err), fix: 'What you changed is still here. Try again, or copy it to another file.' }); }).finally(() => { saving.current = null; });
    return saving.current;
  };
  const latest = useRef(save);
  latest.current = save;
  // Wherever the focus is.
  useEffect(() => { const press = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && !e.defaultPrevented) { e.preventDefault(); latest.current(); } }; window.addEventListener('keydown', press); return () => window.removeEventListener('keydown', press); }, []);
  return { changed, save, copy: copying && <SaveCopy id={id} path={path} name={name} lost={copying.lost} make={make} onClose={() => setCopying(null)} /> };
}

function PdfFile({ id, path, name, first, files, bar, get, onError }) {
  const bytes = useRef(null);
  const [note, setNote] = useState(null);
  const { changed, save, copy } = useSaving({ id, path, name, first, make: () => bytes.current() });
  return (
    <>
      {bar(<>{get}<SaveButton save={save} /></>, <Saved />)}
      {note && <p className="border-b bg-raised px-6 py-2 text-sm">{note}</p>}
      <Suspense fallback={<p className="flex items-center gap-3 p-6"><Dots />Opening…</p>}><Pdf name={name} bytes={first.bytes} onError={onError} edit={{ id, files, onReady: (make) => { bytes.current = make; }, onChange: changed, onNote: setNote }} /></Suspense>
      {copy}
    </>
  );
}

/** Other documents are only read here. The ones that Word or Excel files can hold get a copy that can be edited. */
function PagesFile({ id, path, name, bytes, because, bar, get }) {
  const [error, setError] = useState(null);
  const to = because ? null : editable(name);
  const copy = async () => {
    const body = await convert(name, bytes, to);
    const made = await send(new Blob([body]), { id, path: `${path.slice(0, path.length - ending(name).length)}${to}`, conflict: 'keep', quiet: true });
    tell(`${base(made.path)} is a copy that you can edit`);
    visit(at('open', id, made.path));
  };
  if (error) return <>{bar(get)}<div className="p-6"><ErrorNote error={error} /></div></>;
  return (
    <>
      {bar(<>{get}{to && <Act size="sm" busy="Making a copy…" onAct={copy} onError={showError}>Edit a copy</Act>}</>, <span className="text-sm text-muted-foreground">Only for reading</span>)}
      <Suspense fallback={<p className="flex items-center gap-3 p-6"><Dots />Opening…</p>}><Pages name={name} bytes={bytes} because={because} onError={setError} /></Suspense>
    </>
  );
}

function OfficeFile({ id, path, name, kind, first, bar, get }) {
  const bytes = useRef(null);
  const [error, setError] = useState(null);
  const [note, setNote] = useState(null);
  const { changed, save, copy } = useSaving({ id, path, name, first, make: () => bytes.current() });
  const Editor = kind === 'word' ? Word : Sheet;
  // Its pages may still be readable, for example when it's in an older format than its name says.
  if (error) return <PagesFile id={id} path={path} name={name} bytes={first.bytes} because={error} bar={bar} get={get} />;
  return (
    <>
      {bar(<>{get}<SaveButton save={save} /></>, <Saved />)}
      {note && <p className="border-b bg-raised px-6 py-2 text-sm">{note}</p>}
      <Suspense fallback={<p className="flex items-center gap-3 p-6"><Dots />Opening…</p>}>
        <div className="relative min-h-80 flex-1 overflow-hidden"><Editor name={name} bytes={first.bytes} onReady={(make) => { bytes.current = make; }} onChange={changed} onNote={setNote} onError={setError} /></div>
      </Suspense>
      {copy}
    </>
  );
}

function TextFile({ id, path, name, first, start, bar, get }) {
  const isMarkdown = /\.(md|markdown)$/i.test(name);
  const both = useWide(80);
  const [view, setView] = useState('both');
  const [seen, setSeen] = useState(start.text);
  const text = useRef(() => start.text);
  const timer = useRef(null);
  const { changed, save, copy } = useSaving({ id, path, name, first, make: () => ({ body: new Blob([start.mark + text.current()]) }) });
  const typed = () => { changed(); if (isMarkdown) { clearTimeout(timer.current); timer.current = setTimeout(() => setSeen(text.current()), 200); } };
  const views = view === 'both' && !both ? 'text' : view;
  return (
    <>
      {bar(<>{get}<SaveButton save={save} /></>, <>
        <Saved />
        {isMarkdown && <Segments label="Show" value={views} onChange={setView} options={[['text', 'Text'], ...(both ? [['both', 'Both']] : []), ['read', 'Reading']]} />}
      </>)}
      <Suspense fallback={<p className="flex items-center gap-3 p-6"><Dots />Opening…</p>}>
        <div className="grid min-h-0 flex-1" style={{ gridTemplateColumns: isMarkdown && views === 'both' ? 'minmax(0, 1fr) minmax(0, 1fr)' : 'minmax(0, 1fr)' }}>
          <div className={isMarkdown && views === 'read' ? 'hidden' : 'min-h-0 min-w-0'}><Code name={name} text={start.text} separator={start.separator} onReady={(f) => { text.current = f; }} onChange={typed} onSave={save} /></div>
          {isMarkdown && views !== 'text' && <div className="min-h-0 overflow-y-auto border-l"><Markdown text={seen} /></div>}
        </div>
      </Suspense>
      {copy}
    </>
  );
}

/** When the file can't be saved over: somebody else changed it, or it has something that would get lost. This one gets a name of its own. */
function SaveCopy({ id, path, name, lost, make, onClose }) {
  const dot = name.lastIndexOf('.');
  const [as, setAs] = useState(dot > 0 ? `${name.slice(0, dot)} (mine)${name.slice(dot)}` : `${name} (mine)`);
  return (
    <FormDialog title={lost ? 'Some of this file can\'t be kept' : 'This file was changed meanwhile'} yes="Save a copy" busyText="Saving…" ready={Boolean(as.trim()) && as.trim() !== name} onClose={onClose}
      about={lost ? `It has ${listed(lost)}, and what you changed can't be saved along with that here. A copy would be without it. The file itself stays as it was. Or go back and undo the change.` : 'Somebody else saved it, or it was moved or deleted. Save yours under another name, so nothing is lost.'}
      onSave={async () => { const folder = parent(path); const { body } = await make(); const made = await send(body, { id, path: folder ? `${folder}/${as.trim()}` : as.trim(), quiet: true }); setUnsaved(null); tell('Saved as a copy'); visit(at('open', id, made.path)); }}>
      <Field label="Name" maxLength={180} value={as} onChange={(e) => setAs(e.target.value)} />
    </FormDialog>
  );
}
