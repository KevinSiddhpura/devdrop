// Everything that others can open with a link, from every server of your own, and what can be done with it.
import { useEffect, useState } from 'react';
import { ArrowUpRight, Copy, Ellipsis, File, Files, FolderOpen, Globe, Lock, Power, QrCode, Share2, SquarePen, Trash2, X } from 'lucide-react';
import { cn } from 'cn';
import { api, ask, at, go, tell, useApp, visit } from '@/lib/store';
import { base, parent, touch } from '@/lib/files';
import { num, plural, when } from '@/lib/format';
import { aboutLink, changeLink, saidOfCopy } from '@/lib/links';
import { endsSoon, stateOf, useShares } from '@/lib/shares';
import { ErrorNote, Intro, Screen, Segments, useWide } from '@/components/common/bits';
import { Dots } from '@/components/common/pixels';
import { copyItem, MenuItems, offer } from '@/components/common/right-click';
import { AddButton } from '@/components/connections/dialogs';
import { AddressDialog } from '@/components/files/address-dialog';
import { LinkDialog } from '@/components/files/link-dialog';
import { QrDialog } from '@/components/files/qr-dialog';
import { ShareDialog } from '@/components/files/share-dialog';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';

const SHOWN = 200; // How many are drawn at first.
const SHOWS = { all: () => true, open: (s) => stateOf(s) === 'open', soon: endsSoon, closed: (s) => stateOf(s) === 'closed' };
const contents = ({ kind, paths }) => (!paths.length ? 'Its files are gone' : kind === 'file' ? (parent(paths[0]) ? `File in ${parent(paths[0])}` : 'File') : paths.length === 1 ? paths[0] : `${base(paths[0])} and ${paths.length - 1} more`);
const access = (s) => (stateOf(s) === 'closed' ? (s.off ? 'Turned off' : 'Has ended') : s.expires ? aboutLink({ expires: s.expires }) : 'Doesn\'t end');

