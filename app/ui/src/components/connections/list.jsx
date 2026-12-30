import { useState } from 'react';
import { ArrowUpRight, Ellipsis, FolderOpen, FolderPlus, FolderTree, Globe, Info, MonitorSmartphone, Pencil, RefreshCw, Trash2 } from 'lucide-react';
import { cn } from 'cn';
import { forget } from '@/lib/kept';
import { change, forgetViews, useSettings } from '@/lib/settings';
import { api, ask, at, check, loadSaved, showError, tell, useApp, visit } from '@/lib/store';
import { num, plural, size } from '@/lib/format';
import { iconOf, isCloud, kindOf, webOf } from '@/lib/kinds';
import { Act, Note, Row, ViewSwitch } from '@/components/common/bits';
import { Dots, Stream } from '@/components/common/pixels';
import { copyItem, MenuItems, offer } from '@/components/common/right-click';
import { AddressDialog } from '@/components/files/address-dialog';
import { ComputersDialog } from '@/components/files/dialogs';
import { EditDialog, GroupDialog, SignInDialog } from '@/components/connections/dialogs';
import { carry, Groups, NewGroupDialog, ToGroupDialog } from '@/components/connections/groups';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';

const STATUS = { ok: ['Connected', 'text-good', 'border-good bg-good'], problem: ['Not connected', 'text-destructive', 'border-destructive'], locked: ['Needs its token', 'text-warn', 'border-warn'], unknown: ['Not checked yet', 'text-muted-foreground', 'border-input'] };
/** How a connection is, as a small square. The words are always next to it. */
const Mark = ({ c, className }) => <span aria-hidden="true" className={cn('size-2 shrink-0 border', STATUS[c.status][2], className)} />;
const said = (c) => (c.status === 'locked' && isCloud(c) ? 'Needs a sign-in' : STATUS[c.status][0]);
const Status = ({ c, className }) => <span className={cn('text-sm', STATUS[c.status][1], className)}>{said(c)}</span>;
const short = (c) => (isCloud(c) ? `${kindOf(c).name}${c.account === c.name ? '' : `, ${c.account}`}` : c.address.replace(/^https?:\/\//, ''));
export const held = (c) => c.about && (isCloud(c) ? `${size(c.about.size)}${c.about.limit ? ` of ${size(c.about.limit)}` : ''}` : `${plural(c.about.files, 'file')}, ${size(c.about.size)}`);

/** What can be done with a connection. */
const itemsFor = (c, on) => [
  { label: 'Open its files', Icon: FolderOpen, run: () => visit(at('files', c.id)) },
  { label: 'Details', Icon: Info, run: () => on.about(c) },
  { label: 'Check again', Icon: RefreshCw, run: () => on.check(c) },
  { label: isCloud(c) ? `Open ${kindOf(c).name} in the browser` : 'Open its web page', Icon: ArrowUpRight, run: () => window.open(webOf(c)) },
  null,
  c.does.address && { label: 'Domain for links', Icon: Globe, run: () => on.address(c) },
  c.does.computers && { label: 'Connected computers', Icon: MonitorSmartphone, run: () => on.computers(c) },
  null,
  { label: 'Edit', Icon: Pencil, run: () => on.edit(c) },
  { label: 'Move to group…', Icon: FolderTree, run: () => on.toGroup(c) },
  { label: 'Remove', Icon: Trash2, danger: true, run: () => on.remove(c) },
].filter((x) => x !== false && x !== undefined);
export const rightClick = (c, on) => offer(() => itemsFor(c, on));
export const More = ({ c, on, className }) => (
  <DropdownMenu>
    <DropdownMenuTrigger asChild><Button size="icon" variant="ghost" className={className} aria-label={`More for ${c.name}`} title="More"><Ellipsis aria-hidden="true" /></Button></DropdownMenuTrigger>
    <DropdownMenuContent align="end"><MenuItems items={itemsFor(c, on)} /></DropdownMenuContent>
  </DropdownMenu>
);
/** Fixing a connection comes first when there's something to fix. */
const Main = ({ c, on, variant = 'outline' }) => (c.status === 'locked'
  ? isCloud(c) ? <Button size="sm" variant={variant} aria-label={`Sign in to ${c.name}`} onClick={() => on.signIn(c)}>Sign in</Button>
    : <Button size="sm" variant={variant} aria-label={`Type the token of ${c.name}`} onClick={() => on.edit(c)}>Type token</Button>
  : c.status === 'problem' ? <Act size="sm" variant={variant} busy="Checking…" aria-label={`Check ${c.name}`} onError={showError} onAct={() => on.check(c)}>Check</Act>
    : <Button asChild size="sm" variant={variant}><a href={at('files', c.id)} aria-label={`Files of ${c.name}`}>Files</a></Button>);

function Rows({ list, on }) {
  return (
    <ul className="rows border">{list.map((c) => (
      <li key={c.id} {...carry(c)} onContextMenu={rightClick(c, on)} className="@container relative border-t bg-background first:border-t-0 hover:bg-raised">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5 pr-2 pl-4">
          <Mark c={c} />
          <div className="grid min-w-0 flex-1 basis-40 items-center gap-x-6 @3xl:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_minmax(0,1fr)]">
            <p className="font-semibold break-words">{c.name}</p><p className="text-sm wrap-anywhere text-muted-foreground">{short(c)}</p><p className="text-sm text-muted-foreground tabular-nums">{held(c)}</p>
          </div>
          <Status c={c} className="@3xl:w-32" />
          <div className="flex items-center gap-1"><Main c={c} on={on} /><More c={c} on={on} /></div>
        </div>
        {c.problem && <p className="px-4 pb-3 pl-10 text-sm"><strong>{c.problem.title}.</strong> <span className="text-muted-foreground">{c.problem.detail} {c.problem.fix}</span></p>}
        {c.busy && <Stream />}
      </li>))}</ul>
  );
}

function Tiles({ list, on }) {
  return (
    <ul className="rows cells" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 17rem), 1fr))' }}>{list.map((c) => {
      const Kind = iconOf(c);
      return (
        <li key={c.id} {...carry(c)} onContextMenu={rightClick(c, on)} className="relative grid grid-rows-[auto_1fr_auto] gap-5 bg-background p-4 hover:bg-raised" style={c.status === 'ok' ? { '--mark': 'inset 0 2px 0 var(--good)' } : undefined}>
          <div className="flex items-start justify-between"><Kind className="mt-1 size-5 text-muted-foreground" aria-hidden="true" /><More c={c} on={on} className="-mt-2 -mr-2" /></div>
          <div><h3 className="text-lg font-semibold break-words">{c.name}</h3><p className="text-sm wrap-anywhere text-muted-foreground">{short(c)}</p>{c.problem && <p className="mt-2 text-sm">{c.problem.title}</p>}</div>
          <div className="flex min-h-6 items-center justify-between gap-3">{c.busy ? <span className="flex items-center gap-2 text-sm"><Dots />Checking…</span> : <Status c={c} />}<span className="text-sm text-muted-foreground tabular-nums">{held(c)}</span></div>
          {c.busy && <Stream />}
        </li>);
    })}</ul>
  );
}

