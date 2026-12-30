import { Folder } from 'lucide-react';
import { ending, opensIn, parent } from '@/lib/files';
import { num, plural, size, when } from '@/lib/format';
import { aboutLink } from '@/lib/links';
import { iconOf, isCloud, kindOf } from '@/lib/kinds';
import { MenuItems } from '@/components/common/right-click';
import { StarButton, Thumb } from '@/components/files/items';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';

const Facts = ({ facts }) => <dl className="grid gap-3">{facts.filter(([, value]) => value).map(([label, value]) => <div key={label}><dt className="label text-muted-foreground">{label}</dt><dd className="wrap-anywhere">{value}</dd></div>)}</dl>;
const what = (item) => { if (item.type === 'folder') return 'Folder'; const end = item.name.includes('.') ? ending(item.name) : ''; return end && end.length < 8 ? `${end.toUpperCase()} file` : 'File'; };

/** The panel on the right: about what's chosen, or about the folder when nothing is. */
export function DetailsPanel({ connection, path, items, chosen, on }) {
  const cloud = isCloud(connection);
  const [item] = chosen;
  const Kind = iconOf(connection);
  const bytes = (list) => list.reduce((n, i) => n + (i.bytes ?? 0), 0);
  const folders = (list) => list.filter((i) => i.type === 'folder').length;
  const counted = (list) => [folders(list) && plural(folders(list), 'folder'), list.length - folders(list) && plural(list.length - folders(list), 'file')].filter(Boolean).join(', ') || 'Nothing yet';
  return (
    <aside aria-label="Details" className="border-l">
      {!item ? (
        <div className="grid gap-5 p-5">
          <p className="flex items-center gap-3 font-semibold">{path ? <Folder className="size-5 shrink-0 text-to" aria-hidden="true" /> : <Kind className="size-5 shrink-0 text-to" aria-hidden="true" />}<span className="min-w-0 wrap-anywhere">{path ? path.split('/').at(-1) : connection.name}</span></p>
          <Facts facts={[['In this folder', items && counted(items)], ['Size of these files', items && bytes(items) > 0 && size(bytes(items))], ['Where', `${kindOf(connection).name}${cloud ? `, ${connection.account}` : ''}`], ['Used in total', connection.about && `${size(connection.about.size)}${connection.about.limit ? ` of ${size(connection.about.limit)}` : ''}`]]} />
          <p className="text-sm text-muted-foreground">A click opens something. Tick it to see more about it here, and then a click anywhere on other things ticks them too.</p>
        </div>
      ) : chosen.length > 1 ? (
        <div className="grid gap-5 p-5"><p className="font-semibold">{num(chosen.length)} chosen</p><Facts facts={[['These are', counted(chosen)], ['Size of the files', bytes(chosen) > 0 && size(bytes(chosen))]]} /></div>
      ) : (
        <div className="grid gap-5 p-5">
          <Thumb key={item.path} id={connection.id} item={item} cloud={cloud} className="aspect-4/3 w-full border" />
          <div className="flex items-start gap-2"><p className="min-w-0 flex-1 font-semibold wrap-anywhere">{item.name}</p><StarButton id={connection.id} item={item} className="-my-2 -mr-2 opacity-100" /></div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => on.open(item)}>{on.opening(item)}</Button>
            {opensIn(item) && <Button size="sm" variant="outline" onClick={() => on.look(item)}>Preview</Button>}
            <DropdownMenu><DropdownMenuTrigger asChild><Button size="sm" variant="ghost">More</Button></DropdownMenuTrigger><DropdownMenuContent align="start"><MenuItems items={on.menu(item)} /></DropdownMenuContent></DropdownMenu>
          </div>
          <Facts facts={[['Kind', item.online ? `Online document in ${kindOf(connection).name}` : what(item)], ['Size', size(item.bytes)], ['Changed', when(item.modified)], ['Folder', parent(item.path) || 'All files'], ['Link', item.type === 'file' && connection.does.links && aboutLink(item.limit)]]} />
        </div>
      )}
    </aside>
  );
}
