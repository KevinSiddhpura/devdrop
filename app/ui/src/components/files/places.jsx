import { ArrowUpRight, FolderPlus, Plus, Trash2 } from 'lucide-react';
import { cn } from 'cn';
import { at, set, useApp } from '@/lib/store';
import { size } from '@/lib/format';
import { Section, useWide } from '@/components/common/bits';
import { MenuItems, offer } from '@/components/common/right-click';
import { Split } from '@/components/common/split';
import { Kept } from '@/components/files/kept';
import { Tree, Unfold, useCatch } from '@/components/files/tree';
import { carry, Groups } from '@/components/connections/groups';
import { More, rightClick, said, useConnectionActions } from '@/components/connections/list';
import { iconOf, kindOf, webOf } from '@/lib/kinds';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';

const row = 'flex min-h-(--control) w-full items-center gap-3 px-6 py-2 text-left';
/** Every connection in its group, next to the files of one. */
function Places({ id, path, trash }) {
  const { saved } = useApp();
  const { on, dialogs } = useConnectionActions();
  const catching = useCatch();
  const mark = (here) => (here ? 'bg-accent' : 'hover:bg-raised');
  const list = (some) => (
    <ul>{some.map((c) => {
      const Kind = iconOf(c);
      const here = c.id === id;
      return (
        <li key={c.id} {...carry(c)} {...catching.on(c.id, '')} onContextMenu={rightClick(c, on)} className={cn('border-b', catching.over === `${c.id}/` && 'outline-2 -outline-offset-2 outline-to')}>
          <div className="group/place relative"><Unfold id={c.id} path="" name={c.name} className="left-0 h-full" />
          <a href={at('files', c.id)} draggable={false} aria-current={here && !trash ? 'page' : undefined} className={cn(row, 'pr-11', mark(here && !trash))}><Kind className={cn('size-4 shrink-0', here ? 'text-to' : 'text-muted-foreground')} aria-hidden="true" /><span className="min-w-0 flex-1 font-medium wrap-anywhere">{c.name}</span><span title={c.problem?.title} className={cn('text-right text-sm text-muted-foreground tabular-nums', c.status === 'locked' && 'text-warn')}>{c.status === 'locked' ? said(c) : c.status === 'problem' ? 'Offline' : c.about ? size(c.about.size) : ''}</span></a>
          <More c={c} on={on} className="absolute top-1/2 right-0 size-9 -translate-y-1/2" />
          </div>
          <Tree id={c.id} name={c.name} here={here && !trash ? path : null} catching={catching} />
          {here && <div className="grid pb-1 text-sm">
            {c.does.trash ? <a href={at('trash', c.id)} draggable={false} aria-current={trash ? 'page' : undefined} className={cn(row, 'min-h-9 py-1 pl-13', mark(trash))}><Trash2 className="size-4 text-muted-foreground" aria-hidden="true" />Trash</a>
              : <a href={webOf(c)} draggable={false} target="_blank" rel="noreferrer" title={`${kindOf(c).name} only shows its recycle bin on its website`} className={cn(row, 'min-h-9 py-1 pl-13 hover:bg-raised')}><Trash2 className="size-4 text-muted-foreground" aria-hidden="true" />Recycle bin<ArrowUpRight className="size-4 text-muted-foreground" aria-label="on its website" /></a>}
          </div>}
        </li>);
    })}</ul>
  );
  const adding = () => [{ label: 'New connection', Icon: Plus, run: () => set({ adding: true }) }, saved.length > 0 && { label: 'New group', Icon: FolderPlus, run: () => on.newGroup() }].filter(Boolean);
  const add = <DropdownMenu><DropdownMenuTrigger asChild><Button size="sm" variant="ghost" className="-mr-3" title="Add a connection or a group"><Plus aria-hidden="true" />Add</Button></DropdownMenuTrigger><DropdownMenuContent align="end"><MenuItems items={adding()} /></DropdownMenuContent></DropdownMenu>;
  return (
    <div className="min-h-full" onContextMenu={offer(adding)}>
      <Section title="Places" bare meta={add}>
        <nav aria-label="Places"><Kept /><Groups items={saved} on={on}>{list}</Groups></nav>
        {dialogs}
      </Section>
    </div>
  );
}

/** A page with that list on its left. Its edge can be dragged. */
export function PlacesBeside({ id, path, trash, children }) {
  const places = <Places id={id} path={path} trash={trash} />;
  return <Split wide={useWide(56)} label="Width of the list of places" list={places} narrow={<div className="border-b">{places}</div>}>{children}</Split>;
}
