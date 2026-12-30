import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowUpRight, Check, Menu, Power, Search, Settings, X } from 'lucide-react';
import { cn } from 'cn';
import { inBar, isStill, useSettings } from '@/lib/settings';
import { allTransfers } from '@/lib/files';
import { api, ask, checkUpdate, get, go, opens, openUpdate, set, showError, untell, useApp } from '@/lib/store';
import { AUTHOR } from '@/lib/author';
import { MENU, PAGE } from '@/lib/pages';
import { Act, useWide } from '@/components/common/bits';
import { Button } from '@/components/ui/button';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';

const quit = () => { const going = allTransfers(get()).filter((t) => ['waiting', 'running'].includes(t.state)).length; if (get().unsaved || going) ask('Quit anyway?', get().unsaved ? `Your changes to ${get().unsaved} aren't saved, and are lost then.` : 'Files are still on their way. They stop, and have to be started again.', 'Quit', leave, true); else leave(); };
const leave = async () => { set({ closed: true }); await api('quit', {}).catch(() => {}); };

/** Pages that aren't in the menu, and the one they belong to. */
const HOME = { trash: 'files', open: 'files', capture: 'captures' };
export function TopNav() {
  const { route } = useApp();
  // The links fold into a menu in a narrow window, or when the text is made much larger.
  const wide = useWide(inBar ? 70 : 62);
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [route, wide]);
  const cell = 'grid min-w-12 place-items-center border-l text-muted-foreground transition-colors hover:bg-muted hover:text-foreground';
  const link = (id) => (
    <a key={id} href={`#/${id}`} aria-current={route === id || HOME[route] === id ? 'page' : undefined} className={cn('group flex items-center text-muted-foreground transition-colors hover:text-foreground', wide ? 'px-2' : 'min-h-12 border-b px-5')}>
      <span className={cn('label relative px-1.5 py-0.5 transition-colors duration-200', (route === id || HOME[route] === id) && cn('text-primary-foreground', !wide && 'bg-primary'))}>{PAGE[id].name}</span>
    </a>
  );
  const links = MENU.map(link);
  return (
    <header className="title-bar sticky top-0 z-40 border-b bg-background/95 backdrop-blur-sm">
      <div className="flex min-h-12 items-stretch">
        <a href="#/home" className="flex items-center gap-3 border-r px-5" aria-label="DevDrop, home">
          <img src="/icon.svg" alt="" className="size-7" /><span className="display text-base max-[28rem]:hidden">DevDrop</span>
        </a>
        {wide && <Links route={route}>{links}</Links>}
        <div className="ml-auto flex items-stretch">
          <button type="button" className={cell} aria-label="Search everything" title="Search everything (Ctrl+K)" onClick={() => set({ quick: true })}><Search className="size-5" aria-hidden="true" /></button>
          <a href="#/settings" aria-label="Settings" title="Settings" aria-current={route === 'settings' ? 'page' : undefined} className={cn(cell, route === 'settings' && 'text-foreground')}><Settings className="size-5" aria-hidden="true" /></a>
          {wide && <button type="button" className={cell} aria-label="Quit DevDrop" title="Quit" onClick={quit}><Power className="size-5" aria-hidden="true" /></button>}
          {!wide && <button type="button" className={cell} aria-expanded={open} aria-controls="menu" aria-label="Menu" onClick={() => setOpen(!open)}>{open ? <X className="size-5" aria-hidden="true" /> : <Menu className="size-5" aria-hidden="true" />}</button>}
          <button type="button" onClick={() => { if (!['home', 'connections'].includes(route)) go('connections'); set({ adding: true }); }} className="label flex items-center gap-2 bg-primary px-5 whitespace-nowrap text-primary-foreground transition-opacity hover:opacity-85">New connection</button>
        </div>
      </div>
      {!wide && open && <nav id="menu" aria-label="Main" className="enter grid max-h-[calc(100vh-4rem)] overflow-y-auto border-t">{links}<button type="button" onClick={quit} className="label min-h-12 px-6.5 text-left text-muted-foreground">Quit</button></nav>}
    </header>
  );
}

/** The menu. The mark behind the page you're on slides to the next one. */
function Links({ route, children }) {
  const nav = useRef(null);
  const mark = useRef(null);
  useLayoutEffect(() => {
    const look = () => {
      const now = nav.current.querySelector('[aria-current] > span');
      const [a, b] = [nav.current.getBoundingClientRect(), now?.getBoundingClientRect()];
      Object.assign(mark.current.style, b ? { opacity: 1, left: `${b.left - a.left}px`, top: `${b.top - a.top}px`, width: `${b.width}px`, height: `${b.height}px` } : { opacity: 0 });
    };
    look();
    const eye = new ResizeObserver(look); // Also once the letters are loaded.
    for (const one of nav.current.querySelectorAll('a')) eye.observe(one);
    return () => eye.disconnect();
  }, [route]);
  return <nav ref={nav} aria-label="Main" className="relative flex px-2"><i ref={mark} aria-hidden="true" className="absolute bg-primary transition-[left,width,opacity] duration-300 ease-settle" />{children}</nav>;
}

