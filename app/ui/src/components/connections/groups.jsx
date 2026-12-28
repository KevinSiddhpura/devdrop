// Groups of connections, on the Connections page and in the list next to the files.
import { useState } from 'react';
import { ChevronRight, ChevronsDownUp, ChevronsUpDown, FolderPlus, Pencil } from 'lucide-react';
import { cn } from 'cn';
import { byGroup, moveToGroup } from '@/lib/groups';
import { change, useSettings } from '@/lib/settings';
import { get, set, showError, useApp } from '@/lib/store';
import { FormDialog } from '@/components/connections/dialogs';
import { Field } from '@/components/common/bits';
import { offer } from '@/components/common/right-click';
import { Button } from '@/components/ui/button';

const MINE = 'application/x-devdrop-connection';
/** Lets a connection be dragged to another group. */
export const carry = (c) => ({
  draggable: true,
  onDragStart: (e) => {
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData(MINE, c.id);
    e.dataTransfer.setDragImage(e.currentTarget, 12, 12);
    setTimeout(() => set({ carried: c })); // Changing the page right away would end the drag.
  },
  onDragEnd: () => set({ carried: null }),
});
/** A place where a carried connection can be dropped. `onDrop` gets it. */
function Target({ onDrop, className, children, as: As = 'div', ...props }) {
  const [over, setOver] = useState(false);
  const fits = (e) => e.dataTransfer.types.includes(MINE);
  return (
    <As {...props} className={cn(className, over && 'outline-2 -outline-offset-2 outline-to')}
      onDragOver={(e) => { if (!fits(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setOver(true); }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(false); }}
      onDrop={(e) => { if (!fits(e)) return; e.preventDefault(); setOver(false); const c = get().saved.find((x) => x.id === e.dataTransfer.getData(MINE)); set({ carried: null }); if (c) onDrop(c); }}>{children}</As>
  );
}

/** The connections without a group first, then each group under its name. `children` draws a list of them. */
export function Groups({ items, on, tight, children }) {
  const { closed } = useSettings();
  const { carried } = useApp();
  const move = (group) => (c) => moveToGroup([c], group).catch(showError);
  const groups = byGroup(items);
  const zone = 'grid min-h-14 place-items-center border border-dashed border-input p-3 text-center text-sm text-muted-foreground';
  return (
    <div className={tight ? 'grid' : 'grid gap-5'}>
      {groups.map(([name, list]) => {
        if (!name) return <Target key="" onDrop={move('')}>{children(list)}</Target>;
        const open = !closed.includes(name);
        const toggle = () => change({ closed: open ? [...closed, name] : closed.filter((n) => n !== name) });
        const wrong = list.filter((c) => c.problem).length;
        return (
          <Target as="section" key={name} aria-label={name} onDrop={move(name)} className={cn('grid min-w-0', !tight && 'gap-2')}>
            <div onContextMenu={offer(() => [{ label: open ? 'Fold up' : 'Unfold', Icon: open ? ChevronsDownUp : ChevronsUpDown, run: toggle }, { label: 'Rename group', Icon: Pencil, run: () => on.renameGroup(name) }, { label: 'Take everything out', Icon: FolderPlus, run: () => moveToGroup(list, '') }])} className={cn('group/head flex items-center justify-between gap-2', tight && 'min-h-9 border-b bg-raised pr-1 pl-5')}>
              <h3 className="min-w-0"><button type="button" aria-expanded={open} className="flex min-h-9 items-center gap-2 text-left" onClick={toggle}>
                <ChevronRight className={cn('size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')} aria-hidden="true" /><span className="font-semibold break-words">{name}</span><span className="shrink-0 text-sm text-muted-foreground">{list.length}{!open && wrong > 0 && `, ${wrong} not connected`}</span>
              </button></h3>
              <Button size="icon" variant="ghost" className={cn('size-9', tight && 'opacity-0 group-hover/head:opacity-100 focus-visible:opacity-100')} aria-label={`Rename the group ${name}`} title="Rename group" onClick={() => on.renameGroup(name)}><Pencil aria-hidden="true" /></Button>
            </div>
            {open && children(list)}
          </Target>);
      })}
      {carried && carried.group && groups.every(([name]) => name) && <Target className={cn(zone, tight && 'm-3')} onDrop={move('')}>Drop here to take it out of {carried.group}</Target>}
      {carried && <Target className={cn(zone, tight && 'm-3')} onDrop={(c) => on.newGroup(c)}>Drop here for a new group</Target>}
    </div>
  );
}

const choice = 'flex min-h-11 cursor-pointer items-center gap-3 border-t px-4 first:border-t-0 hover:bg-raised';
/** Makes a group out of some connections. `first` is ticked already. */
export function NewGroupDialog({ first, onClose }) {
  const { saved } = useApp();
  const [name, setName] = useState('');
  const [ticked, setTicked] = useState(new Set(first ? [first.id] : []));
  const tick = (id) => setTicked((old) => { const next = new Set(old); if (!next.delete(id)) next.add(id); return next; });
  return (
    <FormDialog title="New group" about="Groups keep connections that belong together under one name." yes="Make group" ready={Boolean(name.trim() && ticked.size)} onClose={onClose} onSave={() => moveToGroup(saved.filter((c) => ticked.has(c.id)), name.trim())}>
      <Field label="Name" placeholder="Work" autoFocus maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
      <fieldset className="grid gap-2"><legend className="mb-2">What goes in it</legend><div className="max-h-[35vh] overflow-y-auto border">{saved.map((c) => <label key={c.id} className={choice}><input type="checkbox" className="size-4 accent-(--to)" checked={ticked.has(c.id)} onChange={() => tick(c.id)} /><span className="min-w-0 flex-1 break-words">{c.name}</span>{c.group && <span className="text-sm text-muted-foreground">Now in {c.group}</span>}</label>)}</div></fieldset>
    </FormDialog>
  );
}
/** The same as dragging one to a group, for everybody who doesn't drag. */
export function ToGroupDialog({ entry, onClose }) {
  const { saved } = useApp();
  const names = byGroup(saved).map(([n]) => n).filter(Boolean);
  const [to, setTo] = useState(entry.group ? entry.group : names[0] ?? null); // null is a new one.
  const [name, setName] = useState('');
  const options = [...names.map((n) => [n, n]), ...(entry.group ? [['', 'No group']] : []), [null, 'New group']];
  const target = to === null ? name.trim() : to;
  return (
    <FormDialog title={`Move ${entry.name} to a group`} about={entry.group ? `It's in ${entry.group} now.` : 'It isn\'t in a group now.'} yes="Move" ready={target !== (entry.group ?? '') && (to !== null || Boolean(target))} onClose={onClose} onSave={() => moveToGroup([entry], target)}>
      <div role="radiogroup" aria-label="Group" className="max-h-[40vh] overflow-y-auto border">{options.map(([value, label]) => <label key={String(value)} className={choice}><input type="radio" name="group" className="size-4 accent-(--to)" checked={to === value} onChange={() => setTo(value)} /><span className="min-w-0 break-words">{label}</span></label>)}</div>
      {to === null && <Field label="Name of the new group" placeholder="Work" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />}
    </FormDialog>
  );
}
