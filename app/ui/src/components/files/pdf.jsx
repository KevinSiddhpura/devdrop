// Reading PDF files, with PDF.js, the reader of Firefox. Scripts in a PDF never run.
import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, MoveHorizontal, PanelLeft, RotateCw, Square, ZoomIn, ZoomOut } from 'lucide-react';
import { AnnotationMode, getDocument, GlobalWorkerOptions, PasswordResponses } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { EventBus, LinkTarget, PDFFindController, PDFLinkService, PDFViewer } from 'pdfjs-dist/web/pdf_viewer.mjs';
import 'pdfjs-dist/web/pdf_viewer.css';
import { cn } from 'cn';
import { num } from '@/lib/format';
import { Field, useWide } from '@/components/common/bits';
import { Dots } from '@/components/common/pixels';
import { FormDialog } from '@/components/connections/dialogs';
import { Tool } from '@/components/files/view';
import { Input } from '@/components/ui/input';

GlobalWorkerOptions.workerSrc = workerUrl;
const EXTRAS = { cMapUrl: '/pdf/cmaps/', cMapPacked: true, iccUrl: '/pdf/iccs/', standardFontDataUrl: '/pdf/standard_fonts/', wasmUrl: '/pdf/wasm/' };
const WIDE = 128; // A small page in the list, in pixels.

/** One small page. It's drawn once it comes into view. */
function Small({ doc, n, shape, here, onGo }) {
  const box = useRef(null);
  const canvas = useRef(null);
  useEffect(() => {
    let task;
    let gone = false;
    const eye = new IntersectionObserver(async ([seen]) => {
      if (!seen.isIntersecting) return;
      eye.disconnect();
      try {
        const page = await doc.getPage(n);
        if (gone) return;
        const viewport = page.getViewport({ scale: (WIDE * window.devicePixelRatio) / page.getViewport({ scale: 1 }).width });
        Object.assign(canvas.current, { width: viewport.width, height: viewport.height });
        task = page.render({ canvas: canvas.current, viewport });
        await task.promise;
      } catch { /* The page itself says what's wrong. */ }
    }, { rootMargin: '300px' });
    eye.observe(box.current);
    return () => { gone = true; eye.disconnect(); task?.cancel(); };
  }, [doc, n]);
  useEffect(() => { if (here) box.current.scrollIntoView({ block: 'nearest' }); }, [here]);
  return (
    <li><button ref={box} type="button" aria-label={`Page ${n}`} aria-current={here ? 'page' : undefined} className="grid w-full justify-items-center gap-1 px-3 py-2 hover:bg-raised" onClick={onGo}>
      <canvas ref={canvas} aria-hidden="true" className={cn('bg-white outline-2 outline-offset-2', here ? 'outline-to' : 'outline-transparent')} style={{ width: WIDE, minHeight: WIDE * shape }} /><span className={cn('text-xs tabular-nums', !here && 'text-muted-foreground')}>{n}</span>
    </button></li>
  );
}

