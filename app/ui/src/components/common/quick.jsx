// Finds anything from anywhere: files in every connection or only in one, what was starred or opened lately, connections and pages. Ctrl+K opens it.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, CircleHelp, House, Search, Settings, ListFilter, Share2, Star } from 'lucide-react';
import { cn } from 'cn';
import { api, at, get, set, useApp, visit } from '@/lib/store';
import { parent } from '@/lib/files';
import { iconOf } from '@/lib/kinds';
import { openKept, useKept } from '@/lib/kept';
import { Dots } from '@/components/common/pixels';
import { iconFor } from '@/components/files/items';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';

const PAGES = [['home', 'Home', House], ['shared', 'Shared', Share2], ['captures', 'Captures', Camera], ['settings', 'Settings', Settings], ['help', 'Help', CircleHelp]];
const EACH = 12; // How many files of one connection are shown.

export function QuickSearch() {
  const { quick } = useApp();
  useEffect(() => {
    const press = (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'k' || e.defaultPrevented) return;
      e.preventDefault();
      if (get().quick) set({ quick: false }); else if (!document.querySelector('[role=dialog], [role=alertdialog]')) set({ quick: true });
    };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, []);
  return quick ? <Finder first={quick.only} onClose={() => set({ quick: false })} /> : null;
}

