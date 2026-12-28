// Several files or a folder behind one link, for somebody who doesn't have DevDrop, and the list of everything that's shared.
import { useEffect, useRef, useState } from 'react';
import { Copy, Dices, Power, QrCode, SquarePen, Trash2 } from 'lucide-react';
import { api, ask, showError, tell } from '@/lib/store';
import { plural, when } from '@/lib/format';
import { base, touch } from '@/lib/files';
import { aboutLink, endOf, ENDS, makePassword } from '@/lib/links';
import { ErrorNote, Field, Row, Segments } from '@/components/common/bits';
import { copyItem, MenuItems } from '@/components/common/right-click';
import { Dots } from '@/components/common/pixels';
import { QrDialog } from '@/components/files/qr-dialog';
import { FormDialog } from '@/components/connections/dialogs';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';

const copy = (text, said) => navigator.clipboard.writeText(text).then(() => tell(said), () => tell('Select it to copy it'));

/** The link and the password, right after they were made. The password can't be shown again later. */
function Done({ share, password, onClose }) {
  const line = (label, value) => (
    <div className="grid gap-2"><p className="font-medium">{label}</p><div className="flex items-center gap-3"><code className="min-w-0 flex-1 border bg-raised p-3 text-sm select-all wrap-anywhere">{value}</code><Button type="button" variant="outline" aria-label={`Copy the ${label.toLowerCase()}`} onClick={() => copy(value, `${label} copied`)}><Copy aria-hidden="true" />Copy</Button></div></div>
  );
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle className="break-words">{share.name} is shared</DialogTitle><DialogDescription>{password ? 'Send the password in another message than the link. DevDrop can\'t show it again later.' : `${aboutLink(share)}.`}</DialogDescription></DialogHeader>
        {line('Link', share.url)}
        {password && line('Password', password)}
        <Row className="justify-end"><Button onClick={onClose}>Done</Button></Row>
      </DialogContent>
    </Dialog>
  );
}

