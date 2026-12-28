import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Download, Save } from 'lucide-react';
import { at, showError, setUnsaved, tell, useApp, visit } from '@/lib/store';
import { base, download, opensIn, parent, pictureType, read, send } from '@/lib/files';
import { size } from '@/lib/format';
import { Act, Back, ErrorNote, Row, Screen, Segments, useWide } from '@/components/common/bits';
import { Dots } from '@/components/common/pixels';
import { FormDialog } from '@/components/connections/dialogs';
import { Field } from '@/components/common/bits';
import { Button } from '@/components/ui/button';

// Only loaded when a file is opened, so the app itself starts just as fast.
const Code = lazy(() => import('@/components/files/code').then((m) => ({ default: m.Code })));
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

function TextFile({ id, path, name, first, start, bar, get }) {
  const { unsaved } = useApp();
  const isMarkdown = /\.(md|markdown)$/i.test(name);
  const both = useWide(80);
  const [view, setView] = useState('both');
  const [seen, setSeen] = useState(start.text);
  const [copying, setCopying] = useState(false);
  const version = useRef(first.version);
  const text = useRef(() => start.text);
  const saving = useRef(null);
  const typed = useRef(0); // Counts changes, so what's typed while saving still counts as unsaved.
  useEffect(() => () => setUnsaved(null), []);
  const timer = useRef(null);
  const changed = () => { typed.current++; setUnsaved(name); if (isMarkdown) { clearTimeout(timer.current); timer.current = setTimeout(() => setSeen(text.current()), 200); } };
  const body = () => new Blob([start.mark + text.current()]);
  const save = () => {
    saving.current ??= (async () => {
      const before = typed.current;
      const made = await send(body(), { id, path, conflict: 'replace', version: version.current ?? undefined, quiet: true });
      version.current = made.version;
      if (typed.current === before) setUnsaved(null);
      tell('Saved');
    })().catch((err) => { if (err.code === 'changed') setCopying(true); else showError(err); }).finally(() => { saving.current = null; });
    return saving.current;
  };
  const latest = useRef(save);
  latest.current = save;
  // Also when the text itself doesn't have the focus.
  useEffect(() => { const press = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && !e.defaultPrevented) { e.preventDefault(); latest.current(); } }; window.addEventListener('keydown', press); return () => window.removeEventListener('keydown', press); }, []);
  const views = view === 'both' && !both ? 'text' : view;
  return (
    <>
      {bar(<>{get}<Act size="sm" busy="Saving…" disabled={!unsaved} onAct={save}><Save aria-hidden="true" />Save</Act></>, <>
        <span className="text-sm text-muted-foreground" role="status">{unsaved ? 'Not saved yet' : 'Saved'}</span>
        {isMarkdown && <Segments label="Show" value={views} onChange={setView} options={[['text', 'Text'], ...(both ? [['both', 'Both']] : []), ['read', 'Reading']]} />}
      </>)}
      <Suspense fallback={<p className="flex items-center gap-3 p-6"><Dots />Opening…</p>}>
        <div className="grid min-h-0 flex-1" style={{ gridTemplateColumns: isMarkdown && views === 'both' ? 'minmax(0, 1fr) minmax(0, 1fr)' : 'minmax(0, 1fr)' }}>
          <div className={isMarkdown && views === 'read' ? 'hidden' : 'min-h-0 min-w-0'}><Code name={name} text={start.text} separator={start.separator} onReady={(f) => { text.current = f; }} onChange={changed} onSave={save} /></div>
          {isMarkdown && views !== 'text' && <div className="min-h-0 overflow-y-auto border-l"><Markdown text={seen} /></div>}
        </div>
      </Suspense>
      {copying && <SaveCopy id={id} path={path} name={name} body={body} onClose={() => setCopying(false)} />}
    </>
  );
}

/** Somebody else saved the file meanwhile. Nothing is lost: this one gets a name of its own. */
function SaveCopy({ id, path, name, body, onClose }) {
  const dot = name.lastIndexOf('.');
  const [as, setAs] = useState(dot > 0 ? `${name.slice(0, dot)} (mine)${name.slice(dot)}` : `${name} (mine)`);
  return (
    <FormDialog title="This file was changed meanwhile" about="Somebody else saved it, or it was moved or deleted. Save yours under another name, so nothing is lost." yes="Save a copy" busyText="Saving…" ready={Boolean(as.trim())} onClose={onClose}
      onSave={async () => { const folder = parent(path); const made = await send(body(), { id, path: folder ? `${folder}/${as.trim()}` : as.trim(), quiet: true }); setUnsaved(null); tell('Saved as a copy'); visit(at('open', id, made.path)); }}>
      <Field label="Name" maxLength={180} value={as} onChange={(e) => setAs(e.target.value)} />
    </FormDialog>
  );
}
