// Reading and changing PDF files, with PDF.js, the reader of Firefox. Scripts in a PDF never run.
import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, ChevronUp, FilePlus, MoveHorizontal, PanelLeft, RotateCw, Square, Trash2, ZoomIn, ZoomOut } from 'lucide-react';
import { AnnotationEditorParamsType as Param, AnnotationEditorType as Mode, AnnotationMode, getDocument, GlobalWorkerOptions, PasswordResponses } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { EventBus, LinkTarget, PDFFindController, PDFLinkService, PDFViewer } from 'pdfjs-dist/web/pdf_viewer.mjs';
import 'pdfjs-dist/web/pdf_viewer.css';
import { cn } from 'cn';
import { num } from '@/lib/format';
import { showError, tell } from '@/lib/store';
import { Field, useWide } from '@/components/common/bits';
import { Dots } from '@/components/common/pixels';
import { offer } from '@/components/common/right-click';
import { FormDialog } from '@/components/connections/dialogs';
import { AddPagesDialog, CommentDialog, EditBar, MARK_LIST, SignDialog } from '@/components/files/pdf-edit';
import { Tool } from '@/components/files/view';
import { selectText, useAll } from '@/lib/keys';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

GlobalWorkerOptions.workerSrc = workerUrl;
const EXTRAS = { cMapUrl: '/pdf/cmaps/', cMapPacked: true, iccUrl: '/pdf/iccs/', standardFontDataUrl: '/pdf/standard_fonts/', wasmUrl: '/pdf/wasm/' };
const WIDE = 128; // A small page in the list, in pixels.

/** One small page. It's drawn once it comes into view. */
function Small({ doc, n, shape, here, onGo, edit }) {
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
    <li {...edit?.(n)}><button ref={box} type="button" aria-label={`Page ${n}`} aria-current={here ? 'page' : undefined} className="grid w-full justify-items-center gap-1 px-3 py-2 hover:bg-raised" onClick={onGo}>
      <canvas ref={canvas} aria-hidden="true" className={cn('bg-white outline-2 outline-offset-2', here ? 'outline-to' : 'outline-transparent')} style={{ width: WIDE, minHeight: WIDE * shape }} /><span className={cn('text-xs tabular-nums', !here && 'text-muted-foreground')}>{n}</span>
    </button></li>
  );
}

const PAGE = 'application/x-devdrop-page';