/** Shares `items`, or changes a `share` that's there. */
export function ShareDialog({ id, items, share, onClose, onSaved }) {
  const [name, setName] = useState(share?.name ?? (items.length === 1 ? items[0].name : 'Files for you'));
  const [ends, setEnds] = useState(!share ? '7' : share.expires && !share.ended ? 'kept' : 'never');
  const [locked, setLocked] = useState(share ? (share.password ? 'kept' : 'no') : 'yes');
  const [password, setPassword] = useState(makePassword);
  const [made, setMade] = useState(null);
  const done = useRef(false);
  const secret = locked === 'yes' ? password : null;
  const save = async () => {
    const wish = { name, ...(ends !== 'kept' && { expires: endOf(ends) }), ...(locked !== 'kept' && { password: secret }) };
    const next = await (share ? api('shares/change', { id, share: share.id, wish }) : api('shares/add', { id, paths: items.map((i) => i.path), ...wish }));
    touch();
    onSaved?.();
    if (share && !secret) { tell('Saved'); return; }
    done.current = true; // The link and the password come next.
    setMade(next);
  };
  if (made) return <Done share={made} password={secret} onClose={onClose} />;
  const what = items?.length === 1 ? items[0].name : `${items?.length} things`;
  const folder = items?.some((i) => i.type === 'folder');
  return (
    <FormDialog title={share ? `Change ${share.name}` : `Share ${what}`} about={share ? 'The link stays the same.' : `One link to a page where everything can be downloaded, without DevDrop.${folder ? ' What you add to the folder later is shared too.' : ''}`} yes={share ? 'Save' : 'Share'} ready={Boolean(name.trim()) && !(locked === 'yes' && !password)} onSave={save} onClose={() => { if (!done.current) onClose(); }}>
      <Field label="Title of the page" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
      <div className="grid gap-2"><p className="font-medium">When does the link end?</p><Segments label="When does the link end?" value={ends} onChange={setEnds} options={[...(share?.expires && !share.ended ? [['kept', 'As now']] : []), ...ENDS]} /></div>
      <div className="grid gap-2"><p className="font-medium">Does it need a password?</p><Segments label="Does it need a password?" value={locked} onChange={setLocked} options={[...(share?.password ? [['kept', 'The same']] : []), ['yes', share?.password ? 'A new one' : 'Yes'], ['no', 'No']]} /></div>
      {locked === 'yes' && <div className="flex items-end gap-2"><Field label="Password" className="flex-1" maxLength={200} value={password} onChange={(e) => setPassword(e.target.value)} /><Button type="button" variant="outline" onClick={() => setPassword(makePassword())}><Dices aria-hidden="true" />Make one up</Button></div>}
      {!share && <p className="text-sm text-muted-foreground">Meanwhile, the usual links of these files don't work.</p>}
    </FormDialog>
  );
}

const contents = ({ items }) => (items.length === 0 ? 'Its files are gone' : items.length === 1 ? items[0] : `${base(items[0])} and ${items.length - 1} more`);
const visits = (s) => (s.opened ? `Opened ${s.opened === 1 ? 'once' : `${s.opened} times`}, last: ${when(s.lastOpened)}${s.downloads ? `. ${plural(s.downloads, 'download')}` : ''}` : 'Not opened yet');

/** Everything that's shared from a server: who can open it, how often that happened, and a way to stop it. */
export function SharesDialog({ id, name, onClose }) {
  const [list, setList] = useState(null);
  const [error, setError] = useState(null);
  const [editing, setEditing] = useState(null);
  const [coding, setCoding] = useState(null);
  const load = () => api('shares/list', { id }).then(setList, setError);
  useEffect(() => { load(); }, [id]);
  const turn = async (s, off) => { await api('shares/change', { id, share: s.id, wish: { off } }); tell(off ? 'Nobody can open it now' : 'It has a new link'); await load(); };
  const remove = (s) => ask(`Stop sharing ${s.name}?`, 'Its link stops working. The files stay where they are, and their usual links work again.', 'Stop sharing', async () => { await api('shares/remove', { id, share: s.id }); touch(); tell('It isn\'t shared any more'); await load(); }, true);
  const menu = (s) => [
    s.url && copyItem('Copy link', s.url, s.password ? 'Link copied. Send the password in another message' : 'Link copied'),
    s.url && { label: 'Show link as a QR code', Icon: QrCode, run: () => setCoding(s) },
    s.url && { label: 'Change…', Icon: SquarePen, run: () => setEditing(s) },
    s.off ? { label: 'Turn on with a new link', Icon: Power, run: () => turn(s, false) } : { label: 'Turn off', Icon: Power, run: () => turn(s, true) },
    null,
    { label: 'Stop sharing', Icon: Trash2, danger: true, run: () => remove(s) },
  ];
  return (
    <>
      <Dialog open onOpenChange={(o) => !o && onClose()}>
        <DialogContent>
          <DialogHeader><DialogTitle className="break-words">Shared from {name}</DialogTitle><DialogDescription>To share something, tick it and choose Share.</DialogDescription></DialogHeader>
          <ErrorNote error={error} />
          {!list && !error && <Dots />}
          {list && <ul className="max-h-[60vh] overflow-y-auto border">{list.map((s) => (
            <li key={s.id} className="flex items-center gap-3 border-t py-3 pr-2 pl-4 first:border-t-0"><div className="min-w-0 flex-1"><p className="font-medium break-words">{s.name}</p><p className="text-sm break-words text-muted-foreground">{contents(s)}</p><p className="text-sm text-muted-foreground"><span className={s.off || s.ended ? 'text-warn' : undefined}>{aboutLink(s)}</span>. {visits(s)}.</p></div>
              <DropdownMenu><DropdownMenuTrigger asChild><Button size="sm" variant="outline" aria-label={`What to do with ${s.name}`}>More</Button></DropdownMenuTrigger><DropdownMenuContent align="end"><MenuItems items={menu(s)} /></DropdownMenuContent></DropdownMenu>
            </li>))}{!list.length && <li className="px-4 py-3 text-muted-foreground">Nothing is shared yet.</li>}</ul>}
        </DialogContent>
      </Dialog>
      {editing && <ShareDialog id={id} share={editing} onSaved={() => load().catch(showError)} onClose={() => setEditing(null)} />}
      {coding && <QrDialog name={coding.name} url={coding.url} about={`${aboutLink(coding)}.`} onClose={() => setCoding(null)} />}
    </>
  );
}
