import { useState } from 'react';
import { cn } from 'cn';

const P = 18;
const grid = (cols, rows, x, y) => Array.from({ length: cols * rows }, (_, i) => [x + (i % cols) * P, y + Math.floor(i / cols) * P]);
/** Letters drawn in squares, one string for each row. */
const letters = (x, rows) => rows.flatMap((row, r) => [...row].flatMap((c, i) => (c === '#' ? [[x + i * P, 20 + r * P]] : [])));
const SCENES = {
  connect: { from: grid(4, 5, 8, 20), to: grid(4, 5, 242, 20), path: grid(8, 1, 89, 56), a: 'var(--foreground)', b: 'var(--to)' },
  help: { from: grid(4, 5, 8, 20), to: letters(242, ['###.', '...#', '.##.', '....', '.#..']), a: 'var(--foreground)', b: 'var(--to)' },
  share: { from: grid(4, 5, 80, 20), to: [...grid(2, 2, 8, 20), ...grid(2, 2, 8, 74), ...grid(2, 2, 206, 20), ...grid(2, 2, 206, 74), ...grid(4, 1, 80, 56)], a: 'var(--foreground)', b: 'var(--to)' },
  capture: { from: grid(11, 6, 44, 12), to: [0, 1, 2, 11, 22, 8, 9, 10, 21, 32, 33, 44, 55, 56, 57, 43, 54, 65, 64, 63].map((n) => [44 + (n % 11) * P, 12 + Math.floor(n / 11) * P]), a: 'var(--foreground)', b: 'var(--to)' },
  settings: { from: grid(4, 5, 8, 20), to: letters(170, ['.##.....', '#..#.....', '####..##', '#..#.#.#', '#..#..##']), a: 'var(--foreground)', b: 'var(--to)' },
};
const Outlines = ({ cells }) => cells.map(([x, y], i) => <rect key={i} x={x + 0.5} y={y + 0.5} width="13" height="13" fill="none" stroke="var(--border)" />);

/** Each little square is a document on its way. It plays once, and again when you point at it. */
function usePixels() { const [run, setRun] = useState(0); return [run, () => setRun((n) => n + 1)]; }
function Pixels({ kind, run }) {
  const s = SCENES[kind];
  return (
    <svg viewBox="-4 -4 328 140" aria-hidden="true" className="h-auto w-full max-w-md">
      <Outlines cells={[...s.from, ...(s.path ?? [])]} />
      <g key={run}>{s.to.map(([x, y], i) => { const [fx, fy] = s.from[i % s.from.length]; return <rect key={i} className="fly" x={x} y={y} width="14" height="14" style={{ '--i': i, '--dx': `${fx - x}px`, '--dy': `${fy - y}px`, '--a': s.a, '--b': s.b }} />; })}</g>
    </svg>
  );
}

/** The picture next to a page's title. It plays when the page opens, and again when you point at it. */
export function Art({ kind }) {
  const [run, replay] = usePixels();
  return <div onPointerEnter={replay}><Pixels kind={kind} run={run} /></div>;
}

/** Three squares taking turns, for a button that's busy. */
export const Dots = () => <span aria-hidden="true" className="flex gap-1">{[0, 1, 2].map((i) => <i key={i} className="blink size-1.5 bg-current" style={{ '--i': i * 2 }} />)}</span>;
/** Squares running along the bottom edge of a card while it connects. */
export const Stream = () => <span aria-hidden="true" className="absolute inset-x-0 bottom-0 flex h-1 justify-between overflow-hidden px-1">{Array.from({ length: 24 }, (_, i) => <i key={i} className="blink size-1 bg-to" style={{ '--i': i / 3 }} />)}</span>;

const FIELD = grid(17, 5, 8, 20);
/** A page that's on its way: a wave through a field of squares. It only shows when the wait is long enough to notice. */
export const Opening = ({ children = 'Opening…', className }) => (
  <div className={cn('late grid justify-items-center gap-5 px-6 py-12', className)}>
    <svg viewBox="-4 -4 328 140" aria-hidden="true" className="h-auto w-full max-w-sm">{FIELD.map(([x, y], i) => <rect key={i} x={x} y={y} width="14" height="14" className="wave" style={{ '--i': (i % 17) + Math.floor(i / 17), fill: 'var(--to)' }} />)}</svg>
    <p role="status" className="text-center text-muted-foreground">{children}</p>
  </div>
);
/** Stands where a list is about to come, so nothing jumps when it's there. */
export const Lines = ({ n = 9 }) => (
  <div className="late" role="status"><span className="sr-only">Opening…</span>{Array.from({ length: n }, (_, i) => (
    <div key={i} aria-hidden="true" className="flex min-h-11 items-center gap-4 border-b px-6"><i className="wave size-4 bg-muted-foreground/40" style={{ '--i': i * 2 }} /><i className="wave h-3 bg-muted-foreground/40" style={{ '--i': i * 2 + 1, width: `${24 + ((i * 37) % 30)}%` }} /><i className="wave ml-auto h-3 w-16 bg-muted-foreground/40" style={{ '--i': i * 2 + 4 }} /></div>))}
  </div>
);

/** How far something is, in blocks. The one that's next is still falling. `percent` is from 0 to 100. */
export function Steps({ percent, running, n = 20, className }) {
  const here = Math.floor((percent / 100) * n);
  return <span aria-hidden="true" className={cn('flex gap-0.5', className)}>{Array.from({ length: n }, (_, i) => <i key={i} className={cn('step size-2', i < here ? 'bg-to' : i === here && running ? 'carry bg-from' : 'bg-border')} style={{ '--i': i }} />)}</span>;
}

const PILE = [[0, '#ffc42e', 0.12], [1, 'var(--to)', 0.24], [2, '#ffc42e', 0.36], [1, 'var(--to)', 0.6, 1]];
/** Nothing's there yet, so the logo builds itself. It plays again when you point at it. */
export function Pile({ className }) {
  const [run, again] = usePixels();
  return (
    <svg viewBox="0 0 44 48" aria-hidden="true" className={cn('h-20 w-auto overflow-visible', className)} onPointerEnter={again}>
      <g key={run}>{PILE.map(([x, fill, late, up = 0]) => <rect key={late} x={x * 16} y={16 - up * 16} width="12" height="12" fill={fill} className="land" style={{ '--late': `${late}s` }} />)}<rect y="36" width="44" height="12" fill="var(--foreground)" className="catch" /></g>
    </svg>
  );
}
/** A part of a page without anything in it, and what to do about that. */
export const Empty = ({ title, text, children }) => <div className="grid min-h-72 place-content-center justify-items-center gap-3 p-6 text-center"><Pile className="mb-2" /><p className="text-lg">{title}</p>{text && <p className="text-muted-foreground">{text}</p>}{children}</div>;
