// The starred and the recent things, above the connections in the list on the left.
import { ChevronRight, Folder, StarOff, X } from 'lucide-react';
import { cn } from 'cn';
import { at, useApp, visit } from '@/lib/store';
import { parent } from '@/lib/files';
import { clearRecent, drop, fold, openKept, useKept } from '@/lib/kept';
import { offer } from '@/components/common/right-click';
import { iconFor } from '@/components/files/items';

const SHOWN = 6;
/** `hint` is shown while there's nothing in it. Without one, it's left out then. */
function Part({ name, label, items, Icon, hint, menu = () => [] }) {
  const { saved } = useApp();
  const { folded } = useKept();
  if (!items.length && !hint) return null;
  const open = !folded.includes(name);
  const where = (one) => [saved.find((c) => c.id === one.id).name, parent(one.path)].filter(Boolean).join('/');
  return (
    <section aria-label={label} className="border-b">
      <h3 onContextMenu={offer(menu)}><button type="button" aria-expanded={open} className="flex min-h-9 w-full items-center gap-2 bg-raised px-5 text-left font-semibold" onClick={() => fold(name)}>
        <ChevronRight className={cn('size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')} aria-hidden="true" />{label}
      </button></h3>
      {open && !items.length && <p className="border-t px-6 py-2 text-sm text-muted-foreground">{hint}</p>}
      {open && items.length > 0 && <ul className="border-t py-1">{items.map((one) => {
        const Kind = iconFor(one);
        return (
          <li key={`${one.id}/${one.path}`} onContextMenu={offer(() => [
            { label: 'Open', Icon: Kind, run: () => openKept(one) }, { label: 'Show its folder', Icon: Folder, run: () => visit(at('files', one.id, parent(one.path))) },
            null, { label: name === 'starred' ? 'Take the star away' : 'Take it off this list', Icon, run: () => drop(name, one) },
          ])}>
            <button type="button" title={`${one.name}, in ${where(one)}`} className="flex min-h-8 w-full items-center gap-3 px-6 text-left text-sm hover:bg-raised" onClick={() => openKept(one)}>
              <Kind className={cn('size-4 shrink-0', one.type === 'folder' ? 'text-to' : 'text-muted-foreground')} aria-hidden="true" /><span className="min-w-0 truncate">{one.name}</span>
            </button>
          </li>);
      })}</ul>}
    </section>
  );
}
export function Kept() {
  const { saved } = useApp();
  const { starred, recent } = useKept();
  const there = (list) => list.filter((k) => saved.some((c) => c.id === k.id));
  return (
    <>
      <Part name="starred" label="Starred" Icon={StarOff} hint="Choose the star next to a file or folder to keep it here." items={there(starred)} />
      <Part name="recent" label="Recent" Icon={X} items={there(recent).slice(0, SHOWN)} menu={() => [{ label: 'Clear this list', Icon: X, run: clearRecent }]} />
    </>
  );
}
