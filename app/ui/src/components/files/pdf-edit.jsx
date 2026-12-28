// What can be changed in a PDF: the tools above the pages, and their dialogs. PDF.js draws and saves what they make.
import { useRef, useState } from 'react';
import { AnnotationEditorParamsType as Param, AnnotationEditorType as Mode } from 'pdfjs-dist';
import { FilePlus, Highlighter, ImagePlus, MessageSquarePlus, MousePointer2, PenLine, Redo2, Signature, Type, Undo2 } from 'lucide-react';
import { cn } from 'cn';
import { read } from '@/lib/files';
import { showError } from '@/lib/store';
import { Field, Row, Segments } from '@/components/common/bits';
import { FormDialog } from '@/components/connections/dialogs';
import { Tool } from '@/components/files/view';
import { Button } from '@/components/ui/button';

const MARKS = { Yellow: '#ffff98', Green: '#53ffbc', Blue: '#80ebff', Pink: '#ffcbe6', Red: '#ff8a8a' };
const INKS = { Black: '#000000', Blue: '#1d4ed8', Red: '#dc2626', Green: '#15803d' };
/** The same colours, as PDF.js wants to know them for its own buttons. */
export const MARK_LIST = Object.entries(MARKS).map(([n, c]) => `${n.toLowerCase()}=${c}`).join(',');
const TOOLS = [[Mode.NONE, 'Read', MousePointer2], [Mode.HIGHLIGHT, 'Highlight', Highlighter], [Mode.FREETEXT, 'Text', Type], [Mode.INK, 'Draw', PenLine]];
const HINTS = { [Mode.HIGHLIGHT]: 'Drag over text', [Mode.FREETEXT]: 'Click where the text goes', [Mode.INK]: 'Draw on the page', [Mode.STAMP]: 'Drag it into place', [Mode.SIGNATURE]: 'Drag it into place' };

function Colors({ colors, value, onChange }) {
  return <div role="radiogroup" aria-label="Colour" className="flex items-center gap-1.5 px-1">{Object.entries(colors).map(([label, c]) => <button key={c} type="button" role="radio" aria-checked={value === c} aria-label={label} title={label} onClick={() => onChange(c)} className={cn('size-6 rounded-full border border-input outline-2 outline-offset-1', value === c ? 'outline-to' : 'outline-transparent')} style={{ background: c }} />)}</div>;
}
function Size({ label, value, sizes, onChange }) {
  return <label className="flex items-center gap-2 px-1 text-sm">{label}<select className="h-8 rounded-md border border-input bg-background px-2" value={value} onChange={(e) => onChange(Number(e.target.value))}>{sizes.map((s) => <option key={s}>{s}</option>)}</select></label>;
}