/** `plain` begins without the small pages. With `edit`, it can be changed: { id, files, onReady, onChange, onNote }. `onReady` gets what makes the changed file. */
export function Pdf({ name, bytes, onError, edit, plain }) {
  const container = useRef(null);
  const parts = useRef(null); // { viewer, bus, ui, doc }
  const finder = useRef(null);
  const password = useRef();
  const past = useRef([]); // The file before each change to its pages. PDF.js itself only remembers what was drawn on them.
  const [source, setSource] = useState({ bytes, page: 1 });
  const [doc, setDoc] = useState(null);
  const [shape, setShape] = useState(1.414);
  const [page, setPage] = useState(1);
  const [typed, setTyped] = useState(null);
  const [scale, setScale] = useState(1);
  const [text, setText] = useState('');
  const [matches, setMatches] = useState(null);
  const [locked, setLocked] = useState(null); // What to give the password to.
  const [mode, setMode] = useState(Mode.NONE);
  const [can, setCan] = useState({ undo: false, redo: false });
  const [dialog, setDialog] = useState(null); // [which, what it's about]
  const [hover, setHover] = useState(null); // A comment under the pointer.
  const [drop, setDrop] = useState(null); // The page that a carried one would go before.
  const [busy, setBusy] = useState(false);
  const room = useWide(64);
  const [pages, setPages] = useState(room && !plain);
  const latest = useRef(edit);
  latest.current = edit;

  useEffect(() => {
    const bus = new EventBus();
    const links = new PDFLinkService({ eventBus: bus, externalLinkTarget: LinkTarget.BLANK, externalLinkRel: 'noopener noreferrer nofollow' });
    const find = new PDFFindController({ eventBus: bus, linkService: links });
    const signer = { getSignature: ({ editor, uiManager }) => setDialog(['sign', { editor, ui: uiManager }]), loadSignatures: async () => {}, renderEditButton: async () => null, destroy() {} };
    const words = (one) => (typeof one.comment === 'string' ? one.comment : one.comment?.text) ?? '';
    const commenter = {
      dialogElement: container.current, setSidebarUiManager() {}, showSidebar() {}, hideSidebar() {}, updateComment() {}, updatePopupColor() {}, destroy() {}, removeComments: () => setHover(null), destroyPopup: () => setHover(null),
      makeCommentColor: (color) => (!color ? null : typeof color === 'string' ? color : `rgb(${[...color].join(' ')})`),
      showDialog: (_, one) => setDialog(['comment', { text: words(one), editable: true, save: (said) => { one.comment = said || null; } }]),
      // Comments that are already in the file can be changed once a tool is chosen. Until then they're only read.
      toggleCommentPopup: (one, chosen, visible) => {
        if (!one || visible === false) { setHover(null); return; }
        const about = { text: words(one), editable: typeof one.comment !== 'string', save: (said) => { one.comment = said || null; } };
        if (chosen) { setHover(null); setDialog(['comment', about]); return; }
        const box = one.elementBeforePopup?.getBoundingClientRect();
        if (box) setHover({ text: about.text, x: box.left, y: box.bottom + 6 });
      },
    };
    const viewer = new PDFViewer({ container: container.current, eventBus: bus, linkService: links, findController: find, annotationMode: edit ? AnnotationMode.ENABLE_FORMS : AnnotationMode.ENABLE, annotationEditorMode: edit ? Mode.NONE : Mode.DISABLE,
      annotationEditorHighlightColors: MARK_LIST, enableHighlightFloatingButton: Boolean(edit), ...(edit && { signatureManager: signer, commentManager: commenter }) });
    links.setViewer(viewer);
    parts.current = { viewer, bus };
    bus.on('pagesinit', () => { viewer.currentScaleValue = 'auto'; if (source.page > 1) viewer.currentPageNumber = Math.min(source.page, viewer.pagesCount); setPage(viewer.currentPageNumber); });
    // The width changes with the window and the list of small pages.
    const eye = new ResizeObserver(() => { const now = viewer.currentScaleValue; if (viewer.pagesCount && ['auto', 'page-width', 'page-fit'].includes(now)) viewer.currentScaleValue = now; });
    eye.observe(container.current);
    bus.on('pagechanging', (e) => setPage(e.pageNumber));
    bus.on('scalechanging', (e) => setScale(e.scale));
    bus.on('annotationeditoruimanager', (e) => { parts.current.ui = e.uiManager; });
    bus.on('annotationeditormodechanged', (e) => setMode(e.mode));
    // PDF.js asks for another tool by itself, such as after a double-click on something that was drawn.
    for (const wish of ['switchannotationeditormode', 'showannotationeditorui']) bus.on(wish, (e) => { if (viewer.annotationEditorMode !== Mode.DISABLE) viewer.annotationEditorMode = e; });
    bus.on('editingstateschanged', ({ details }) => setCan({ undo: Boolean(details.hasSomethingToUndo), redo: Boolean(details.hasSomethingToRedo) }));
    const count = ({ matchesCount }) => setMatches(matchesCount);
    bus.on('updatefindmatchescount', count);
    bus.on('updatefindcontrolstate', count);
    const task = getDocument({ data: source.bytes.slice(), password: password.current, ...EXTRAS });
    let gone = false;
    task.onPassword = (use, why) => setLocked({ use: (word) => { password.current = word; use(word); }, wrong: why === PasswordResponses.INCORRECT_PASSWORD });
    task.promise.then(async (d) => {
      const { width, height } = (await d.getPage(1)).getViewport({ scale: 1 });
      if (gone) return;
      parts.current.doc = d;
      d.annotationStorage.onSetModified = () => latest.current?.onChange();
      setShape(height / width);
      setDoc(d);
      setCan({ undo: false, redo: false });
      setMode(Mode.NONE);
      viewer.setDocument(d);
      links.setDocument(d, null);
      container.current.focus({ preventScroll: true });
      if (edit) {
        const fields = Object.values((await d.getFieldObjects()) ?? {}).flat();
        if (!gone) edit.onNote(fields.some((f) => f.type === 'signature' && f.value) ? 'This PDF has a digital signature. Changing the file makes that signature invalid.' : null);
      }
    }).catch((err) => { if (!gone) onError({ title: 'This PDF can\'t be opened here', detail: err.name === 'InvalidPDFException' ? 'It may be damaged.' : String(err.message ?? err), fix: 'Download it, and try another program.' }); });
    return () => { gone = true; eye.disconnect(); viewer.setDocument(null); links.setDocument(null, null); viewer.cleanup(); task.destroy(); };
  }, [source]);

  // ---------- changing it ----------
  /** The file with everything that was changed. */
  const make = async () => {
    const { doc: now, ui } = parts.current;
    ui?.endCurrentEditing();
    if (!now?.annotationStorage.size) return source.bytes;
    const made = await now.saveDocument();
    // Whatever comes from now on is a change again.
    return new Uint8Array(made);
  };
  const ready = useRef(make);
  ready.current = make;
  useEffect(() => { edit?.onReady(async () => ({ body: new Blob([await ready.current()], { type: 'application/pdf' }) })); }, []);

  const use = (wanted) => new Promise((done) => {
    const { viewer: v, bus } = parts.current;
    if (v.annotationEditorMode === wanted) { done(); return; }
    bus.on('annotationeditormodechanged', () => setTimeout(done), { once: true });
    v.annotationEditorMode = { mode: wanted };
  });
  /** Puts the pages in another order, takes some away, or adds others. `plan` gets how many there are. */
  const arrange = async (plan, then = page) => {
    if (busy) return;
    setBusy(true);
    let task;
    try {
      const before = await make();
      task = getDocument({ data: before.slice(), password: password.current, ...EXTRAS });
      const whole = await task.promise;
      const made = await whole.extractPages(plan(whole.numPages));
      if (!made) throw { title: 'The pages couldn\'t be changed', detail: 'This PDF, or the one with the new pages, may be damaged or protected.' };
      past.current.push({ bytes: before, page });
      setSource({ bytes: new Uint8Array(made), page: then });
      latest.current.onChange();
    } finally { task?.destroy(); setBusy(false); }
  };
  const every = (n) => Array.from({ length: n }, (_, i) => i);
  const movePage = (from, to) => (from === to ? undefined : arrange((n) => {
    const order = every(n).filter((i) => i !== from);
    order.splice(to, 0, from);
    return [{ document: null, includePages: every(n), pageIndices: every(n).map((i) => order.indexOf(i)) }];
  }, to + 1).catch(showError));
  const deletePage = (i) => arrange(() => [{ document: null, excludePages: [i] }], Math.max(1, i + (i + 1 === doc.numPages ? 0 : 1))).then(() => tell(`Page ${i + 1} deleted. Undo brings it back`), showError);
  const addPages = (after, other) => arrange(() => [{ document: null }, { document: other, insertAfter: after }], after + 2);
  const undo = () => {
    if (can.undo) { parts.current.ui.undo(); return; }
    const last = past.current.pop();
    if (last) { setSource(last); latest.current.onChange(); }
  };
  const tools = {
    mode: use,
    param: (type, value) => parts.current.ui.updateParams(type, value),
    image: async (file) => { await use(Mode.STAMP); parts.current.ui.updateParams(Param.CREATE, { bitmapFile: file }); },
    sign: async () => { await use(Mode.SIGNATURE); parts.current.ui.updateParams(Param.CREATE); },
    comment: () => { const chosen = window.getSelection(); if (!chosen.isCollapsed && container.current.contains(chosen.anchorNode)) parts.current.ui.commentSelection(); else tell('Select some text first, then choose Comment'); },
    undo, redo: () => parts.current.ui.redo(),
  };
  /** How many pages come before the one that's dropped here: on the lower half of a page, it goes after that page. */
  const place = (e, n) => { const { top, height } = e.currentTarget.getBoundingClientRect(); return e.clientY > top + height * 0.6 ? n : n - 1; };
  /** What can be done with one of the small pages. */
  const small = edit && ((n) => ({
    draggable: true, title: 'Drag it to another place, or right-click it',
    className: cn(drop === n - 1 && 'shadow-[inset_0_3px_0_var(--to)]', drop === n && n === doc.numPages && 'shadow-[inset_0_-3px_0_var(--to)]', busy && 'opacity-50'),
    onDragStart: (e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData(PAGE, String(n - 1)); },
    onDragOver: (e) => { if (e.dataTransfer.types.includes(PAGE)) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setDrop(place(e, n)); } },
    onDragLeave: () => setDrop(null), onDragEnd: () => setDrop(null),
    onDrop: (e) => { if (!e.dataTransfer.types.includes(PAGE)) return; e.preventDefault(); setDrop(null); const from = Number(e.dataTransfer.getData(PAGE)); const to = place(e, n); movePage(from, to - (from < to ? 1 : 0)); },
    onContextMenu: offer(() => [
      n > 1 && { label: 'Move up', Icon: ArrowUp, run: () => movePage(n - 1, n - 2) },
      n < doc.numPages && { label: 'Move down', Icon: ArrowDown, run: () => movePage(n - 1, n) },
      { label: 'Add pages after it…', Icon: FilePlus, run: () => setDialog(['pages', n - 1]) },
      doc.numPages > 1 && null, doc.numPages > 1 && { label: 'Delete page', Icon: Trash2, danger: true, run: () => deletePage(n - 1) },
    ].filter((x) => x !== false)),
  }));

  const look = (query, more = {}) => parts.current.bus.dispatch('find', { source: null, type: '', query, caseSensitive: false, entireWord: false, highlightAll: true, findPrevious: false, matchDiacritics: false, ...more });
  const next = (back) => text && look(text, { type: 'again', findPrevious: back });
  useEffect(() => {
    const press = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); finder.current.select(); } };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, []);
  useAll(container, () => selectText(container.current));
  /** Only a few pages are drawn at a time. When everything is selected, the text of all of them is copied. */
  const copyAll = (e) => {
    const { anchorNode, focusNode } = window.getSelection();
    if (!viewer || anchorNode !== container.current || focusNode !== container.current) return;
    e.preventDefault();
    e.stopPropagation();
    viewer.getAllText().then((all) => navigator.clipboard.writeText(all)).catch(showError);
  };
  const go = (n) => { if (n >= 1 && n <= doc.numPages) parts.current.viewer.currentPageNumber = n; };
  const { viewer } = parts.current ?? {};
  const [open, about] = dialog ?? [];
  const close = () => setDialog(null);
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
      {edit && doc && <EditBar key={past.current.length} mode={mode} can={{ undo: can.undo || past.current.length > 0, redo: can.redo }} on={tools} />}
      <div className="flex min-h-[70vh] flex-1 in-[.screen]:min-h-0">
        {pages && doc && <nav aria-label="Pages" className="w-44 shrink-0 overflow-y-auto border-r"><ol>{Array.from({ length: doc.numPages }, (_, i) => <Small key={i} doc={doc} n={i + 1} shape={shape} here={page === i + 1} onGo={() => go(i + 1)} edit={small} />)}</ol>{edit && <div className="p-3"><Button size="sm" variant="outline" className="w-full px-2" disabled={busy} onClick={() => setDialog(['pages', doc.numPages - 1])}><FilePlus aria-hidden="true" />Add pages</Button></div>}</nav>}
        <div className="relative min-w-0 flex-1 bg-sunken">
          <div ref={container} tabIndex={0} aria-label={name} role="document" onCopyCapture={copyAll} className="pdf-pages absolute inset-0 overflow-auto outline-none"><div className="pdfViewer" /></div>
          {!doc && !locked && <p className="absolute inset-0 flex items-start gap-3 p-6"><Dots />Opening…</p>}
        </div>
      </div>
      {hover && <p role="tooltip" className="pointer-events-none fixed z-50 max-w-xs border bg-raised px-3 py-2 text-sm whitespace-pre-wrap wrap-anywhere" style={{ left: Math.min(hover.x, window.innerWidth - 340), top: hover.y }}>{hover.text}</p>}
      {open === 'sign' && <SignDialog onClose={() => { if (!about.used) about.editor.remove(); close(); }} onUse={(shape) => { const made = shape(about.editor); if (!made?.outline) throw { title: 'Nothing could be read from this', fix: 'Draw it, or use a picture with more contrast.' }; about.used = true; about.editor.addSignature(made, 60, 'Signature', null); }} />}
      {open === 'comment' && <CommentDialog about={about} onClose={close} />}
      {open === 'pages' && <AddPagesDialog id={edit.id} files={edit.files} after={about} onClose={close} onAdd={(other) => addPages(about, other)} />}
      {locked && <Password name={name} wrong={locked.wrong} onUse={(word) => { setLocked(null); locked.use(word); }} onClose={() => { setLocked(null); onError({ title: 'This PDF has a password', fix: 'Open it again to type it.' }); }} />}
    </>
  );
}

function Password({ name, wrong, onUse, onClose }) {
  const [word, setWord] = useState('');
  const given = useRef(false);
  return <FormDialog title="This PDF has a password" about={wrong ? 'That wasn\'t it. Try again.' : `${name} only opens with it. DevDrop doesn't keep it.`} yes="Open" ready={Boolean(word)} onClose={() => { if (!given.current) onClose(); }} onSave={async () => { given.current = true; onUse(word); }}><Field label="Password" type="password" autoFocus value={word} onChange={(e) => setWord(e.target.value)} /></FormDialog>;
}