const Fact = ({ name, children }) => <div className="grid gap-x-6 border-t py-2.5 first:border-t-0 @md:grid-cols-[9rem_minmax(0,1fr)]"><dt className="text-muted-foreground">{name}</dt><dd className="wrap-anywhere">{children}</dd></div>;
/** Everything about one connection. */
function AboutDialog({ c, on, onClose }) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}><DialogContent>
      <DialogHeader><DialogTitle className="break-words">{c.name}</DialogTitle><DialogDescription className="flex items-center gap-2"><Mark c={c} /><Status c={c} /></DialogDescription></DialogHeader>
      {c.problem && <Note kind="warn" title={c.problem.title} detail={c.problem.detail} fix={c.problem.fix} />}
      <dl className="@container border-y">
        <Fact name={isCloud(c) ? 'Account' : 'Address'}><span className="select-all">{isCloud(c) ? c.account : c.address}</span></Fact>
        {c.about && !isCloud(c) && <Fact name="Files">{num(c.about.files)}</Fact>}
        {c.about && <Fact name="Space used">{isCloud(c) ? held(c) : size(c.about.size)}</Fact>}
        {c.about?.largest && <Fact name="Largest upload">{size(c.about.largest)}</Fact>}
        <Fact name={isCloud(c) ? 'Sign-in' : 'Token'}>{c.status === 'locked' ? (isCloud(c) ? 'Has to be done again' : 'Has to be typed again') : 'Encrypted on this computer'}</Fact>
        {c.group && <Fact name="Group">{c.group}</Fact>}
        <Fact name="Last checked">{c.at ? new Date(c.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : 'Not yet'}</Fact>
      </dl>
      <Row className="justify-end">{isCloud(c) ? copyButton('Copy account', c.account, 'Account copied') : copyButton('Copy address', c.address, 'Address copied')}<Button variant="outline" onClick={() => on.edit(c)}>Edit</Button><Button onClick={onClose}>Done</Button></Row>
    </DialogContent></Dialog>
  );
}
const copyButton = (label, text, said) => <Button variant="ghost" onClick={() => copyItem('', text, said).run()}>{label}</Button>;