/** `on` has what the tools do: mode, param, image, sign, comment, undo, redo. */
export function EditBar({ mode, can, on }) {
  const [look, setLook] = useState({ mark: MARKS.Yellow, text: INKS.Black, size: 14, ink: INKS.Black, thick: 2 });
  const picker = useRef(null);
  const put = (key, type) => (value) => { setLook({ ...look, [key]: value }); on.param(type, value); };
  const button = (label, Icon, here, props) => <Button key={label} type="button" size="sm" variant="ghost" aria-pressed={here} title={label} className={cn('px-2.5', here && 'bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground')} {...props}><Icon aria-hidden="true" />{label}</Button>;
  return (
    <div role="toolbar" aria-label="Editing" data-editing={mode !== Mode.NONE ? '' : undefined} className="flex min-h-11 flex-wrap items-center gap-x-0.5 border-b px-3 py-1">
      {TOOLS.map(([m, label, Icon]) => button(label, Icon, mode === m, { onClick: () => on.mode(m) }))}
      {button('Image', ImagePlus, mode === Mode.STAMP, { onClick: () => picker.current.click() })}
      <input ref={picker} type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/bmp,image/svg+xml" aria-label="Image to put on the page" hidden onChange={(e) => { const [file] = e.target.files; e.target.value = ''; if (file) on.image(file); }} />
      {button('Sign', Signature, mode === Mode.SIGNATURE, { onClick: on.sign })}
      {/* The selection would be gone once the button is pressed. */}
      {button('Comment', MessageSquarePlus, false, { onPointerDown: (e) => e.preventDefault(), onClick: on.comment })}
      <span className="mx-2 h-6 border-l" aria-hidden="true" />
      <Tool label="Undo" Icon={Undo2} disabled={!can.undo} onClick={on.undo} /><Tool label="Redo" Icon={Redo2} disabled={!can.redo} onClick={on.redo} />
      <div className="ml-auto flex items-center gap-2 text-sm text-muted-foreground">
        {HINTS[mode]}
        {mode === Mode.HIGHLIGHT && <Colors colors={MARKS} value={look.mark} onChange={put('mark', Param.HIGHLIGHT_COLOR)} />}
        {mode === Mode.FREETEXT && <><Colors colors={INKS} value={look.text} onChange={put('text', Param.FREETEXT_COLOR)} /><Size label="Size" value={look.size} sizes={[8, 10, 12, 14, 18, 24, 36, 48]} onChange={put('size', Param.FREETEXT_SIZE)} /></>}
        {mode === Mode.INK && <><Colors colors={INKS} value={look.ink} onChange={put('ink', Param.INK_COLOR)} /><Size label="Thickness" value={look.thick} sizes={[1, 2, 3, 5, 8, 12]} onChange={put('thick', Param.INK_THICKNESS)} /></>}
      </div>
    </div>
  );
}

const PAD = { width: 560, height: 200 };
const SCRIPT = { fontFamily: '"Segoe Script", "Brush Script MT", "Snell Roundhand", cursive', fontStyle: 'normal', fontWeight: '400' };
/** Draws, types or loads a signature. `onUse` gets a function that turns it into what PDF.js puts on the page. */
export function SignDialog({ onUse, onClose }) {
  const [way, setWay] = useState('draw');
  const [lines, setLines] = useState([]);
  const [word, setWord] = useState('');
  const [image, setImage] = useState(null);
  const drawing = useRef(false);
  const point = (e) => { const b = e.currentTarget.getBoundingClientRect(); return [((e.clientX - b.left) / b.width) * PAD.width, ((e.clientY - b.top) / b.height) * PAD.height]; };
  const move = (e) => { if (drawing.current) { const p = point(e); setLines((all) => [...all.slice(0, -1), [...all.at(-1), ...p]]); } };
  const ready = { draw: lines.some((l) => l.length > 4), type: Boolean(word.trim()), image: Boolean(image) }[way];
  const make = { draw: (ed) => ed.getDrawnSignature({ curves: lines.filter((l) => l.length > 4).map((points) => ({ points })), thickness: 3, ...PAD }), type: (ed) => ed.getFromText(word.trim(), SCRIPT), image: (ed) => ed.getFromImage(image.bitmap) }[way];
  return (
    <FormDialog title="Add your signature" about="It's a picture of your signature, not a digital certificate. DevDrop doesn't keep it." yes="Add" ready={ready} onClose={onClose} onSave={async () => { onUse(make); }}>
      <Segments label="How to sign" value={way} onChange={setWay} options={[['draw', 'Draw'], ['type', 'Type'], ['image', 'Picture']]} />
      {way === 'draw' && <div className="grid gap-2">
        <svg role="img" aria-label="Draw your signature here" viewBox={`0 0 ${PAD.width} ${PAD.height}`} className="w-full cursor-crosshair touch-none border bg-white" onPointerDown={(e) => { if (e.button) return; e.currentTarget.setPointerCapture(e.pointerId); drawing.current = true; const p = point(e); setLines((all) => [...all, p]); }} onPointerMove={move} onPointerUp={() => { drawing.current = false; }} onPointerCancel={() => { drawing.current = false; }}>
          <line x1="40" x2={PAD.width - 40} y1="150" y2="150" stroke="#bbb" />{lines.map((l, i) => <polyline key={i} points={l.join(' ')} fill="none" stroke="#000" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />)}
        </svg>
        <div><Button type="button" size="sm" variant="ghost" disabled={!lines.length} onClick={() => setLines([])}>Start again</Button></div>
      </div>}
      {way === 'type' && <><Field label="Your name" autoFocus maxLength={60} value={word} onChange={(e) => setWord(e.target.value)} /><p aria-hidden="true" className="min-h-20 truncate border bg-white px-5 py-3 text-4xl text-black" style={SCRIPT}>{word}</p></>}
      {way === 'image' && <div className="grid gap-3"><label className="grid gap-1.5">A photo or scan, dark on light<input type="file" accept="image/png,image/jpeg,image/webp" onChange={async (e) => { const [file] = e.target.files; if (!file) return; try { setImage({ bitmap: await createImageBitmap(file), url: URL.createObjectURL(file) }); } catch { showError({ title: 'This picture can\'t be read' }); } }} /></label>{image && <img src={image.url} alt="Your signature" className="max-h-40 justify-self-start border bg-white" />}</div>}
    </FormDialog>
  );
}

