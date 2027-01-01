import { useState } from 'react';
import { ArrowUpRight, Ellipsis, FolderOpen, FolderTree, Globe, Info, MonitorSmartphone, Pencil, RefreshCw, Trash2 } from 'lucide-react';
import { cn } from 'cn';
import { forget } from '@/lib/kept';
import { forgetPictures } from '@/lib/pictures';
import { forgetViews } from '@/lib/settings';
import { api, ask, at, check, loadSaved, showError, tell, visit } from '@/lib/store';
import { num, plural, size } from '@/lib/format';
import { isCloud, kindOf, webOf } from '@/lib/kinds';
import { Act, Note } from '@/components/common/bits';
import { copyItem, MenuItems, offer } from '@/components/common/right-click';
import { AddressDialog } from '@/components/files/address-dialog';
import { ComputersDialog } from '@/components/files/dialogs';
import { EditDialog, GroupDialog, SignInDialog } from '@/components/connections/dialogs';
import { NewGroupDialog, ToGroupDialog } from '@/components/connections/groups';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

const STATUS = { ok: ['Connected', 'text-good', 'border-good bg-good'], problem: ['Not connected', 'text-destructive', 'border-destructive'], locked: ['Needs its token', 'text-warn', 'border-warn'], unknown: ['Not checked yet', 'text-muted-foreground', 'border-input'] };
/** How a connection is, as a small square. The words are always next to it. */
const Mark = ({ c, className }) => <span aria-hidden="true" className={cn('size-2 shrink-0 border', STATUS[c.status][2], className)} />;
export const said = (c) => (c.status === 'locked' && isCloud(c) ? 'Needs a sign-in' : STATUS[c.status][0]);
const Status = ({ c, className }) => <span className={cn('text-sm', STATUS[c.status][1], className)}>{said(c)}</span>;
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
/** The button for a connection that doesn't work: what fixes it, or another try. */
export const Fix = ({ c, on }) => (c.status !== 'locked' ? <Act busy="Checking…" aria-label={`Check ${c.name}`} onError={showError} onAct={() => on.check(c)}>Try again</Act>
  : isCloud(c) ? <Button aria-label={`Sign in to ${c.name}`} onClick={() => on.signIn(c)}>Sign in</Button>
    : <Button aria-label={`Type the token of ${c.name}`} onClick={() => on.edit(c)}>Type token</Button>);

const Fact = ({ name, children }) => <div className="grid gap-x-6 border-b py-2.5 @md:grid-cols-[9rem_minmax(0,1fr)]"><dt className="text-muted-foreground">{name}</dt><dd className="wrap-anywhere">{children}</dd></div>;
/** Everything about one connection. */
function AboutDialog({ c, on, onClose }) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}><DialogContent>
      <DialogHeader><DialogTitle>{c.name}</DialogTitle><DialogDescription className="flex items-center gap-2"><Mark c={c} /><Status c={c} /></DialogDescription></DialogHeader>
      <DialogBody>{c.problem && <Note kind="warn" title={c.problem.title} detail={c.problem.detail} fix={c.problem.fix} />}
      <dl className="grid gap-x-8 border-t @2xl:grid-cols-2">
        <Fact name={isCloud(c) ? 'Account' : 'Address'}><span className="select-all">{isCloud(c) ? c.account : c.address}</span></Fact>
        {c.about && !isCloud(c) && <Fact name="Files">{num(c.about.files)}</Fact>}
        {c.about && <Fact name="Space used">{isCloud(c) ? held(c) : size(c.about.size)}</Fact>}
        {c.about?.largest && <Fact name="Largest upload">{size(c.about.largest)}</Fact>}
        <Fact name={isCloud(c) ? 'Sign-in' : 'Token'}>{c.status === 'locked' ? (isCloud(c) ? 'Has to be done again' : 'Has to be typed again') : 'Encrypted on this computer'}</Fact>
        {c.group && <Fact name="Group">{c.group}</Fact>}
        <Fact name="Last checked">{c.at ? new Date(c.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : 'Not yet'}</Fact>
      </dl></DialogBody>
      <DialogFooter>{isCloud(c) ? copyButton('Copy account', c.account, 'Account copied') : copyButton('Copy address', c.address, 'Address copied')}<Button variant="outline" onClick={() => on.edit(c)}>Edit</Button><Button onClick={onClose}>Done</Button></DialogFooter>
    </DialogContent></Dialog>
  );
}
const copyButton = (label, text, said) => <Button variant="ghost" onClick={() => copyItem('', text, said).run()}>{label}</Button>;

/** Everything that can be done with a connection or a group, and the dialogs that belong to it. */
export function useConnectionActions() {
  const [open, setOpen] = useState(null); // [dialog, what it's about]
  const show = (kind) => (what) => setOpen([kind, what]);
  const onClose = () => setOpen(null);
  const [kind, what] = open ?? [];
  const on = {
    check: (c) => check(c.id), edit: show('edit'), signIn: show('signIn'), about: show('about'), address: show('address'), computers: show('computers'), renameGroup: show('renameGroup'), toGroup: show('toGroup'), newGroup: show('newGroup'),
    remove: (c) => ask(`Remove ${c.name} from the list?`, isCloud(c) ? `Its sign-in is deleted from this computer. The files stay in ${kindOf(c).name}. ${c.kind === 'google' ? 'Google also ends the access of DevDrop on your other computers, so sign in there again if you use it there.' : 'To end the access at Microsoft too, remove DevDrop on the privacy page of your account.'}` : 'Its name, address and token are removed from this computer. The server and the files on it aren\'t touched.', 'Remove', async () => { await api('connections/remove', { id: c.id }); forgetViews(c.id); forget(c.id); forgetPictures(c.id); await loadSaved(); tell('Connection removed'); }, true),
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
