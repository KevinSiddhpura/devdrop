// Everything that others can open with a link, from every server of your own, and what can be done with it.
import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Copy, Ellipsis, File, Files, FolderOpen, Globe, Inbox, KeyRound, Lock, Power, QrCode, SquarePen, Trash2, X } from 'lucide-react';
import { cn } from 'cn';
import { api, at, go, showError, tell, useApp, visit } from '@/lib/store';
import { base, parent, touch } from '@/lib/files';
import { num, plural, when } from '@/lib/format';
import { aboutLink, changeLink, copyPassword, saidOfCopy } from '@/lib/links';
import { endsSoon, stateOf, stopSharing, usedOf, useShares } from '@/lib/shares';
import { useTicks } from '@/lib/ticks';
import { findKeys } from '@/lib/page-keys';
import { ErrorNote, Intro, Screen, Segments, useWide } from '@/components/common/bits';
import { Empty, Lines } from '@/components/common/pixels';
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
const SHOWS = { all: () => true, open: (s) => stateOf(s) === 'open', soon: endsSoon, closed: (s) => stateOf(s) === 'closed', asked: (s) => s.kind === 'request' };
const KIND = { page: Files, file: File, request: Inbox };
/** The folders that a link asks for, with how many files each one got. */
const places = (s) => (s.folders ?? []).filter((one) => one.path !== null).map((one) => `${base(one.path)}: ${one.received ? plural(one.received, 'file') : one.needed ? 'nothing yet, needed' : 'nothing yet'}`);
const contents = ({ kind, paths, folder, folders = [] }) => (kind === 'request' ? (folder === null ? 'Its folder is gone' : `Files go to ${folders.length ? `${plural(folders.length, 'folder')} in ` : ''}${folder || 'the top folder'}`) : !paths.length ? 'Its files are gone' : kind === 'file' ? (parent(paths[0]) ? `File in ${parent(paths[0])}` : 'File') : paths.length === 1 ? paths[0] : `${base(paths[0])} and ${paths.length - 1} more`);
const access = (s) => (stateOf(s) === 'closed' ? (s.off ? 'Turned off' : 'Has ended') : s.expires ? aboutLink({ expires: s.expires }) : 'Doesn\'t end');

