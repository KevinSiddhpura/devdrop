import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Check, Copy, ChevronDown, ChevronUp, FolderOpen, RotateCw, TriangleAlert, X } from 'lucide-react';
import { showError, useApp } from '@/lib/store';
import { allTransfers, canRetry, cancel, clearFinished, retry, show } from '@/lib/files';
import { plural, size } from '@/lib/format';
import { Steps } from '@/components/common/pixels';
import { Button } from '@/components/ui/button';

const STATE = { waiting: 'Waiting', running: '', done: 'Done', failed: 'Not done', cancelled: 'Cancelled' };
const share = (t) => (t.size ? Math.min(100, Math.floor((t.done / t.size) * 100)) : 0);

function Item({ t }) {
  const Way = t.state === 'done' ? Check : t.state === 'failed' ? TriangleAlert : { upload: ArrowUp, copy: Copy }[t.kind] ?? ArrowDown;
  const act = (run) => () => Promise.resolve().then(() => run(t)).catch(showError);
  return (
    <li className="relative flex min-h-11 items-center gap-3 border-t px-6 py-1.5 first:border-t-0">
      <Way className={`size-4 shrink-0 ${t.state === 'failed' ? 'text-destructive' : t.state === 'done' ? 'text-good' : 'text-muted-foreground'}`} aria-hidden="true" />
      <div className="min-w-0 flex-1"><p className="truncate" title={t.path}>{t.name}</p>{t.problem && <p className="text-sm text-muted-foreground">{t.problem.title}. {t.problem.fix || t.problem.detail}</p>}</div>
      <span className="text-sm text-muted-foreground tabular-nums">{t.state === 'running' ? `${t.again ? 'Trying again, ' : ''}${size(t.done)}${t.size ? ` of ${size(t.size)}` : ''}` : `${STATE[t.state]}${t.state === 'done' ? `, ${size(t.size)}` : ''}`}</span>
      {['waiting', 'running'].includes(t.state) && <Button size="icon" variant="ghost" className="size-9" aria-label={`Cancel ${t.name}`} title="Cancel" onClick={act(cancel)}><X aria-hidden="true" /></Button>}
      {canRetry(t) && <Button size="icon" variant="ghost" className="size-9" aria-label={`Try ${t.name} again`} title="Try again" onClick={act(retry)}><RotateCw aria-hidden="true" /></Button>}
      {t.kind === 'download' && t.state === 'done' && <Button size="icon" variant="ghost" className="size-9" aria-label={`Show ${t.name} in its folder`} title="Show in folder" onClick={act(show)}><FolderOpen aria-hidden="true" /></Button>}
      {t.state === 'running' && <span aria-hidden="true" className="absolute bottom-0 left-0 h-0.5 bg-to transition-[width] duration-300" style={{ width: `${share(t)}%` }} />}
    </li>
  );
}

/** Everything that's going up or down, at the bottom of every page. */
export function Dock() {
  const app = useApp();
  const [open, setOpen] = useState(false);
  const all = allTransfers(app);
  const box = useRef(null);
  // Messages come up above it, and never over what's on its way.
  useEffect(() => {
    const el = document.documentElement;
    if (!box.current) { el.style.removeProperty('--dock'); return undefined; }
    const eye = new ResizeObserver(() => el.style.setProperty('--dock', `${box.current?.offsetHeight ?? 0}px`));
    eye.observe(box.current);
    return () => { eye.disconnect(); el.style.removeProperty('--dock'); };
  }, [all.length > 0]);
  if (!all.length) return null;
  const going = all.filter((t) => ['waiting', 'running'].includes(t.state));
  const failed = all.filter((t) => t.state === 'failed').length;
  const [done, whole] = [going.reduce((n, t) => n + t.done, 0), going.reduce((n, t) => n + t.size, 0)];
  const percent = whole ? Math.floor((done / whole) * 100) : 0;
  return (
    <section ref={box} aria-label="Files on their way" className="rise relative z-30 border-t bg-raised">
      {going.length > 0 && <span aria-hidden="true" className="absolute -top-px left-0 h-0.5 bg-to transition-[width] duration-300" style={{ width: `${percent}%` }} />}
      <div className="flex min-h-11 items-center gap-3 px-6">
        <button type="button" aria-expanded={open} className="flex min-h-11 min-w-0 flex-1 items-center gap-3 text-left" onClick={() => setOpen(!open)}>
          {open ? <ChevronDown className="size-4 text-muted-foreground" aria-hidden="true" /> : <ChevronUp className="size-4 text-muted-foreground" aria-hidden="true" />}
          <span>{going.length ? `${plural(going.length, 'file')} on the way, ${percent}%` : `${plural(all.filter((t) => t.state === 'done').length, 'file')} done`}{failed > 0 && <span className="text-destructive">, {failed} not done</span>}</span>
          {going.length > 0 && <Steps percent={percent} running className="max-md:hidden" />}
        </button>
        {going.length < all.length && <Button size="sm" variant="ghost" onClick={() => clearFinished().catch(showError)}>Clear finished</Button>}
      </div>
      {open && <ul className="enter max-h-[38vh] overflow-y-auto border-t bg-background">{all.map((t) => <Item key={t.key} t={t} />)}</ul>}
    </section>
  );
}
