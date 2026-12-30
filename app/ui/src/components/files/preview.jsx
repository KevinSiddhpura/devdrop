// A quick look at files in a window above the list, without leaving it. Nothing can be changed in here except what's ticked.
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { opensIn, read, toText } from '@/lib/files';
import { num } from '@/lib/format';
import { ErrorNote } from '@/components/common/bits';
import { Opening } from '@/components/common/pixels';
import { Picture, Player, Tool } from '@/components/files/view';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';

const Code = lazy(() => import('@/components/files/code').then((m) => ({ default: m.Code })));
const Word = lazy(() => import('@/components/files/word').then((m) => ({ default: m.Word })));
const Sheet = lazy(() => import('@/components/files/sheet').then((m) => ({ default: m.Sheet })));
const Pdf = lazy(() => import('@/components/files/pdf').then((m) => ({ default: m.Pdf })));
const Pages = lazy(() => import('@/components/files/pages').then((m) => ({ default: m.Pages })));
const Markdown = lazy(() => import('@/components/files/markdown').then((m) => ({ default: m.Markdown })));

function Look({ id, item }) {
  const { name, path } = item;
  const kind = opensIn(item);
  const [file, setFile] = useState(null);
  const [error, setError] = useState(null);
  const [because, setBecause] = useState(null); // Why the editor for it doesn't take it.
  const played = kind === 'video' || kind === 'audio';
  useEffect(() => {
    if (played) return undefined;
    let mine = true;
    read(id, path, kind === 'preview', item.old).then((f) => mine && setFile(f), (e) => mine && setError(e));
    return () => { mine = false; };
  }, []);
  const opening = <Opening />;
  if (error) return <div className="p-6"><ErrorNote error={error} /></div>;
  if (played) return <Player id={id} path={path} name={name} kind={kind} />;
  if (!file) return opening;
  const { bytes } = file;
  if (kind === 'picture') return <Picture name={name} bytes={bytes} />;
  const page = () => {
    if (kind === 'pdf' || kind === 'preview') return <Pdf name={name} bytes={bytes} onError={setError} plain />;
    if (kind === 'pages' || because) return <Pages name={name} bytes={bytes} because={because} onError={setError} plain />;
    if (kind === 'word' || kind === 'sheet') { const Kind = kind === 'word' ? Word : Sheet; return <div className="relative min-h-0 flex-1 overflow-hidden"><Kind bytes={bytes} onError={setBecause} readOnly /></div>; }
    const text = toText(bytes);
    if (!text) return <p className="p-6">This isn't plain text, so it can't be shown here.</p>;
    return <div className="min-h-0 flex-1 overflow-y-auto">{/\.(md|markdown)$/i.test(name) ? <Markdown text={text.text} /> : <Code name={name} text={text.text} separator={text.separator} readOnly />}</div>;
  };
  return <Suspense fallback={opening}>{page()}</Suspense>;
}

/** Without `onTick` and `onOpen`, there's nothing to do but look. `items` are what can be looked at one after another, and `first` is where it begins. `picked` are the paths that are ticked. */
export function Preview({ id, items, first, picked, onTick, onOpen, onClose }) {
  const [here, setHere] = useState(Math.max(0, items.findIndex((i) => i.path === first.path)));
  const item = items[here];
  const step = (by) => { if (items[here + by]) setHere(here + by); };
  const arrow = ['video', 'audio'].includes(opensIn(item)) ? 'Ctrl+' : ''; // The arrows alone skip in it.
  const press = useRef(null);
  press.current = (e) => {
    if (e.altKey || e.shiftKey || document.fullscreenElement || !['ArrowLeft', 'ArrowRight'].includes(e.key) || e.target.closest?.('input:not([type=checkbox]), textarea, select, .cm-editor, [data-keys]')) return;
    e.preventDefault();
    step(e.key === 'ArrowLeft' ? -1 : 1);
  };
  useEffect(() => { const run = (e) => press.current(e); window.addEventListener('keydown', run); return () => window.removeEventListener('keydown', run); }, []);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent calm aria-describedby={undefined} className="flex h-[90vh] max-h-none w-[94vw] max-w-6xl flex-col gap-0 overflow-hidden p-0">
        <header className="flex min-h-16 flex-wrap items-center gap-x-4 gap-y-1 border-b py-2 pr-16 pl-6">
          <DialogTitle className="min-w-0 flex-1 basis-40 truncate pr-0 text-lg" title={item.path}>{item.name}</DialogTitle>
          {items.length > 1 && <div className="flex items-center"><Tool label="File before" title={`File before (${arrow}left arrow)`} Icon={ChevronLeft} disabled={!here} onClick={() => step(-1)} /><span className="text-sm whitespace-nowrap text-muted-foreground tabular-nums">{num(here + 1)} of {num(items.length)}</span><Tool label="Next file" title={`Next file (${arrow}right arrow)`} Icon={ChevronRight} disabled={here === items.length - 1} onClick={() => step(1)} /></div>}
          {onTick && <label className="flex min-h-9 cursor-pointer items-center gap-2 border px-3"><input type="checkbox" className="size-4 accent-(--to)" checked={picked.has(item.path)} onChange={() => onTick(item)} />Chosen</label>}
          {onOpen && <Button size="sm" variant="outline" onClick={() => onOpen(item)}>Open</Button>}
        </header>
        <div key={item.path} className="screen relative">{<Look id={id} item={item} />}</div>
      </DialogContent>
    </Dialog>
  );
}
