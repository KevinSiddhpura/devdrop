// The three ways to show what's in a folder. What can be done with a thing comes from the page, as `on`.
import { useRef } from 'react';
import { Cloud, Ellipsis, Eye, File, FileSpreadsheet, FileText, Film, Folder, Image, Music, Star } from 'lucide-react';
import { cn } from 'cn';
import { opensIn, parent } from '@/lib/files';
import { size, when } from '@/lib/format';
import { isStarred, useKept } from '@/lib/kept';
import { useThumb } from '@/lib/thumbs';
import { MenuItems, offer } from '@/components/common/right-click';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';

const ICON = { text: FileText, pages: FileText, word: FileText, pdf: FileText, sheet: FileSpreadsheet, picture: Image, video: Film, audio: Music };
export function iconFor(item) {
  if (item.type === 'folder') return Folder;
  if (item.online) return Cloud;
  return ICON[opensIn(item)] ?? File;
}
/** A small picture of a file where there is one, and its icon everywhere else. */
export function Thumb({ id, item, cloud, className }) {
  const box = useRef(null);
  const url = useThumb(box, id, item, cloud);
  const Icon = iconFor(item);
  return <span ref={box} className={cn('grid place-items-center overflow-hidden bg-muted', className)}>{url ? <img src={url} alt="" draggable={false} data-thumb="" className="size-full object-cover" /> : <Icon className={cn('size-10', item.type === 'folder' ? 'text-to' : 'text-muted-foreground')} strokeWidth={1.25} aria-hidden="true" />}</span>;
}

/** Next to the name of what's starred. */
const Mark = ({ id, item }) => isStarred(useKept(), id, item.path) && <Star className="size-3.5 shrink-0 fill-current text-warn" role="img" aria-label="Starred" />;
const tickbox = 'size-4 accent-(--to)';
const More = ({ item, on }) => (
  <DropdownMenu><DropdownMenuTrigger asChild><Button size="icon" variant="ghost" className="size-10" aria-label={`More for ${item.name}`} title="More"><Ellipsis aria-hidden="true" /></Button></DropdownMenuTrigger><DropdownMenuContent align="end"><MenuItems items={on.menu(item)} /></DropdownMenuContent></DropdownMenu>
);
const Glance = ({ item, on, className }) => opensIn(item) && <Button size="icon" variant="ghost" data-look="" className={cn('size-10', className)} aria-label={`Preview ${item.name}`} title="Preview" onClick={() => on.look(item)}><Eye aria-hidden="true" /></Button>;
const Tick = ({ item, picked, on, className }) => <label className={cn('grid size-11 place-items-center', className)}><input type="checkbox" className={tickbox} aria-label={`Choose ${item.name}`} checked={picked.has(item.path)} onChange={(e) => on.tick(item, e)} /></label>;

/** What makes something in a list a thing that can be clicked, opened, dragged and dropped on. */
function behave(item, { picked, marked, over, faded, on }) {
  const isOver = item.type === 'folder' && over === item.path;
  const own = (e) => e.currentTarget.contains(e.target) && !e.target.closest('label, [aria-haspopup], [data-look]'); // Not its checkbox, preview or menu.
  return {
    ...on.source(item), ...(item.type === 'folder' ? on.target(item.path) : {}),
    onClick: (e) => { if (own(e)) on.pick(item, e); },
    onContextMenu: offer(() => { on.point(item); return on.menu(item); }),
    className: cn('select-none', isOver ? 'bg-to text-on-badge [&_*]:text-on-badge' : picked.has(item.path) ? 'bg-accent' : marked === item.path ? 'bg-raised' : 'hover:bg-raised', faded(item) && 'opacity-50'),
  };
}
const face = (item, picked) => ({ type: 'button', 'data-open': item.path, 'aria-pressed': picked.has(item.path), title: item.name });