const LINK = 'text-foreground underline decoration-border underline-offset-4 hover:decoration-foreground';
/** The last line of every page. */
export function Footer() {
  const { update } = useApp();
  return (
    <footer className="flex flex-wrap items-center justify-between gap-x-8 gap-y-1 border-t px-6 py-1 min-h-(--control) text-sm text-muted-foreground">
      <p>Made by <a href={AUTHOR.github} target="_blank" rel="noreferrer" aria-label={`${AUTHOR.name} on GitHub, ${opens()}`} className={cn(LINK, 'font-medium')}>{AUTHOR.name}</a></p>
      {update && <div className="flex flex-wrap items-center gap-x-4 gap-y-2"><button type="button" onClick={() => set({ newsOpen: true })} aria-label={`Version ${update.version}, see what's new`} className={LINK}>Version {update.version}</button>{update.latest && !update.work ? <button type="button" onClick={openUpdate} className={LINK}>Version {update.latest.version} is ready</button> : !update.work && <Act size="sm" variant="link" busy="Checking…" onAct={checkUpdate} onError={showError}>Check for updates</Act>}</div>}
      <a href={AUTHOR.project} target="_blank" rel="noreferrer" aria-label={`DevDrop on GitHub, ${opens()}`} className={cn(LINK, 'flex items-center gap-1.5')}>GitHub<ArrowUpRight className="size-4" aria-hidden="true" /></a>
    </footer>
  );
}

/** Slow pixels falling behind the page. Decoration only, and gone when movement is reduced. */
export function Flakes() {
  useSettings();
  if (isStill()) return null;
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
      {Array.from({ length: 30 }, (_, i) => <i key={i} className="flake" style={{ left: `${(i * 61.8 + 3) % 100}%`, width: 3 + (i % 3), height: 3 + (i % 3), background: ['var(--input)', 'var(--from)', 'var(--input)', 'var(--to)'][i % 4], opacity: 0.25 + (i % 4) * 0.1, animationDuration: `${22 + (i % 12) * 2}s`, animationDelay: `${-i * 7.3}s` }} />)}
    </div>
  );
}

export function Toast() {
  const { toast } = useApp();
  return toast && <div aria-hidden={toast.action ? undefined : 'true'} className="rise fixed right-5 bottom-5 z-50 flex max-w-sm items-center gap-3 rounded-lg border border-good bg-raised px-5 py-4 font-medium"><Check className="land size-5 shrink-0 text-good" aria-hidden="true" /><span>{toast.message}</span>{toast.action && <Button size="sm" variant="outline" onClick={() => { untell(); Promise.resolve().then(toast.action.run).catch(showError); }}>{toast.action.label}</Button>}</div>;
}

export function MessageDialog() {
  const { dialog } = useApp();
  const [shown, setShown] = useState(dialog);
  useEffect(() => { if (dialog) setShown(dialog); }, [dialog]);
  const d = dialog ?? shown;
  const close = () => set({ dialog: null });
  return (
    <AlertDialog open={Boolean(dialog)} onOpenChange={(o) => { if (!o) close(); }}>
      <AlertDialogContent>
        <AlertDialogHeader className="place-items-start text-left"><AlertDialogTitle>{d?.title}</AlertDialogTitle><AlertDialogDescription className="break-words">{d?.text}</AlertDialogDescription></AlertDialogHeader>
        {d?.fix && <p><strong>What to do: </strong>{d.fix}</p>}
        <AlertDialogFooter>
          {d?.choices ? <><AlertDialogCancel>Go back</AlertDialogCancel>{d.choices.map(([label, run], i) => <AlertDialogAction key={label} variant={i ? 'outline' : 'default'} onClick={() => { Promise.resolve().then(run).catch(showError); }}>{label}</AlertDialogAction>)}</> : d?.yes ? <><AlertDialogCancel>Go back</AlertDialogCancel><AlertDialogAction variant={d.danger ? 'destructive' : 'default'} onClick={() => { const run = d.onYes; Promise.resolve().then(run).catch((e) => set({ dialog: { title: e.title ?? 'Something went wrong', text: e.detail ?? e.message ?? '', fix: e.fix } })); }}>{d.yes}</AlertDialogAction></> : <AlertDialogAction>OK</AlertDialogAction>}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
