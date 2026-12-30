import { Children, useEffect, useId, useState } from 'react';
import { ArrowLeft, CircleAlert, CircleCheck, Info, LayoutGrid, List, TriangleAlert } from 'lucide-react';
import { cn } from 'cn';
import { backTo } from '@/lib/pages';
import { useSettings } from '@/lib/settings';
import { goBack, showError, useApp } from '@/lib/store';
import { Art, Dots } from '@/components/common/pixels';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';

/** True when at least this many rem fit across, and down if `high` is given, so larger text switches to the simpler layout too. */
export function useWide(rem, high = 0) {
  const { text } = useSettings();
  const fits = () => window.innerWidth / (0.16 * text) >= rem && window.innerHeight / (0.16 * text) >= high;
  const [wide, setWide] = useState(fits);
  useEffect(() => {
    const update = () => setWide(fits());
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [text, rem, high]);
  return wide;
}

/** Whether a page is shown as one screen. In a small window, or with larger text, its parts are below each other and it scrolls. */
const useFits = () => useWide(72, 38);
/** A page that's as high as the window. Its Panes take the room that's left, so the buttons below them are always in view.
 *  It's the same element in a small window too. With another one, resizing would start the page again and lose what's typed in it. */
export const Screen = ({ children }) => <div className={useFits() ? 'screen' : undefined}>{children}</div>;
/** The parts of a page next to each other. Each one scrolls by itself if it has to. `cols` is how the width is shared. */
export function Panes({ cols = '1fr', children }) {
  const fits = useFits();
  return <div className="panes" style={fits ? { gridTemplateColumns: cols.replace(/([\d.]+)fr/g, 'minmax(0, $1fr)') } : undefined}>{children}</div>;
}

/** One part of a page. Its bar stays in view while you read it. */
export function Section({ n, title, meta, children, className, bare }) {
  return (
    <section aria-label={title}>
      <div className="part-bar flex min-h-11 items-center justify-between gap-4 py-1 px-6">
        <h2 className="label">{n && <span className="text-muted-foreground">{n} / </span>}{title}</h2>
        {meta && <div className="label text-right text-muted-foreground">{meta}</div>}
        <span aria-hidden="true" className="draw absolute inset-x-0 bottom-0 h-px bg-border" />
      </div>
      {bare ? children : <div className={cn('grid gap-5 py-5 px-6', className)}>{children}</div>}
    </section>
  );
}

/** Goes back one step. Always at the top left, with an arrow. The button is often gone afterwards, so the page gets the keyboard focus. */
export const Back = ({ children, onBack }) => <Act size="sm" variant="ghost" className="-ml-4.5 w-fit" onError={showError} onAct={async () => { await onBack(); requestAnimationFrame(() => { if (document.activeElement === document.body) document.getElementById('main')?.focus({ preventScroll: true }); }); }}><ArrowLeft aria-hidden="true" />{children}</Act>;
/** The way back to the page whose button brought you here, if there was one. */
const CameFrom = () => { const { from } = useApp(); return from && <Back onBack={goBack}>{backTo(from)}</Back>; };

/** `art` is the picture next to the title: the name of a scene, or something that shows running work. `action` is a button or a choice that's about the whole page. `back` takes the place of the link to the page you came from. */
export function Intro({ title, children, art, action, back = <CameFrom /> }) {
  const wide = useWide(action ? 80 : 62);
  return (
    <header className="enter flex flex-wrap items-center justify-between gap-x-10 gap-y-4 border-b px-6 py-5">
      <div className="grid min-w-0 flex-1 basis-96 gap-2">
        {back}
        <h1 className="display text-[clamp(1.875rem,2.7vw,3rem)]">{title}</h1>
        {children && <p className="max-w-[105ch] text-muted-foreground">{children}</p>}
      </div>
      {action}
      {art && wide && <div className="w-44 shrink-0">{typeof art === 'string' ? <Art kind={art} /> : art}</div>}
    </header>
  );
}

const ICONS = { block: CircleAlert, bad: CircleAlert, warn: TriangleAlert, info: Info, good: CircleCheck };
const TONE = { block: 'border-destructive [&>svg]:text-destructive', bad: 'border-destructive [&>svg]:text-destructive', warn: 'border-warn [&>svg]:text-warn', info: '', good: 'border-good [&>svg]:text-good' };
export function Note({ kind = 'info', title, detail, fix, children }) {
  const Icon = ICONS[kind];
  return (
    <Alert role={kind === 'bad' ? 'alert' : undefined} className={cn('enter', TONE[kind])}>
      <Icon aria-hidden="true" />
      <AlertTitle className="wrap-anywhere">{title}</AlertTitle>
      {(detail || fix || children) && (
        <AlertDescription>
          {detail && <p className="wrap-anywhere">{detail}</p>}
          {fix && <p className="wrap-anywhere text-foreground"><strong>What to do: </strong>{fix}</p>}
          {children}
        </AlertDescription>
      )}
    </Alert>
  );
}
export const ErrorNote = ({ error, children }) => error && <Note kind="bad" title={error.title ?? 'Something went wrong'} detail={error.detail ?? error.message} fix={error.fix}>{children}</Note>;


/** Runs an action and shows that it is busy. Errors go to onError. */
export function Act({ onAct, onError, busy = 'One moment…', children, disabled, ...props }) {
  const [running, setRunning] = useState(false);
  return (
    <Button disabled={disabled} aria-disabled={running || undefined} aria-busy={running} onClick={async () => {
      if (running) return; // Not disabled while busy, because that would lose keyboard focus.
      setRunning(true);
      try { await onAct(); } catch (e) { onError?.(e); } finally { setRunning(false); }
    }} {...props}>{running ? <><Dots />{busy}</> : children}</Button>
  );
}

export function Field({ label, hint, className, ...props }) {
  const id = useId();
  return (
    <div className={cn('grid content-start gap-2', className)}>
      <Label htmlFor={id} className="text-base">{label}</Label>
      <Input id={id} autoComplete="off" spellCheck={false} aria-describedby={hint ? `${id}-hint` : undefined} {...props} />
      {hint && <p id={`${id}-hint`} className="text-sm text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** A few short answers next to each other, of which one is on. */
export function Segments({ label, value, onChange, options }) {
  return (
    <ToggleGroup type="single" value={value} onValueChange={(v) => v && onChange(v)} aria-label={label}>
      {options.map(([v, text]) => <ToggleGroupItem key={v} value={v}>{text}</ToggleGroupItem>)}
    </ToggleGroup>
  );
}

export const VIEWS = [['list', 'List', List], ['grid', 'Grid', LayoutGrid]];
/** List or grid, the same everywhere. */
export const ViewSwitch = ({ value, onChange }) => <ToggleGroup type="single" className="shrink-0 flex-nowrap" value={value} onValueChange={(v) => v && onChange(v)} aria-label="Show as">{VIEWS.map(([v, name, Icon]) => <ToggleGroupItem key={v} value={v} aria-label={name} title={name} className="min-h-9 px-2.5"><Icon className="size-4" aria-hidden="true" /></ToggleGroupItem>)}</ToggleGroup>;

export const Bar = ({ children }) => <div className="flex flex-wrap items-center gap-3 border-t py-3 px-6">{Children.toArray(children)}</div>;
export const Row = ({ children, className }) => <div className={cn('flex flex-wrap items-center gap-3', className)}>{children}</div>;
export const Todo = ({ items }) => <ol className="grid gap-3">{items.map((t, i) => <li key={i} className="flex gap-4"><span aria-hidden="true" className="label grid size-7 shrink-0 place-items-center rounded-sm border border-input">{i + 1}</span><span>{t}</span></li>)}</ol>;

/** Something that can be opened. */
export const Fold = ({ title, children, open }) => <Accordion type="single" collapsible defaultValue={open ? 'x' : undefined} className="border-y"><AccordionItem value="x"><AccordionTrigger>{title}</AccordionTrigger><AccordionContent className="grid gap-5 px-1 pt-1">{children}</AccordionContent></AccordionItem></Accordion>;
