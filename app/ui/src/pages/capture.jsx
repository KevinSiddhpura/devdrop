// A picture of the screen that isn't sent yet. Arrows and so on are drawn on top, and what's hidden or cut off never leaves this computer.
import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Copy, Crop, Download, EyeOff, Highlighter, PenLine, Redo2, ScanText, Send, Square, Trash2, Type, Undo2 } from 'lucide-react';
import { cn } from 'cn';
import { api, ask, setUnsaved, showError, tell, useApp, visit } from '@/lib/store';
import { finished, openCapture, sendCapture } from '@/lib/captures';
import { boxOf, COLORS, draw, sizeOfText } from '@/lib/draw';
import { Act, ErrorNote, Screen, Section } from '@/components/common/bits';
import { Dots } from '@/components/common/pixels';
import { PlaceDialog } from '@/components/files/dialogs';
import { TextDialog } from '@/components/files/text-dialog';
import { Button } from '@/components/ui/button';
import { Film } from '@/pages/film';

const TOOLS = [['arrow', 'Arrow', ArrowUpRight], ['box', 'Box', Square], ['pen', 'Draw', PenLine], ['text', 'Text', Type], ['highlight', 'Highlight', Highlighter], ['hide', 'Hide private details', EyeOff], ['crop', 'Crop', Crop]];
const COLOR_NAMES = ['Red', 'Yellow', 'Green', 'Blue', 'Black', 'White'];

export function CapturePage() {
  const { place: { id: key, path } } = useApp();
  const [kind, setKind] = useState(null);
  const [picture, setPicture] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    let mine = true;
    (async () => {
      setKind(null); setPicture(null); setError(null);
      const film = (await api('captures')).drafts.find((d) => d.key === key)?.kind === 'film';
      const p = film ? null : await createImageBitmap(await openCapture(key));
      if (mine) { setPicture(p); setKind(film ? 'film' : 'picture'); } else p?.close();
    })().catch((e) => mine && setError(e));
    return () => { mine = false; };
  }, [key]);
  return <Screen>{error ? <Section title="Capture"><ErrorNote error={error} /><div><Button variant="outline" onClick={() => visit('#/captures')}>Go to your captures</Button></div></Section> : !kind ? <Section title="Capture"><Dots /></Section> : kind === 'film' ? <Film key={key} id={key} /> : <Editor key={key} id={key} picture={picture} reading={path === 'text'} />}</Screen>;
}