export function SharedPage() {
  const { saved, place } = useApp();
  const servers = saved.filter((c) => c.does.shares);
  const { list, failed } = useShares(servers);
  const wide = useWide(64);
  const [text, setText] = useState('');
  const [show, setShow] = useState('all');
  const [picked, setPicked] = useState(new Set());
  const [shown, setShown] = useState(SHOWN);
  const [open, setOpen] = useState(null); // [dialog, what it's about]
  const only = servers.find((c) => c.id === place.id);
  useEffect(() => { setPicked(new Set()); setShown(SHOWN); }, [text, show, place.id]);

  const wanted = text.trim().toLowerCase();
  const here = (list ?? []).filter((s) => !only || s.from === only.id);
  const fitting = here.filter((s) => !wanted || [s.name, ...s.paths].some((t) => t.toLowerCase().includes(wanted)));
  const rows = fitting.filter(SHOWS[show]);
  const chosen = rows.filter((s) => picked.has(s.key));
  const count = (what) => num(fitting.filter(SHOWS[what]).length);
  const tick = (s) => { const next = new Set(picked); if (!next.delete(s.key)) next.add(s.key); setPicked(next); };

  const turn = async (s, off) => { await api('shares/change', { id: s.from, share: s.id, wish: { off } }); touch(); tell(off ? 'Nobody can open it now' : 'It has a new link'); };
  const end = (s) => (s.kind === 'page' ? api('shares/remove', { id: s.from, share: s.id }) : api('files/link', { id: s.from, path: s.paths[0], wish: { off: true } }));
  const stop = (some) => ask(some.length === 1 ? `Stop sharing ${some[0].name}?` : `Stop sharing ${num(some.length)} things?`, `${some.length === 1 ? 'Its link stops' : 'Their links stop'} working. The files stay where they are.`, 'Stop sharing', async () => {
    try { for (const s of some) await end(s); tell(some.length === 1 ? 'It isn\'t shared any more' : `${num(some.length)} things aren't shared any more`); } finally { setPicked(new Set()); touch(); }
  }, true);
  const menu = (s) => [
    s.url && copyItem('Copy link', s.url, saidOfCopy(s)),
    s.url && { label: 'Show as a QR code', Icon: QrCode, run: () => setOpen(['code', s]) },
    s.url && { label: 'Open link in browser', Icon: ArrowUpRight, run: () => window.open(s.url) },
    null,
    s.url && { label: 'Change…', Icon: SquarePen, run: () => setOpen([s.kind, s]) },
    s.paths.length > 0 && { label: 'Show in Files', Icon: FolderOpen, run: () => visit(at('files', s.from, parent(s.paths[0]))) },
    s.kind === 'file' ? { label: 'Take the limits away', Icon: Globe, run: () => changeLink(s.from, s.paths[0], null) } : s.off ? { label: 'Turn on with a new link', Icon: Power, run: () => turn(s, false) } : { label: 'Turn off', Icon: Power, run: () => turn(s, true) },
    null,
    { label: 'Stop sharing', Icon: Trash2, danger: true, run: () => stop([s]) },
  ];

  const [kind, about] = open ?? [];
  const close = () => setOpen(null);
  const cols = wide ? 'grid-cols-[2.75rem_minmax(0,1fr)_12rem_13rem_11rem]' : 'grid-cols-[2.75rem_minmax(0,1fr)_auto]';
  return (
    <Screen>
      <Intro title={<>Shared <span className="text-to">with a link</span></>} action={servers.length > 0 && <Button size="sm" variant="outline" onClick={() => setOpen(['address', only ?? servers[0]])}><Globe aria-hidden="true" />Domain for links</Button>}>What others can open, how often they did, and a way to stop it.</Intro>
      {!servers.length ? <Empty Icon={Share2} title="Sharing needs a server of your own" text="Files on it can be sent with a link, with a password and an end date."><AddButton>Connect a server</AddButton></Empty> : (
        <section aria-label="Shared" className="flex min-h-0 flex-1 flex-col">
          <div className="flex flex-wrap items-center gap-3 border-b px-6 py-3">
            <Segments label="Show" value={show} onChange={setShow} options={[['all', `All ${count('all')}`], ['open', `Open ${count('open')}`], ['soon', `Ends soon ${count('soon')}`], ['closed', `Closed ${count('closed')}`]]} />
            {servers.length > 1 && <DropdownMenu><DropdownMenuTrigger asChild><Button size="sm" variant="outline">{only?.name ?? 'Every server'}</Button></DropdownMenuTrigger><DropdownMenuContent><MenuItems items={[{ label: 'Every server', run: () => visit('#/shared') }, null, ...servers.map((c) => ({ label: c.name, run: () => visit(at('shared', c.id)) }))]} /></DropdownMenuContent></DropdownMenu>}
            <Input type="search" aria-label="Search what's shared" placeholder="Search what's shared" className="ml-auto h-9 w-full max-w-60" value={text} onChange={(e) => setText(e.target.value)} />
          </div>
          {failed.filter((f) => !only || f.connection.id === only.id).map(({ connection, error }) => <div key={connection.id} className="border-b p-6"><ErrorNote error={{ ...error, title: `${connection.name}: ${error.title}` }} /></div>)}
          <div className="min-h-0 flex-1 overflow-y-auto">
            {!list ? <p className="flex items-center gap-3 p-6"><Dots />Opening…</p> : !here.length ? (!failed.length && <Empty Icon={Share2} title="Nothing is shared yet" text="In Files, tick something and choose Share."><Button onClick={() => go('files')}>Go to Files</Button></Empty>) : !rows.length ? (
              <Empty Icon={Share2} title="Nothing here fits"><Button variant="outline" onClick={() => { setText(''); setShow('all'); }}>Show everything</Button></Empty>
            ) : <>
              <div className={cn('sticky top-0 z-10 grid min-h-11 items-center gap-x-4 border-b bg-background pr-3 pl-3', cols)}>
                <label className="grid size-11 place-items-center"><input type="checkbox" className="size-4 accent-(--to)" aria-label="Choose everything" checked={chosen.length === rows.length} ref={(el) => { if (el) el.indeterminate = chosen.length > 0 && chosen.length < rows.length; }} onChange={(e) => setPicked(new Set(e.target.checked ? rows.map((s) => s.key) : []))} /></label>
                {chosen.length > 0 ? <div className="col-span-full col-start-2 flex items-center gap-3"><span className="text-sm">{num(chosen.length)} chosen</span><Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => stop(chosen)}><Trash2 aria-hidden="true" />Stop sharing</Button><Button size="icon" variant="ghost" className="size-9" aria-label="Choose nothing" title="Choose nothing" onClick={() => setPicked(new Set())}><X aria-hidden="true" /></Button></div>
                  : <><span className="label text-muted-foreground">Name</span>{wide && <><span className="label text-muted-foreground">Link</span><span className="label text-muted-foreground">Opened</span></>}</>}
              </div>
              <ul>{rows.slice(0, shown).map((s) => {
                const Kind = s.kind === 'page' ? Files : File;
                const closed = stateOf(s) === 'closed';
                const link = <span className={cn('flex items-center gap-1.5', closed ? 'text-warn' : endsSoon(s) && 'text-foreground')}>{s.password && <Lock className="size-3.5 shrink-0" role="img" aria-label="Needs a password" />}{access(s)}</span>;
                const seen = s.kind === 'page' && (s.opened ? `${plural(s.opened, 'time')}${s.downloads ? `, ${plural(s.downloads, 'download')}` : ''}` : 'Not yet');
                return (
                  <li key={s.key} aria-label={s.name} onContextMenu={offer(() => menu(s))} className={cn('grid min-h-16 items-center gap-x-4 border-b py-2 pr-3 pl-3', cols, picked.has(s.key) ? 'bg-accent' : 'hover:bg-raised')}>
                    <label className="grid size-11 place-items-center"><input type="checkbox" className="size-4 accent-(--to)" aria-label={`Choose ${s.name}`} checked={picked.has(s.key)} onChange={() => tick(s)} /></label>
                    <div className="flex min-w-0 items-center gap-3"><Kind className={cn('size-5 shrink-0', closed ? 'text-muted-foreground' : 'text-to')} aria-hidden="true" /><div className="min-w-0"><p className="truncate font-medium" title={s.name}>{s.name}</p><p className="truncate text-sm text-muted-foreground" title={s.paths.join('\n')}>{contents(s)}{servers.length > 1 && !only && `, on ${s.server}`}</p>{!wide && <div className="flex flex-wrap gap-x-4 text-sm text-muted-foreground">{link}{seen && <span>Opened: {seen}</span>}</div>}</div></div>
                    {wide && <div className="text-sm text-muted-foreground">{link}</div>}
                    {wide && <div className="text-sm text-muted-foreground tabular-nums">{seen}{s.lastOpened && <span className="block">Last: {when(s.lastOpened)}</span>}</div>}
                    <div className="flex items-center justify-end gap-1">{wide && <Button size="sm" variant="outline" disabled={!s.url} aria-label={`Copy link of ${s.name}`} onClick={() => copyItem('', s.url, saidOfCopy(s)).run()}><Copy aria-hidden="true" />Copy link</Button>}<DropdownMenu><DropdownMenuTrigger asChild><Button size="icon" variant="ghost" className="size-10" aria-label={`More for ${s.name}`} title="More"><Ellipsis aria-hidden="true" /></Button></DropdownMenuTrigger><DropdownMenuContent align="end"><MenuItems items={menu(s)} /></DropdownMenuContent></DropdownMenu></div>
                  </li>);
              })}</ul>
              {rows.length > shown && <div className="p-6"><Button variant="outline" onClick={() => setShown(shown + 500)}>Show more, {num(rows.length - shown)} left</Button></div>}
            </>}
          </div>
        </section>
      )}
      {kind === 'page' && <ShareDialog id={about.from} share={about} onClose={close} />}
      {kind === 'file' && <LinkDialog id={about.from} item={{ name: about.name, path: about.paths[0], limit: { off: about.off, expires: about.expires, ended: about.ended, password: about.password } }} onClose={close} />}
      {kind === 'code' && <QrDialog name={about.name} url={about.url} about={`${aboutLink(about)}.`} onClose={close} />}
      {kind === 'address' && <AddressDialog id={about.id} name={about.name} onClose={close} />}
    </Screen>
  );
}
const Empty = ({ Icon, title, text, children }) => <div className="grid min-h-72 place-content-center justify-items-center gap-3 p-6 text-center"><Icon className="size-8 text-muted-foreground" aria-hidden="true" /><p className="text-lg">{title}</p>{text && <p className="text-muted-foreground">{text}</p>}{children}</div>;
