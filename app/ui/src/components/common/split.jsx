import { useRef, useState } from 'react';
import { cn } from 'cn';
import { change, DEFAULTS, useSettings } from '@/lib/settings';

const rem = () => parseFloat(getComputedStyle(document.documentElement).fontSize);

/** The line next to a list that can be dragged, or moved with the arrow keys, to change how wide the list is. Its width is the
 *  setting called `name`, in rem. `side` is where the list is, and `far` gives the place of its other edge on the screen.
 *  `onDrag` gets the width while dragging, so nothing is saved at every step, and null after that. */
export function Edge({ name, side = 'left', width, least, most, label, far, onDrag, className, style }) {
  const [dragged, setDragged] = useState(null);
  const way = side === 'left' ? 1 : -1;
  const fit = (n) => Math.round(Math.min(most(), Math.max(least, n)) * 10) / 10;
  const drag = (n) => { setDragged(n); onDrag(n); };
  const save = (n) => { drag(null); change({ [name]: n }); };
  const onKeyDown = (e) => {
    const next = { ArrowLeft: fit(width) - way, ArrowRight: fit(width) + way, Home: least, End: most() }[e.key];
    if (next == null) return;
    e.preventDefault();
    save(fit(next));
  };
  return (
    <div role="separator" tabIndex={0} aria-orientation="vertical" aria-label={label} aria-valuemin={least} aria-valuemax={Math.round(most())} aria-valuenow={Math.round(fit(width))} title="Drag to resize. Double-click to reset." style={style}
      className={cn('absolute inset-y-0 z-20 w-3 cursor-col-resize touch-none after:absolute after:inset-y-0 after:left-1 after:w-0.5 after:transition-colors hover:after:bg-to', dragged != null && 'after:bg-to', className)}
      onPointerDown={(e) => { if (e.button) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); }}
      onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) drag(fit(way * (e.clientX - far()) / rem())); }}
      onLostPointerCapture={() => { if (dragged != null) save(dragged); }} onDoubleClick={() => save(DEFAULTS[name])} onKeyDown={onKeyDown} />
  );
}

const LEAST = 12;
const MOST = 40;
const REST = 40; // What the page next to the list needs.
const most = () => Math.max(LEAST, Math.min(MOST, document.documentElement.clientWidth / rem() - REST));

/** A list on the left and a page on the right, with a line between them that can be dragged. The width is remembered.
 *  Where there's no room for that, `narrow` goes above the page instead. The page itself stays the same one. */
export function Split({ wide, list, narrow, label, children }) {
  const { sidebar } = useSettings();
  const [dragged, setDragged] = useState(null);
  const box = useRef(null);
  const width = dragged ?? sidebar;
  return (
    <div ref={box} className={cn('split bg-background', wide && 'grid')} style={wide ? { gridTemplateColumns: `clamp(${LEAST}rem, ${width}rem, max(${LEAST}rem, 100vw - ${REST}rem)) minmax(0, 1fr)` } : undefined}>
      {wide ? <div className="relative border-r">
        <div className="split-list sticky top-12 max-h-[calc(100vh-3rem)] overflow-y-auto">{list}</div>
        <Edge name="sidebar" width={width} least={LEAST} most={most} label={label} far={() => box.current.getBoundingClientRect().left} onDrag={setDragged} className="-right-1.5" />
      </div> : narrow}
      <div className={cn('split-page min-w-0', wide && 'min-h-[calc(100vh-7rem)]')}>{children}</div>
    </div>
  );
}