export function SharedPage() {
  const { saved, place } = useApp();
  const servers = saved.filter((c) => c.does.shares);
  const { list, failed } = useShares(servers);
  const wide = useWide(64);
  const [text, setText] = useState('');
  const [show, setShow] = useState('all');
  const [shown, setShown] = useState(SHOWN);
  const [open, setOpen] = useState(null); // [dialog, what it's about]
  const only = servers.find((c) => c.id === place.id);

  const wanted = text.trim().toLowerCase();
  const here = (list ?? []).filter((s) => !only || s.from === only.id);
  const fitting = here.filter((s) => !wanted || [s.name, s.folder ?? '', ...(s.folders ?? []).map((one) => one.path ?? ''), ...s.paths].some((t) => t.toLowerCase().includes(wanted)));
  const rows = fitting.filter(SHOWS[show]);
  const count = (what) => num(fitting.filter(SHOWS[what]).length);

  const turn = async (s, off) => { await api('shares/change', { id: s.from, share: s.id, wish: { off } }); touch(); tell(off ? 'Nobody can open it now' : 'It has a new link'); };
  const stop = (some) => stopSharing(some, () => clear());
  const copy = (s) => s.url && copyItem('', s.url, saidOfCopy(s)).run();
  const box = useRef(null);
  const { picked, chosen, clear, onRow, box: tickbox, head } = useTicks(box, rows, { remove: stop, copy });
  useEffect(() => { clear(); setShown(SHOWN); }, [text, show, place.id]);
  const menu = (s) => [
    s.url && { ...copyItem('Copy link', s.url, saidOfCopy(s)), keys: 'Ctrl+C' },
    s.url && s.password && { label: 'Copy password', Icon: KeyRound, run: () => copyPassword(s.from, s) },
    s.url && { label: 'Show as a QR code', Icon: QrCode, run: () => setOpen(['code', s]) },
    s.url && { label: 'Open link in browser', Icon: ArrowUpRight, run: () => window.open(s.url) },
    null,
    s.url && { label: 'Change…', Icon: SquarePen, run: () => setOpen([s.kind, s]) },
    s.kind === 'request' ? s.folder !== null && { label: 'Show the folder', Icon: FolderOpen, run: () => visit(at('files', s.from, s.folder)) } : s.paths.length > 0 && { label: 'Show in Files', Icon: FolderOpen, run: () => visit(at('files', s.from, parent(s.paths[0]))) },
    s.kind === 'file' ? !s.hidden && { label: 'Take the limits away', Icon: Globe, run: () => changeLink(s.from, s.paths[0], null) } : s.off ? { label: 'Turn on with a new link', Icon: Power, run: () => turn(s, false) } : { label: 'Turn off', Icon: Power, run: () => turn(s, true) },
    null,
    { label: 'Stop sharing', keys: 'Del', Icon: Trash2, danger: true, run: () => stop([s]) },
  ];

  const [kind, about] = open ?? [];
  const close = () => setOpen(null);
  const cols = wide ? 'grid-cols-[2.75rem_minmax(0,1fr)_12rem_13rem_13.5rem]' : 'grid-cols-[2.75rem_minmax(0,1fr)_auto]';
  return (
    <Screen>
      <Intro title={<>Shared <span className="text-to">with a link</span></>} art="share" action={servers.length > 0 && <Button size="sm" variant="outline" onClick={() => setOpen(['address', only ?? servers[0]])}><Globe aria-hidden="true" />Domain for links</Button>}>What others can open, how often they did, and a way to stop it.</Intro>
      {!servers.length ? <Empty title="Sharing needs a server of your own" text="Files on it can be sent with a link, with a password and an end date."><AddButton>Connect a server</AddButton></Empty> : (
        <section aria-label="Shared" className="flex min-h-0 flex-1 flex-col">
          <div className="flex flex-wrap items-center gap-3 border-b px-6 py-3">
            <Segments label="Show" value={show} onChange={setShow} options={[['all', `All ${count('all')}`], ['open', `Open ${count('open')}`], ['soon', `Ends soon ${count('soon')}`], ['closed', `Closed ${count('closed')}`], ...(here.some(SHOWS.asked) ? [['asked', `Asked for ${count('asked')}`]] : [])]} />
            {servers.length > 1 && <DropdownMenu><DropdownMenuTrigger asChild><Button size="sm" variant="outline">{only?.name ?? 'Every server'}</Button></DropdownMenuTrigger><DropdownMenuContent><MenuItems items={[{ label: 'Every server', run: () => visit('#/shared') }, null, ...servers.map((c) => ({ label: c.name, run: () => visit(at('shared', c.id)) }))]} /></DropdownMenuContent></DropdownMenu>}
            <Input type="search" aria-label="Search what's shared" placeholder="Search what's shared" className="ml-auto h-9 w-full max-w-60" title="Search what's shared (Ctrl+F)" {...findKeys(() => box.current.querySelector('[data-row]'), () => setText(''))} value={text} onChange={(e) => setText(e.target.value)} />
          </div>
          {failed.filter((f) => !only || f.connection.id === only.id).map(({ connection, error }) => <div key={connection.id} className="border-b p-6"><ErrorNote error={{ ...error, title: `${connection.name}: ${error.title}` }} /></div>)}
          <div ref={box} className="min-h-0 flex-1 overflow-y-auto">
            {!list ? <Lines /> : !here.length ? (!failed.length && <Empty title="Nothing is shared yet" text="In Files, right-click something and choose Share. With Ask for files, others can send you theirs."><Button onClick={() => go('files')}>Go to Files</Button></Empty>) : !rows.length ? (
              <Empty title="Nothing here fits"><Button variant="outline" onClick={() => { setText(''); setShow('all'); }}>Show everything</Button></Empty>
            ) : <>
              <div className={cn('sticky top-0 z-10 grid min-h-11 items-center gap-x-4 border-b bg-background pr-3 pl-3', cols)}>
                <label className="grid size-11 place-items-center"><input {...head} /></label>
                {chosen.length > 0 ? <div className="col-span-full col-start-2 flex items-center gap-3"><span className="text-sm">{num(chosen.length)} chosen</span><Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => stop(chosen)}><Trash2 aria-hidden="true" />Stop sharing</Button><Button size="icon" variant="ghost" className="size-9" aria-label="Choose nothing" title="Choose nothing" onClick={clear}><X aria-hidden="true" /></Button></div>
                  : <><span className="label text-muted-foreground">Name</span>{wide && <><span className="label text-muted-foreground">Link</span><span className="label text-muted-foreground">Used</span></>}</>}
              </div>
              <ul className="rows">{rows.slice(0, shown).map((s) => {
                const Kind = KIND[s.kind];
                const closed = stateOf(s) === 'closed';
                const link = <span className={cn('flex items-center gap-1.5', closed ? 'text-warn' : endsSoon(s) && 'text-foreground')}>{s.password && <Lock className="size-3.5 shrink-0" role="img" aria-label="Needs a password" />}{access(s)}</span>;
                const seen = usedOf(s), last = s.lastReceived ?? s.lastOpened;
                return (
                  <li key={s.key} aria-label={s.name} onClick={onRow(s)} onContextMenu={offer(() => menu(s))} className={cn('grid min-h-16 items-center gap-x-4 border-b select-none py-2 pr-3 pl-3', cols, picked.has(s.key) ? 'bg-accent' : 'hover:bg-raised')}>
                    <label className="grid size-11 place-items-center"><input {...tickbox(s)} /></label>
                    <div className="flex min-w-0 items-center gap-3"><Kind className={cn('size-5 shrink-0', closed ? 'text-muted-foreground' : 'text-to')} aria-hidden="true" /><div className="min-w-0"><p className="truncate font-medium" title={s.name}>{s.name}</p><p className="truncate text-sm text-muted-foreground" title={[...s.paths, ...places(s)].join('\n')}>{contents(s)}{servers.length > 1 && !only && `, on ${s.server}`}</p>{!wide && <div className="flex flex-wrap gap-x-4 text-sm text-muted-foreground">{link}{seen && <span>{seen}</span>}</div>}</div></div>
                    {wide && <div className="text-sm text-muted-foreground">{link}</div>}
                    {wide && <div className="text-sm text-muted-foreground tabular-nums">{seen}{last && <span className="block">Last: {when(last)}</span>}</div>}
                    <div className="flex items-center justify-end gap-1">{s.url && s.password && <Button size="icon" variant="ghost" className="size-10" aria-label={`Copy password of ${s.name}`} title="Copy password" onClick={() => copyPassword(s.from, s).catch(showError)}><KeyRound aria-hidden="true" /></Button>}{wide && <Button size="sm" variant="outline" disabled={!s.url} aria-label={`Copy link of ${s.name}`} onClick={() => copy(s)}><Copy aria-hidden="true" />Copy link</Button>}<DropdownMenu><DropdownMenuTrigger asChild><Button size="icon" variant="ghost" className="size-10" aria-label={`More for ${s.name}`} title="More"><Ellipsis aria-hidden="true" /></Button></DropdownMenuTrigger><DropdownMenuContent align="end"><MenuItems items={menu(s)} /></DropdownMenuContent></DropdownMenu></div>
                  </li>);
              })}</ul>
              {rows.length > shown && <div className="p-6"><Button variant="outline" onClick={() => setShown(shown + 500)}>Show more, {num(rows.length - shown)} left</Button></div>}
            </>}
          </div>
        </section>
      )}
      {['page', 'request'].includes(kind) && <ShareDialog id={about.from} share={about} onClose={close} />}
      {kind === 'file' && <LinkDialog id={about.from} item={{ name: about.name, path: about.paths[0], url: about.url, limit: { off: about.off, expires: about.expires, ended: about.ended, password: about.password, passwordMark: about.passwordMark, hidden: about.hidden } }} onClose={close} />}
      {kind === 'code' && <QrDialog name={about.name} url={about.url} about={`${aboutLink(about)}.`} onClose={close} />}
      {kind === 'address' && <AddressDialog id={about.id} name={about.name} onClose={close} />}
    </Screen>
  );
}