/** `first` is the connection that it searches at first. Without it, that's all of them. */
function Finder({ first, onClose }) {
  const { saved, route, place } = useApp();
  const { starred, recent } = useKept();
  const [text, setText] = useState(route === 'files' ? place.find : '');
  const [only, setOnly] = useState(first ?? null);
  const [found, setFound] = useState({}); // connection -> { items, more } as found there, or null when that didn't work.
  const [here, setHere] = useState(0);
  const list = useRef(null);
  const field = useRef(null);
  const wanted = text.trim().toLowerCase();
  const works = saved.filter((c) => (only ? c.id === only : c.status !== 'locked'));
  const asks = wanted.length > 1;
  useEffect(() => {
    setFound({}); setHere(0);
    if (!asks) return undefined;
    let mine = true;
    const put = (id, items) => mine && setFound((old) => ({ ...old, [id]: items }));
    const t = setTimeout(() => { for (const c of works) api('files/search', { id: c.id, text: wanted }).then((r) => put(c.id, r), () => put(c.id, null)); }, 300);
    return () => { mine = false; clearTimeout(t); };
  }, [wanted, only]);

  const parts = useMemo(() => {
    const fits = (name) => name.toLowerCase().includes(wanted);
    const nameOf = (id) => saved.find((c) => c.id === id)?.name;
    const file = (one) => ({ key: `${one.id}/${one.path}`, label: one.name, about: [nameOf(one.id), parent(one.path)].filter(Boolean).join('/'), Icon: iconFor(one), folder: one.type === 'folder', run: () => openKept(one) });
    const own = (some) => some.filter((k) => nameOf(k.id) && (!only || k.id === only) && fits(k.name)).map(file);
    const all = ({ id, path = '' }) => ({ key: `all/${id}`, label: 'Show all of them in Files', Icon: ListFilter, run: () => visit(at('files', id, path, text.trim())) });
    const stars = own(starred);
    const known = new Set(stars.map((s) => s.key));
    const lately = own(recent).filter((r) => !known.has(r.key)).slice(0, wanted ? 5 : 8);
    for (const r of lately) known.add(r.key);
    return [
      ['Starred', stars.slice(0, 8)], ['Recent', lately],
      ['Connections', only ? [] : saved.filter((c) => fits(c.name)).map((c) => ({ key: c.id, label: c.name, about: c.group, Icon: iconOf(c), run: () => visit(at('files', c.id)) }))],
      ['Pages', wanted && !only ? PAGES.filter(([, name]) => fits(name)).map(([route, name, Icon]) => ({ key: route, label: name, Icon, run: () => visit(`#/${route}`) })) : []],
      ...works.map((c) => {
        const { items = [], more } = found[c.id] ?? {};
        const fresh = items.slice(0, EACH).map((i) => file({ ...i, id: c.id })).filter((i) => !known.has(i.key));
        return [`In ${c.name}`, [...fresh, ...(items.length > (only ? 0 : EACH) || more ? [all(place.id === c.id ? place : { id: c.id })] : [])]];
      }),
    ].filter(([, items]) => items.length);
  }, [wanted, only, found, starred, recent, saved]);
  const flat = parts.flatMap(([, items]) => items);
  const now = Math.min(here, flat.length - 1);
  const waiting = asks && works.some((c) => !(c.id in found));
  const failed = works.filter((c) => found[c.id] === null);
  const choose = (one) => { onClose(); setTimeout(one.run); }; // The dialog gives the focus back first.
  useEffect(() => { list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }); }, [now]);
  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (flat.length) setHere((now + (e.key === 'ArrowDown' ? 1 : -1) + flat.length) % flat.length); } else if (e.key === 'Enter' && flat[now]) { e.preventDefault(); choose(flat[now]); }
  };
  let n = -1;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent aria-describedby={undefined} showCloseButton={false} className="top-[12vh] flex max-h-[70vh] max-w-2xl translate-y-0 flex-col gap-0 overflow-hidden p-0">
        <DialogTitle className="sr-only">Quick search</DialogTitle>
        <div className="flex items-center gap-3 border-b px-5"><Search className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <input ref={field} autoFocus onFocus={(e) => e.target.select()} role="combobox" aria-expanded="true" aria-controls="quick" aria-activedescendant={flat[now] ? `quick-${now}` : undefined} aria-label="Search everything" placeholder={only ? `Search in ${saved.find((c) => c.id === only)?.name}` : 'Search everywhere'} className="min-h-14 min-w-0 flex-1 bg-transparent text-lg outline-none" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKeyDown} />
          {waiting && <Dots />}
        </div>
        {saved.length > 0 && <div role="group" aria-label="Where to search" className="flex max-h-28 flex-wrap gap-2 overflow-y-auto border-b px-5 py-2.5">{[[null, 'Everywhere'], ...saved.map((c) => [c.id, c.name])].map(([id, name]) => <button key={id} type="button" aria-pressed={only === id} className={cn('max-w-56 truncate border px-2.5 py-1 text-sm', only === id ? 'border-to bg-accent' : 'text-muted-foreground hover:text-foreground')} onClick={() => { setOnly(id); field.current.focus(); }}>{name}</button>)}</div>}
        <div ref={list} id="quick" role="listbox" aria-label="Found" className="min-h-0 overflow-y-auto py-2">
          {parts.map(([label, items]) => (
            <div key={label} role="group" aria-label={label}><p aria-hidden="true" className="label px-5 pt-3 pb-1 text-muted-foreground">{label}</p>{items.map((one) => {
              const i = ++n;
              return (
                <div key={one.key} id={`quick-${i}`} role="option" aria-selected={i === now} className={cn('flex min-h-10 cursor-pointer items-center gap-3 px-5', i === now && 'bg-accent')} onPointerMove={() => setHere(i)} onClick={() => choose(one)}>
                  {label === 'Starred' ? <Star className="size-4 shrink-0 fill-current text-warn" aria-hidden="true" /> : <one.Icon className={cn('size-4 shrink-0', one.folder ? 'text-to' : 'text-muted-foreground')} aria-hidden="true" />}
                  <span className="min-w-0 flex-1 truncate">{one.label}</span>{one.about && <span className="max-w-[45%] truncate text-sm text-muted-foreground">{one.about}</span>}
                </div>);
            })}</div>))}
          {!flat.length && !waiting && <p className="px-5 py-3 text-muted-foreground">{asks ? 'Nothing has that in its name' : 'Type a part of a name'}</p>}
          {failed.length > 0 && <p className="px-5 py-3 text-sm text-muted-foreground">Not searched, because {failed.length === 1 ? 'it doesn\'t answer' : 'they don\'t answer'}: {failed.map((c) => c.name).join(', ')}</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
