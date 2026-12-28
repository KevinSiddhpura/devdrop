import { ArrowUpRight, FolderPlus, Globe, MonitorSmartphone, Plus, Share2, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { cn } from 'cn';
import { at, set, useApp } from '@/lib/store';
import { size } from '@/lib/format';
import { Section, useWide } from '@/components/common/bits';
import { offer } from '@/components/common/right-click';
import { SharesDialog } from '@/components/files/share-dialog';
import { Split } from '@/components/common/split';
import { AddressDialog } from '@/components/files/address-dialog';
import { ComputersDialog } from '@/components/files/dialogs';
import { Kept } from '@/components/files/kept';
import { Tree, Unfold, useCatch } from '@/components/files/tree';
import { AddButton } from '@/components/connections/dialogs';
import { carry, Groups } from '@/components/connections/groups';
import { rightClick, useConnectionActions } from '@/components/connections/list';
import { iconOf, kindOf, webOf } from '@/lib/kinds';

const row = 'flex min-h-(--control) w-full items-center gap-3 px-6 py-2 text-left';
/** Every connection in its group, next to the files of one. */
function Places({ id, path, trash }) {
  const { saved } = useApp();
  const { on, dialogs } = useConnectionActions();
  const [computers, setComputers] = useState(null);
  const [shares, setShares] = useState(null);
  const [address, setAddress] = useState(null);
  const catching = useCatch();
  const mark = (here) => (here ? 'bg-accent' : 'hover:bg-raised');
  const list = (some) => (
    <ul>{some.map((c) => {
      const Kind = iconOf(c);
      const here = c.id === id;
      return (
        <li key={c.id} {...carry(c)} {...catching.on(c.id, '')} onContextMenu={rightClick(c, on)} className={cn('border-b', catching.over === `${c.id}/` && 'outline-2 -outline-offset-2 outline-to')}>
          <div className="relative"><Unfold id={c.id} path="" name={c.name} className="left-0 h-full" />
          <a href={at('files', c.id)} draggable={false} aria-current={here && !trash ? 'page' : undefined} className={cn(row, mark(here && !trash))}><Kind className={cn('size-4 shrink-0', here ? 'text-to' : 'text-muted-foreground')} aria-hidden="true" /><span className="min-w-0 flex-1 font-medium wrap-anywhere">{c.name}</span><span className="text-sm text-muted-foreground tabular-nums">{c.about ? size(c.about.size) : c.status === 'problem' ? 'Offline' : ''}</span></a>
          </div>
          <Tree id={c.id} name={c.name} here={here && !trash ? path : null} catching={catching} />
          {here && <div className="grid pb-1 text-sm">
            {c.does.trash ? <a href={at('trash', c.id)} draggable={false} aria-current={trash ? 'page' : undefined} className={cn(row, 'min-h-9 py-1 pl-13', mark(trash))}><Trash2 className="size-4 text-muted-foreground" aria-hidden="true" />Trash</a>
              : <a href={webOf(c)} draggable={false} target="_blank" rel="noreferrer" title={`${kindOf(c).name} only shows its recycle bin on its website`} className={cn(row, 'min-h-9 py-1 pl-13 hover:bg-raised')}><Trash2 className="size-4 text-muted-foreground" aria-hidden="true" />Recycle bin<ArrowUpRight className="size-4 text-muted-foreground" aria-label="on its website" /></a>}
            {c.does.shares && <button type="button" className={cn(row, 'min-h-9 py-1 pl-13 hover:bg-raised')} onClick={() => setShares(c)}><Share2 className="size-4 text-muted-foreground" aria-hidden="true" />Shared</button>}
            {c.does.computers && <button type="button" className={cn(row, 'min-h-9 py-1 pl-13 hover:bg-raised')} onClick={() => setComputers(c)}><MonitorSmartphone className="size-4 text-muted-foreground" aria-hidden="true" />Computers</button>}
            {c.does.address && <button type="button" className={cn(row, 'min-h-9 py-1 pl-13 hover:bg-raised')} onClick={() => setAddress(c)}><Globe className="size-4 text-muted-foreground" aria-hidden="true" />Domain for links</button>}
          </div>}
        </li>);
    })}</ul>
  );
  return (
    <div className="min-h-full" onContextMenu={offer(() => [{ label: 'New connection', Icon: Plus, run: () => set({ adding: true }) }, saved.length > 0 && { label: 'New group', Icon: FolderPlus, run: () => on.newGroup() }].filter(Boolean))}>
      <Section title="Places" bare>
        <nav aria-label="Places"><Kept /><Groups tight items={saved} on={on}>{list}</Groups></nav>
        <div className="p-6"><AddButton variant="outline" size="sm" /></div>
        {computers && <ComputersDialog id={computers.id} name={computers.name} onClose={() => setComputers(null)} />}
        {shares && <SharesDialog id={shares.id} name={shares.name} onClose={() => setShares(null)} />}
        {address && <AddressDialog id={address.id} name={address.name} onClose={() => setAddress(null)} />}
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
