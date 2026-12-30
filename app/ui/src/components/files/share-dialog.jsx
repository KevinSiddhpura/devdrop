// Several files or a folder behind one link, for somebody who doesn't have DevDrop.
import { useRef, useState } from 'react';
import { Copy, Dices } from 'lucide-react';
import { api, get, go, tell } from '@/lib/store';
import { touch } from '@/lib/files';
import { aboutLink, endOf, ENDS, makePassword } from '@/lib/links';
import { Field, Row, Segments } from '@/components/common/bits';
import { FormDialog } from '@/components/connections/dialogs';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';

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
        <Row className="justify-end">{get().route !== 'shared' && <Button variant="ghost" onClick={() => { onClose(); go('shared'); }}>See everything shared</Button>}<Button onClick={onClose}>Done</Button></Row>
      </DialogContent>
    </Dialog>
  );
}

/** Shares `items`, or changes a `share` that's there. */
export function ShareDialog({ id, items, share, onClose }) {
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
