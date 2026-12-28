import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Download, Save } from 'lucide-react';
import { at, showError, setUnsaved, tell, useApp, visit } from '@/lib/store';
import { base, download, opensIn, parent, pictureType, read, send } from '@/lib/files';
import { listed, size } from '@/lib/format';
import { Act, Back, ErrorNote, Row, Screen, Segments, useWide } from '@/components/common/bits';
import { Dots } from '@/components/common/pixels';
import { FormDialog } from '@/components/connections/dialogs';
import { Field } from '@/components/common/bits';
import { Button } from '@/components/ui/button';

// Only loaded when a file is opened, so the app itself starts just as fast.
const Code = lazy(() => import('@/components/files/code').then((m) => ({ default: m.Code })));
const Word = lazy(() => import('@/components/files/word').then((m) => ({ default: m.Word })));
const Sheet = lazy(() => import('@/components/files/sheet').then((m) => ({ default: m.Sheet })));
const Markdown = lazy(() => import('@/components/files/markdown').then((m) => ({ default: m.Markdown })));

const MARK = '\ufeff'; // Some programs put this in front of a text. It's kept, but not shown.
/** Text as it can be edited, or null when it isn't UTF-8: saving that would damage it. */
function toText(bytes) {
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); } catch { return null; }
  if (text.includes('\0')) return null;
  const mark = text.startsWith(MARK) ? MARK : '';
  text = text.slice(mark.length);
  // A file with both kinds of line ends keeps each of them where it is.
  const windows = text.includes('\r\n') && !/(^|[^\r])\n|\r(?!\n)/.test(text);
  return { text, mark, separator: windows ? '\r\n' : '\n' };
}

export function OpenPage() {
  const { place: { id, path }, saved } = useApp();
  const [file, setFile] = useState(null);
  const [error, setError] = useState(null);
  const name = base(path);
  const kind = opensIn({ name, type: 'file' });
  const where = saved.find((c) => c.id === id)?.name;
  useEffect(() => {
    let mine = true;
    read(id, path).then((f) => { if (mine) setFile(f); }, (e) => { if (mine) setError(e); });
    return () => { mine = false; };
  }, []);
  const back = () => visit(at('files', id, parent(path)));
  const bar = (children, about) => (
    <header className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b px-6 py-2">
      <Back onBack={back}>{parent(path) ? base(parent(path)) : where ?? 'Files'}</Back>
      <div className="min-w-0 flex-1 basis-60"><h1 className="truncate text-lg font-semibold" title={path}>{name}</h1></div>
      {about}<Row className="gap-2">{children}</Row>
    </header>
  );
  const get = <Button size="sm" variant="outline" onClick={() => download(id, [{ path, name, type: 'file', bytes: file?.bytes.length }]).catch(showError)}><Download aria-hidden="true" />Download</Button>;
  const text = file && kind === 'text' ? toText(file.bytes) : null;
  return (
    <Screen>
      {error || !file || !kind || (kind === 'text' && !text) ? <>{bar(!error && get)}<div className="p-6">{error ? <ErrorNote error={error} /> : !file ? <p className="flex items-center gap-3"><Dots />Opening…</p> : <ErrorNote error={{ title: 'This file can\'t be edited here', detail: 'It isn\'t plain text, or it uses an old way of writing letters that would be damaged by saving.', fix: 'Download it, and open it with another program.' }} />}</div></>
        : kind === 'picture' ? <>{bar(get, <span className="text-sm text-muted-foreground">{size(file.bytes.length)}</span>)}<Picture name={name} bytes={file.bytes} /></>
          : kind === 'word' || kind === 'sheet' ? <OfficeFile id={id} path={path} name={name} kind={kind} first={file} bar={bar} get={get} />
            : <TextFile key="text" id={id} path={path} name={name} first={file} start={text} bar={bar} get={get} />}
    </Screen>
  );
}

function Picture({ name, bytes }) {
  const [url, setUrl] = useState(null);
  const [bad, setBad] = useState(false);
  useEffect(() => { const made = URL.createObjectURL(new Blob([bytes], { type: pictureType(name) })); setUrl(made); return () => URL.revokeObjectURL(made); }, [bytes]);
  return <div className="grid min-h-0 flex-1 place-items-center overflow-auto bg-sunken p-6">{bad ? <p>This picture can't be shown. It may be damaged.</p> : url && <img src={url} alt={name} className="max-h-full max-w-full object-contain" onError={() => setBad(true)} />}</div>;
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

function OfficeFile({ id, path, name, kind, first, bar, get }) {
  const bytes = useRef(null);
  const [error, setError] = useState(null);
  const [note, setNote] = useState(null);
  const { changed, save, copy } = useSaving({ id, path, name, first, make: () => bytes.current() });
  const Editor = kind === 'word' ? Word : Sheet;
  if (error) return <>{bar(get)}<div className="p-6"><ErrorNote error={error} /></div></>;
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