/** With `reading`, it begins with the text in the picture. */
function Editor({ id: key, picture, reading: first }) {
  const [steps, setSteps] = useState([{ shapes: [], crop: { x: 0, y: 0, width: picture.width, height: picture.height } }]);
  const [at, setAt] = useState(0);
  const [tool, setTool] = useState('arrow');
  const [color, setColor] = useState(COLORS[0]);
  const [going, setGoing] = useState(null); // What's being drawn now.
  const [typing, setTyping] = useState(null);
  const [choosing, setChoosing] = useState(false);
  const [reading, setReading] = useState(first);
  const canvas = useRef(null);
  const now = steps[at];
  const step = (next) => { setSteps([...steps.slice(0, at + 1), { ...now, ...next }]); setAt(at + 1); };
  const add = (shape) => step({ shapes: [...now.shapes, shape] });

  useEffect(() => { draw(canvas.current, picture, going && going.tool !== 'crop' ? { ...now, shapes: [...now.shapes, going] } : now); }, [now, going, picture]);
  useEffect(() => { setUnsaved(at ? 'this capture' : null); }, [at]);
  useEffect(() => () => setUnsaved(null), []);

  const undo = () => setAt((n) => Math.max(0, n - 1));
  const redo = () => setAt((n) => Math.min(steps.length - 1, n + 1));
  const press = (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || typing || document.querySelector('[role=dialog]')) return;
    const letter = e.key.toLowerCase();
    if (letter === 'z' || letter === 'y') { e.preventDefault(); if (letter === 'y' || e.shiftKey) redo(); else undo(); }
  };
  const latest = useRef(press);
  latest.current = press;
  useEffect(() => { const run = (e) => latest.current(e); window.addEventListener('keydown', run); return () => window.removeEventListener('keydown', run); }, []);

  // ---------- drawing ----------
  const point = (e) => {
    const box = canvas.current.getBoundingClientRect();
    const within = (v, most) => Math.min(Math.max(v, 0), most);
    return { x: now.crop.x + within((e.clientX - box.left) / box.width, 1) * now.crop.width, y: now.crop.y + within((e.clientY - box.top) / box.height, 1) * now.crop.height };
  };
  const down = (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    if (typing) return endTyping();
    const p = point(e);
    if (tool === 'text') return setTyping({ point: p, text: '' });
    canvas.current.setPointerCapture(e.pointerId);
    return setGoing({ tool, color, points: [p, p] });
  };
  const move = (e) => { if (going) { const p = point(e); setGoing({ ...going, points: tool === 'pen' ? [...going.points, p] : [going.points[0], p] }); } };
  const lift = () => {
    if (!going) return;
    setGoing(null);
    const box = boxOf(going.points);
    if (going.tool === 'pen' ? going.points.length < 3 : Math.max(box.width, box.height) < 4) return; // Only a click.
    if (going.tool !== 'crop') return add(going);
    const [x, y] = [Math.floor(box.x), Math.floor(box.y)];
    const crop = { x, y, width: Math.min(picture.width, Math.ceil(box.x + box.width)) - x, height: Math.min(picture.height, Math.ceil(box.y + box.height)) - y };
    if (crop.width >= 8 && crop.height >= 8) step({ crop });
  };
  function endTyping() { if (typing.text.trim()) add({ tool: 'text', color, points: [typing.point], text: typing.text.trim() }); setTyping(null); }
  /** Where something in the picture is on the screen, in hundredths of the canvas. */
  const part = ({ x, y, width = 0, height = 0 }) => ({ left: `${((x - now.crop.x) / now.crop.width) * 100}%`, top: `${((y - now.crop.y) / now.crop.height) * 100}%`, width: `${(width / now.crop.width) * 100}%`, height: `${(height / now.crop.height) * 100}%` });

  // ---------- what happens with it ----------
  const drawn = () => {
    const out = document.createElement('canvas');
    draw(out, picture, typing?.text.trim() ? { ...now, shapes: [...now.shapes, { tool: 'text', color, points: [typing.point], text: typing.text.trim() }] } : now);
    return out;
  };
  const png = () => {
    const out = drawn();
    return new Promise((done, fail) => { out.toBlob((b) => (b ? done(b) : fail({ title: 'The picture couldn\'t be made' })), 'image/png'); });
  };
  const deliver = async () => finished(await sendCapture(await png(), key));
  const send = async () => { if ((await api('captures')).id) await deliver(); else setChoosing(true); };
  const copy = async () => { await navigator.clipboard.write([new ClipboardItem({ 'image/png': png() })]); tell('The picture is copied'); };
  const save = async () => { const url = URL.createObjectURL(await png()); Object.assign(document.createElement('a'), { href: url, download: 'Screenshot.png' }).click(); setTimeout(() => URL.revokeObjectURL(url), 60_000); };
  const discard = () => ask('Delete this capture?', 'It wasn\'t sent, so it\'s gone for good.', 'Delete', async () => { await api('captures/discard', { key }).catch(showError); setUnsaved(null); visit('#/captures'); }, true);

  const tip = going?.tool === 'crop' && boxOf(going.points);
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b px-6 py-2">
        <div role="group" aria-label="Tools" className="flex gap-1">{TOOLS.map(([name, label, Icon]) => <Button key={name} size="icon" variant={tool === name ? 'default' : 'ghost'} aria-pressed={tool === name} aria-label={label} title={label} onClick={() => { if (typing) endTyping(); setTool(name); }}><Icon aria-hidden="true" /></Button>)}</div>
        {!['hide', 'crop'].includes(tool) && <div role="group" aria-label="Colour" className="flex gap-1.5">{COLORS.map((c, i) => <button key={c} type="button" aria-pressed={color === c} aria-label={COLOR_NAMES[i]} title={COLOR_NAMES[i]} className={cn('size-7 border border-input outline-offset-2', color === c && 'outline-2 outline-foreground')} style={{ background: c }} onClick={() => setColor(c)} />)}</div>}
        <div className="flex gap-1"><Button size="icon" variant="ghost" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!at} onClick={undo}><Undo2 aria-hidden="true" /></Button><Button size="icon" variant="ghost" aria-label="Redo" title="Redo (Ctrl+Y)" disabled={at === steps.length - 1} onClick={redo}><Redo2 aria-hidden="true" /></Button></div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button size="icon" variant="ghost" className="text-destructive hover:text-destructive" aria-label="Delete" title="Delete" onClick={discard}><Trash2 aria-hidden="true" /></Button>
          <Act size="icon" variant="ghost" busy="" aria-label="Save on this computer" title="Save on this computer" onError={showError} onAct={save}><Download aria-hidden="true" /></Act>
          <Button size="icon" variant="ghost" aria-label="Copy the text in it" title="Copy the text in it" onClick={() => setReading(true)}><ScanText aria-hidden="true" /></Button>
          <Act size="sm" variant="outline" onError={(e) => showError(e.title ? e : { title: 'The picture couldn\'t be copied', detail: e.message })} onAct={copy}><Copy aria-hidden="true" />Copy picture</Act>
          <Act size="sm" busy="Sending…" onError={showError} onAct={send}><Send aria-hidden="true" />Send and copy link</Act>
        </div>
      </div>
      <div className="grid min-h-0 flex-1 place-items-center overflow-hidden bg-muted p-6">
        {/* As large as it fits, and never larger than it is. */}
        <div className="relative" style={{ aspectRatio: `${now.crop.width} / ${now.crop.height}`, width: `min(100%, ${now.crop.width / window.devicePixelRatio}px, calc((100dvh - 14rem) * ${now.crop.width / now.crop.height}))`, containerType: 'inline-size' }}>
          <canvas ref={canvas} role="img" aria-label="Your capture" className={cn('block size-full touch-none', tool === 'text' ? 'cursor-text' : 'cursor-crosshair')} onPointerDown={down} onPointerMove={move} onPointerUp={lift} onPointerCancel={() => setGoing(null)} />
          {tip && <div className="pointer-events-none absolute outline-2 outline-to" style={{ ...part(tip), boxShadow: '0 0 0 100vmax rgb(0 0 0 / .4)', clipPath: 'none' }} />}
          {typing && <input autoFocus aria-label="Text on the picture" className="absolute min-w-32 border-b-2 border-dashed border-foreground bg-background/70 leading-none font-semibold text-foreground outline-none" style={{ ...part(typing.point), width: 'auto', height: 'auto', fontSize: `${(sizeOfText(picture) / now.crop.width) * 100}cqw` }} value={typing.text} onChange={(e) => setTyping({ ...typing, text: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') endTyping(); else if (e.key === 'Escape') setTyping(null); }} />}
        </div>
      </div>
      {reading && <TextDialog picture={async () => drawn()} onClose={() => setReading(false)} />}
      {choosing && <PlaceDialog title="Where do captures go?" yes="Send there" folder="Screenshots" onClose={() => setChoosing(false)} onChoose={async (id, folder) => { await api('captures/change', { id, folder }); await deliver(); }} />}
    </>
  );
}