/** Which of the two ways the page shows its connections. */
export const LayoutSwitch = () => <ViewSwitch value={layoutOf(useSettings())} onChange={(connections) => change({ connections })} />;
const layoutOf = ({ connections }) => (['grid', 'tiles'].includes(connections) ? 'grid' : 'list'); // An older DevDrop called it tiles.
export function NewGroupButton() {
  const [open, setOpen] = useState(false);
  return <><Button size="sm" variant="outline" onClick={() => setOpen(true)}><FolderPlus aria-hidden="true" />New group</Button>{open && <NewGroupDialog onClose={() => setOpen(false)} />}</>;
}

/** Everything that can be done with a connection or a group, and the dialogs that belong to it. */
export function useConnectionActions() {
  const [open, setOpen] = useState(null); // [dialog, what it's about]
  const show = (kind) => (what) => setOpen([kind, what]);
  const onClose = () => setOpen(null);
  const [kind, what] = open ?? [];
  const on = {
    check: (c) => check(c.id), edit: show('edit'), signIn: show('signIn'), about: show('about'), address: show('address'), computers: show('computers'), renameGroup: show('renameGroup'), toGroup: show('toGroup'), newGroup: show('newGroup'),
    remove: (c) => ask(`Remove ${c.name} from the list?`, isCloud(c) ? `Its sign-in is deleted from this computer. The files stay in ${kindOf(c).name}. ${c.kind === 'google' ? 'Google also ends the access of DevDrop on your other computers, so sign in there again if you use it there.' : 'To end the access at Microsoft too, remove DevDrop on the privacy page of your account.'}` : 'Its name, address and token are removed from this computer. The server and the files on it aren\'t touched.', 'Remove', async () => { await api('connections/remove', { id: c.id }); forgetViews(c.id); forget(c.id); await loadSaved(); tell('Connection removed'); }, true),
  };
  const dialogs = (
    <>
      {kind === 'about' && <AboutDialog c={what} on={on} onClose={onClose} />}
      {kind === 'address' && <AddressDialog id={what.id} name={what.name} onClose={onClose} />}
      {kind === 'computers' && <ComputersDialog id={what.id} name={what.name} onClose={onClose} />}
      {kind === 'edit' && <EditDialog entry={what} onClose={onClose} />}
      {kind === 'signIn' && <SignInDialog entry={what} onClose={onClose} />}
      {kind === 'renameGroup' && <GroupDialog group={what} onClose={onClose} />}
      {kind === 'toGroup' && <ToGroupDialog entry={what} onClose={onClose} />}
      {kind === 'newGroup' && <NewGroupDialog first={what} onClose={onClose} />}
    </>
  );
  return { on, dialogs };
}

export function ConnectionList() {
  const { saved } = useApp();
  const { on, dialogs } = useConnectionActions();
  const Layout = layoutOf(useSettings()) === 'grid' ? Tiles : Rows;
  return (
    <>
      <Groups items={saved} on={on}>{(some) => <Layout list={some} on={on} />}</Groups>
      {dialogs}
    </>
  );
}
