// Ticking several rows of a list, with the mouse and the keys. It works like the list of files.
import { useRef, useState } from 'react';
import { isCtrl, toPage, useAll, useKeys } from '@/lib/keys';

/** `rows` are the things as they're shown, each with a `key`. `on` has what the keys do with some of them: `remove`, `copy` and `open`, each of which may be missing. */
export function useTicks(box, rows, on = {}) {
  const [picked, setPicked] = useState(new Set());
  const last = useRef(null); // With Shift, everything from there on is ticked.
  const chosen = rows.filter((r) => picked.has(r.key));
  const clear = () => { setPicked(new Set()); last.current = null; };
  const all = () => { setPicked(new Set(rows.map((r) => r.key))); toPage(); };
  const tick = (one, shift) => {
    const next = new Set(picked);
    const [a, b] = [rows.findIndex((r) => r.key === last.current), rows.findIndex((r) => r.key === one.key)];
    const some = shift && a >= 0 ? rows.slice(Math.min(a, b), Math.max(a, b) + 1) : [one];
    for (const r of some) if (picked.has(one.key)) next.delete(r.key); else next.add(r.key);
    last.current = one.key;
    setPicked(next);
  };
  useAll(box, all);
  useKeys((e) => {
    const boxes = [...box.current?.querySelectorAll('[data-row]') ?? []];
    const here = boxes.indexOf(e.target.closest('li')?.querySelector('[data-row]'));
    if (here < 0 && e.target !== document.body && e.target.id !== 'main' && !box.current?.contains(e.target)) return;
    const one = here >= 0 && rows.find((r) => r.key === boxes[here].dataset.row);
    const about = one && !picked.has(one.key) ? [one] : chosen;
    const done = (run) => { e.preventDefault(); run(); };
    if (isCtrl(e)) { if (e.key.toLowerCase() === 'c' && about.length === 1 && on.copy && !window.getSelection().toString()) done(() => on.copy(about[0])); return; }
    if (e.altKey) return;
    if (e.key === 'Escape' && chosen.length) done(clear);
    else if (e.key === 'Delete' && about.length && on.remove) done(() => on.remove(about));
    else if (['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key) && boxes.length) {
      const to = { ArrowUp: here < 0 ? 0 : here - 1, ArrowDown: here + 1, Home: 0, End: boxes.length - 1 }[e.key];
      if (!boxes[to]) return;
      done(() => {
        boxes[to].focus();
        if (!e.shiftKey) return;
        const some = boxes.slice(Math.min(here < 0 ? to : here, to), Math.max(here, to) + 1).map((b) => b.dataset.row);
        setPicked(new Set([...picked, ...some]));
      });
    }
  });
  return {
    picked, chosen, clear, all,
    /** For the row itself: a click anywhere on it ticks it, unless it's on a button. */
    onRow: (one) => (e) => { if (e.currentTarget.contains(e.target) && !e.target.closest('button, a, label, input')) tick(one, e.shiftKey); },
    box: (one) => ({ type: 'checkbox', className: 'size-4 accent-(--to)', 'data-row': one.key, 'aria-label': `Choose ${one.name}`, checked: picked.has(one.key), onChange: (e) => tick(one, e.nativeEvent.shiftKey) }),
    /** The box above the list, for all of them. */
    head: { type: 'checkbox', className: 'size-4 accent-(--to)', 'aria-label': 'Choose everything', checked: rows.length > 0 && chosen.length === rows.length, ref: (el) => { if (el) el.indeterminate = chosen.length > 0 && chosen.length < rows.length; }, onChange: (e) => (e.target.checked ? all() : clear()) },
  };
}
