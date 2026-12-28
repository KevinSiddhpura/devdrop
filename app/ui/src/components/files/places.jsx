import { ArrowUpRight, MonitorSmartphone, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { cn } from 'cn';
import { at, useApp } from '@/lib/store';
import { size } from '@/lib/format';
import { Section } from '@/components/common/bits';
import { ComputersDialog } from '@/components/files/dialogs';
import { AddButton } from '@/components/connections/dialogs';
import { iconOf } from '@/components/connections/list';
import { kindOf, webOf } from '@/lib/kinds';

const row = 'flex min-h-(--control) w-full items-center gap-3 px-6 py-2 text-left';
/** Every connection, next to the files of one. */
export function Places({ id, trash }) {
  const { saved } = useApp();
  const [computers, setComputers] = useState(null);
  const mark = (on) => (on ? 'bg-accent' : 'hover:bg-raised');
  return (
    <Section title="Places" bare>
      <nav aria-label="Places"><ul>{saved.map((c) => {
        const Kind = iconOf(c);
        const here = c.id === id;
        return (
          <li key={c.id} className="border-b">
            <a href={at('files', c.id)} aria-current={here && !trash ? 'page' : undefined} className={cn(row, mark(here && !trash))}><Kind className={cn('size-4 shrink-0', here ? 'text-to' : 'text-muted-foreground')} aria-hidden="true" /><span className="min-w-0 flex-1 font-medium break-words">{c.name}</span><span className="text-sm text-muted-foreground tabular-nums">{c.about ? size(c.about.size) : c.status === 'problem' ? 'Offline' : ''}</span></a>
            {here && <div className="grid pb-1 text-sm">
              {c.does.trash ? <a href={at('trash', c.id)} aria-current={trash ? 'page' : undefined} className={cn(row, 'min-h-9 py-1 pl-13', mark(trash))}><Trash2 className="size-4 text-muted-foreground" aria-hidden="true" />Trash</a>
                : <a href={webOf(c)} target="_blank" rel="noreferrer" title={`${kindOf(c).name} only shows its recycle bin on its website`} className={cn(row, 'min-h-9 py-1 pl-13 hover:bg-raised')}><Trash2 className="size-4 text-muted-foreground" aria-hidden="true" />Recycle bin<ArrowUpRight className="size-4 text-muted-foreground" aria-label="on its website" /></a>}
              {c.does.computers && <button type="button" className={cn(row, 'min-h-9 py-1 pl-13 hover:bg-raised')} onClick={() => setComputers(c)}><MonitorSmartphone className="size-4 text-muted-foreground" aria-hidden="true" />Computers</button>}
            </div>}
          </li>);
      })}</ul></nav>
      <div className="p-6"><AddButton variant="outline" size="sm" /></div>
      {computers && <ComputersDialog id={computers.id} name={computers.name} onClose={() => setComputers(null)} />}
    </Section>
  );
}