export function Pdf({ name, bytes, onError }) {
  const container = useRef(null);
  const parts = useRef(null); // { viewer, bus }
  const finder = useRef(null);
  const [doc, setDoc] = useState(null);
  const [shape, setShape] = useState(1.414);
  const [page, setPage] = useState(1);
  const [typed, setTyped] = useState(null);
  const [scale, setScale] = useState(1);
  const [text, setText] = useState('');
  const [matches, setMatches] = useState(null);
  const [locked, setLocked] = useState(null); // What to give the password to.
  const room = useWide(64);
  const [pages, setPages] = useState(room);

  useEffect(() => {
    const bus = new EventBus();
    const links = new PDFLinkService({ eventBus: bus, externalLinkTarget: LinkTarget.BLANK, externalLinkRel: 'noopener noreferrer nofollow' });
    const find = new PDFFindController({ eventBus: bus, linkService: links });
    const viewer = new PDFViewer({ container: container.current, eventBus: bus, linkService: links, findController: find, annotationMode: AnnotationMode.ENABLE });
    links.setViewer(viewer);
    parts.current = { viewer, bus };
    bus.on('pagesinit', () => { viewer.currentScaleValue = 'auto'; });
    // The width changes with the window and the list of small pages.
    const eye = new ResizeObserver(() => { const now = viewer.currentScaleValue; if (viewer.pagesCount && ['auto', 'page-width', 'page-fit'].includes(now)) viewer.currentScaleValue = now; });
    eye.observe(container.current);
    bus.on('pagechanging', (e) => setPage(e.pageNumber));
    bus.on('scalechanging', (e) => setScale(e.scale));
    const count = ({ matchesCount }) => setMatches(matchesCount);
    bus.on('updatefindmatchescount', count);
    bus.on('updatefindcontrolstate', count);
    const task = getDocument({ data: bytes.slice(), ...EXTRAS });
    let gone = false;
    task.onPassword = (use, why) => setLocked({ use, wrong: why === PasswordResponses.INCORRECT_PASSWORD });
    task.promise.then(async (d) => {
      const { width, height } = (await d.getPage(1)).getViewport({ scale: 1 });
      if (gone) return;
      setShape(height / width);
      setDoc(d);
      viewer.setDocument(d);
      links.setDocument(d, null);
      container.current.focus({ preventScroll: true });
    }).catch((err) => { if (!gone) onError({ title: 'This PDF can\'t be opened here', detail: err.name === 'InvalidPDFException' ? 'It may be damaged.' : String(err.message ?? err), fix: 'Download it, and try another program.' }); });
    return () => { gone = true; eye.disconnect(); viewer.setDocument(null); links.setDocument(null, null); viewer.cleanup(); task.destroy(); };
  }, [bytes]);

  const look = (query, more = {}) => parts.current.bus.dispatch('find', { source: null, type: '', query, caseSensitive: false, entireWord: false, highlightAll: true, findPrevious: false, matchDiacritics: false, ...more });
  const next = (back) => text && look(text, { type: 'again', findPrevious: back });
  useEffect(() => {
    const press = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); finder.current.select(); } };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, []);
  const go = (n) => { if (n >= 1 && n <= doc.numPages) parts.current.viewer.currentPageNumber = n; };
  const { viewer } = parts.current ?? {};
  const small = pages && doc;
  return (
    <>
      <div role="toolbar" aria-label="Reading" className="flex min-h-11 flex-wrap items-center gap-x-1 border-b px-3 py-1 text-sm">
        <Tool label={pages ? 'Hide the small pages' : 'Show small pages'} Icon={PanelLeft} aria-pressed={pages} onClick={() => setPages(!pages)} />
        <Tool label="Page before" Icon={ChevronUp} disabled={!doc || page <= 1} onClick={() => go(page - 1)} /><Tool label="Next page" Icon={ChevronDown} disabled={!doc || page >= doc.numPages} onClick={() => go(page + 1)} />
        <form className="flex items-center gap-2 px-2" onSubmit={(e) => { e.preventDefault(); go(Number(typed)); setTyped(null); container.current.focus(); }}>
          <Input aria-label="Page" inputMode="numeric" className="h-8 min-h-8 w-14 text-center text-sm" disabled={!doc} value={typed ?? page} onChange={(e) => setTyped(e.target.value)} onBlur={() => setTyped(null)} /><span className="whitespace-nowrap text-muted-foreground tabular-nums">of {doc ? num(doc.numPages) : '…'}</span>
        </form>
        <Tool label="Zoom out" Icon={ZoomOut} disabled={!doc} onClick={() => viewer.decreaseScale()} /><span className="w-12 text-center tabular-nums">{Math.round(scale * 100)}%</span><Tool label="Zoom in" Icon={ZoomIn} disabled={!doc} onClick={() => viewer.increaseScale()} />
        <Tool label="Fit the width" Icon={MoveHorizontal} disabled={!doc} onClick={() => { viewer.currentScaleValue = 'page-width'; }} /><Tool label="Show a whole page" Icon={Square} disabled={!doc} onClick={() => { viewer.currentScaleValue = 'page-fit'; }} /><Tool label="Turn" Icon={RotateCw} disabled={!doc} onClick={() => { viewer.pagesRotation += 90; }} />
        <form role="search" className="ml-auto flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); next(false); }}>
          <span role="status" className="px-2 whitespace-nowrap text-muted-foreground tabular-nums">{text && matches ? (matches.total ? `${num(matches.current)} of ${num(matches.total)}` : 'Not found') : ''}</span>
          <Input ref={finder} type="search" aria-label="Search in this file" placeholder="Search in this file" className="h-8 min-h-8 w-52 text-sm" disabled={!doc} value={text} onChange={(e) => { setText(e.target.value); setMatches(null); look(e.target.value); }} onKeyDown={(e) => { if (e.key === 'Enter' && e.shiftKey) { e.preventDefault(); next(true); } }} />
          <Tool type="button" label="Found before" Icon={ChevronUp} disabled={!matches?.total} onClick={() => next(true)} /><Tool type="button" label="Next found" Icon={ChevronDown} disabled={!matches?.total} onClick={() => next(false)} />
        </form>
      </div>
      <div className="flex min-h-[70vh] flex-1 in-[.screen]:min-h-0">
        {small && <nav aria-label="Pages" className="w-44 shrink-0 overflow-y-auto border-r"><ol>{Array.from({ length: doc.numPages }, (_, i) => <Small key={i} doc={doc} n={i + 1} shape={shape} here={page === i + 1} onGo={() => go(i + 1)} />)}</ol></nav>}
        <div className="relative min-w-0 flex-1 bg-sunken">
          <div ref={container} tabIndex={0} aria-label={name} role="document" className="pdf-pages absolute inset-0 overflow-auto outline-none"><div className="pdfViewer" /></div>
          {!doc && !locked && <p className="absolute inset-0 flex items-start gap-3 p-6"><Dots />Opening…</p>}
        </div>
      </div>
      {locked && <Password name={name} wrong={locked.wrong} onUse={(word) => { setLocked(null); locked.use(word); }} onClose={() => { setLocked(null); onError({ title: 'This PDF has a password', fix: 'Open it again to type it.' }); }} />}
    </>
  );
}

function Password({ name, wrong, onUse, onClose }) {
  const [word, setWord] = useState('');
  const given = useRef(false);
  return <FormDialog title="This PDF has a password" about={wrong ? 'That wasn\'t it. Try again.' : `${name} only opens with it. DevDrop doesn't keep it.`} yes="Open" ready={Boolean(word)} onClose={() => { if (!given.current) onClose(); }} onSave={async () => { given.current = true; onUse(word); }}><Field label="Password" type="password" autoFocus value={word} onChange={(e) => setWord(e.target.value)} /></FormDialog>;
}
