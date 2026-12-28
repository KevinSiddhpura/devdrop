import { useEffect, useState } from 'react';
import { cn } from 'cn';

const P = 18;
const grid = (cols, rows, x, y) => Array.from({ length: cols * rows }, (_, i) => [x + (i % cols) * P, y + Math.floor(i / cols) * P]);
const WIDTHS = [14, 32, 14, 50, 14, 50, 14, 32, 14, 32, 14, 50, 14, 14, 14, 50, 14, 50, 14, 32];
/** Letters drawn in squares, one string for each row. */
const letters = (x, rows) => rows.flatMap((row, r) => [...row].flatMap((c, i) => (c === '#' ? [[x + i * P, 20 + r * P]] : [])));
const SCENES = {
  connect: { from: grid(4, 5, 8, 20), to: grid(4, 5, 242, 20), path: grid(8, 1, 89, 56), a: 'var(--foreground)', b: 'var(--to)' },
  help: { from: grid(4, 5, 8, 20), to: letters(242, ['###.', '...#', '.##.', '....', '.#..']), a: 'var(--foreground)', b: 'var(--to)' },
  settings: { from: grid(4, 5, 8, 20), to: letters(170, ['.##.....', '#..#.....', '####..##', '#..#.#.#', '#..#..##']), a: 'var(--foreground)', b: 'var(--to)' },
};
const Outlines = ({ cells }) => cells.map(([x, y], i) => <rect key={i} x={x + 0.5} y={y + 0.5} width="13" height="13" fill="none" stroke="var(--border)" />);
const Drawing = ({ className, ...props }) => <svg viewBox="-4 -4 328 140" aria-hidden="true" className={cn('h-auto w-full max-w-md', className)} {...props} />;

/** Each little square is a document on its way. It plays once, and again when you point at it. */
function usePixels() { const [run, setRun] = useState(0); return [run, () => setRun((n) => n + 1)]; }
function Pixels({ kind, run }) {
  const s = SCENES[kind];
  return (
    <svg viewBox="-4 -4 328 140" aria-hidden="true" className="h-auto w-full max-w-md">
      {s.file && <path d="M82 46h134l18 18v68H82Z" fill="none" stroke="var(--input)" />}
      <Outlines cells={[...s.from, ...(s.path ?? [])]} />
      <g key={run}>{s.to.map(([x, y, w = 14], i) => { const [fx, fy] = s.from[i % s.from.length]; return <rect key={i} className="fly" x={x} y={y} width={w} height="14" style={{ '--i': i, '--dx': `${fx - x}px`, '--dy': `${fy - y}px`, '--a': s.a, '--b': s.b }} />; })}</g>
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