export function List({ rows, wide, found, id, ...all }) {
  const { picked, on } = all;
  return (
    <ul>{rows.map((item) => {
      const Icon = iconFor(item);
      const { className, ...does } = behave(item, all);
      return (
        <li key={item.path} {...does} className={cn('grid min-h-11 items-center border-b pl-3', colsOf(wide), className)}>
          <Tick item={item} picked={picked} on={on} />
          <button {...face(item, picked)} className="flex min-h-11 min-w-0 items-center gap-3 text-left">
            <Icon className={cn('size-4 shrink-0', item.type === 'folder' ? 'text-to' : 'text-muted-foreground')} aria-hidden="true" />
            <span className="min-w-0"><span className="block truncate">{item.name}</span>{(found || !wide) && <span className="block truncate text-sm text-muted-foreground">{found ? parent(item.path) || 'All files' : [size(item.bytes), when(item.modified)].filter(Boolean).join(', ')}</span>}</span><Mark id={id} item={item} />
          </button>
          {wide && <span className="text-right text-sm text-muted-foreground tabular-nums">{size(item.bytes)}</span>}
          {wide && <span className="pl-6 text-sm text-muted-foreground tabular-nums">{when(item.modified)}</span>}
          <span className="flex justify-end"><Glance item={item} on={on} /></span>
          <More item={item} on={on} />
        </li>);
    })}</ul>
  );
}
export const colsOf = (wide) => (wide ? 'grid-cols-[2.75rem_minmax(0,1fr)_5.5rem_9.5rem_2.75rem_3rem]' : 'grid-cols-[2.75rem_minmax(0,1fr)_2.75rem_3rem]');

export function Compact({ rows, found, id, ...all }) {
  return (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-x-2 p-2">{rows.map((item) => {
      const Icon = iconFor(item);
      const { className, ...does } = behave(item, all);
      return (
        <li key={item.path} {...does} className={cn('group/tile flex min-w-0 items-center rounded-md', className)}>
          <Tick item={item} picked={all.picked} on={all.on} className="size-8 shrink-0" />
          <button {...face(item, all.picked)} className="flex min-h-8 min-w-0 flex-1 items-center gap-2 pr-2 text-left text-sm">
            <Icon className={cn('size-4 shrink-0', item.type === 'folder' ? 'text-to' : 'text-muted-foreground')} aria-hidden="true" /><span className="min-w-0 truncate">{item.name}{found && <span className="text-muted-foreground"> in {parent(item.path) || 'All files'}</span>}</span><Mark id={id} item={item} />
          </button>
          <Glance item={item} on={all.on} className="size-8 opacity-0 group-hover/tile:opacity-100 focus-visible:opacity-100" />
        </li>);
    })}</ul>
  );
}

export function Grid({ rows, found, id, cloud, ...all }) {
  const { picked, on } = all;
  const part = (some, label) => some.length > 0 && (
    <section aria-label={label} className="grid gap-2">
      <h3 className="caps text-muted-foreground">{label}</h3>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-3">{some.map((item) => {
        const { className, ...does } = behave(item, all);
        const folder = item.type === 'folder';
        return (
          <li key={item.path} {...does} className={cn('group/tile relative grid min-w-0 content-start overflow-hidden rounded-md border', picked.has(item.path) && 'border-to', className)}>
            {!folder && <Tick item={item} picked={picked} on={on} className={cn('absolute top-1 left-1 z-10 size-8 rounded-md bg-background/80', !picked.size && 'opacity-0 group-hover/tile:opacity-100 has-focus-visible:opacity-100')} />}
            {!folder && <Glance item={item} on={on} className="absolute top-1 right-1 z-10 size-8 rounded-md bg-background/80" />}
            {!folder && <Thumb id={id} item={item} cloud={cloud} className="aspect-4/3 w-full border-b" />}
            <div className="flex min-w-0 items-center">
              {folder && <Tick item={item} picked={picked} on={on} className="w-9 shrink-0" />}
              <button {...face(item, picked)} className={cn('flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left text-sm', !folder && 'pl-3')}>
                {folder && <Folder className="size-4 shrink-0 text-to" aria-hidden="true" />}<span className="min-w-0"><span className="block truncate">{item.name}</span>{found && <span className="block truncate text-muted-foreground">{parent(item.path) || 'All files'}</span>}</span><Mark id={id} item={item} />
              </button>
              <More item={item} on={on} />
            </div>
          </li>);
      })}</ul>
    </section>
  );
  return <div className="grid gap-5 p-5">{part(rows.filter((r) => r.type === 'folder'), 'Folders')}{part(rows.filter((r) => r.type !== 'folder'), 'Files')}</div>;
}