/** `about` is { text, editable, save }. */
export function CommentDialog({ about, onClose }) {
  const [text, setText] = useState(about.text);
  if (!about.editable) return <FormDialog title="Comment" yes="Close" ready onClose={onClose} onSave={async () => {}}><p className="whitespace-pre-wrap wrap-anywhere">{about.text}</p></FormDialog>;
  return (
    <FormDialog title={about.text ? 'Change the comment' : 'New comment'} about="Everybody who opens this PDF can read it." yes="Save comment" ready={text.trim() !== about.text.trim() && Boolean(text.trim() || about.text)} onClose={onClose} onSave={async () => about.save(text.trim())}>
      <label className="grid gap-1.5">Comment<textarea autoFocus rows={5} maxLength={5000} className="w-full rounded-md border border-input bg-transparent px-3 py-2" value={text} onChange={(e) => setText(e.target.value)} /></label>
      {about.text && <div><Button type="button" size="sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => { about.save(''); onClose(); }}>Delete the comment</Button></div>}
    </FormDialog>
  );
}

/** Which PDF the new pages come from: one next to this, or one from the computer. */
export function AddPagesDialog({ id, files, after, onAdd, onClose }) {
  const [from, setFrom] = useState(files[0]?.path ?? null);
  const [own, setOwn] = useState(null);
  const row = 'flex min-h-11 cursor-pointer items-center gap-3 border-t px-4 first:border-t-0 hover:bg-raised';
  return (
    <FormDialog title="Add pages" about={`Every page of another PDF is added after page ${after + 1}. That file stays as it is.`} yes="Add pages" busyText="Adding…" ready={Boolean(own || from)} onClose={onClose} onSave={async () => onAdd(own ? new Uint8Array(await own.arrayBuffer()) : (await read(id, from)).bytes)}>
      {files.length > 0 && <div role="radiogroup" aria-label="PDF files in this folder" className="max-h-[35vh] overflow-y-auto border">{files.map((f) => <label key={f.path} className={row}><input type="radio" name="from" className="size-4 accent-(--to)" checked={!own && from === f.path} onChange={() => { setOwn(null); setFrom(f.path); }} /><span className="min-w-0 wrap-anywhere">{f.name}</span></label>)}</div>}
      <Row><Button type="button" size="sm" variant="outline" asChild><label className="cursor-pointer"><FilePlus aria-hidden="true" />{own ? own.name : 'Choose from this computer'}<input type="file" accept="application/pdf,.pdf" className="sr-only" onChange={(e) => setOwn(e.target.files[0] ?? null)} /></label></Button></Row>
    </FormDialog>
  );
}
