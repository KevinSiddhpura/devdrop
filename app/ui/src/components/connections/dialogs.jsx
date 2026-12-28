import { useId, useState } from 'react';
import { Cloud, Plus, Server } from 'lucide-react';
import { api, loadSaved, set, tell, useApp } from '@/lib/store';
import { change, current } from '@/lib/settings';
import { byGroup } from '@/components/connections/list';
import { ErrorNote, Field, Row } from '@/components/common/bits';
import { Dots } from '@/components/common/pixels';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';

function GroupField({ value, onChange }) {
  const { saved } = useApp();
  const id = useId();
  return <><Field label="Group (optional)" hint="Such as Work. The same group is listed together." maxLength={40} list={id} value={value} onChange={onChange} />
    <datalist id={id}>{byGroup(saved).filter(([g]) => g).map(([g]) => <option key={g} value={g} />)}</datalist></>;
}
/** The group something goes to is unfolded, or it would seem to be gone. */
const unfold = (group) => change({ closed: current().closed.filter((n) => n.toLowerCase() !== group.trim().toLowerCase()) });

/** A form in a window that stays open, with what went wrong, until it worked. */
export function FormDialog({ title, about, yes, busyText = 'One moment…', ready = true, onSave, onClose, children }) {
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const save = async () => { setBusy(true); setError(null); try { await onSave(); onClose(); } catch (e) { setError(e); setBusy(false); } };
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle className="break-words">{title}</DialogTitle><DialogDescription>{about}</DialogDescription></DialogHeader>
        <form className="grid gap-5" onSubmit={(e) => { e.preventDefault(); if (!busy && ready) save(); }}>
          {children}
          <ErrorNote error={error} />
          <Row className="justify-end"><Button type="button" variant="outline" disabled={busy} onClick={onClose}>Go back</Button><Button type="submit" disabled={!ready} aria-disabled={busy || undefined} aria-busy={busy}>{busy ? <><Dots />{busyText}</> : yes}</Button></Row>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const KINDS = [[Cloud, 'Google Drive'], [Cloud, 'OneDrive'], [Server, 'Your own server']];
const useForm = (start) => { const [form, setForm] = useState(start); return [form, (name) => (e) => setForm((f) => ({ ...f, [name]: e.target.value }))]; };
const Token = (props) => <Field label="Token" type="password" hint="It's AUTH_TOKEN in the .env file on your server. It's encrypted here, and only your own Windows account can open it." {...props} />;

export function AddDialog() {
  const { adding } = useApp();
  return adding && <Add />;
}
function Add() {
  const [form, type] = useForm({ address: '', secret: '', name: '', group: '' });
  return (
    <FormDialog title="New connection" about="Where are the files you want to manage?" yes="Connect" busyText="Connecting…" ready={Boolean(form.address.trim() && form.secret.trim())} onClose={() => set({ adding: false })}
      onSave={async () => { await api('connections/add', { kind: 'server', ...form }); unfold(form.group); await loadSaved(); tell('Connected'); }}>
      <ul className="cells border" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 9rem), 1fr))' }}>{KINDS.map(([Icon, name], i) => {
        const here = i === 2;
        return <li key={name} aria-current={here || undefined} className={here ? 'grid gap-1.5 bg-raised p-3' : 'grid gap-1.5 bg-background p-3 text-muted-foreground'} style={here ? { '--mark': 'inset 0 3px 0 var(--foreground)' } : undefined}><Icon className="size-5" aria-hidden="true" /><span className="font-medium">{name}</span><span className="text-sm text-muted-foreground">{here ? 'Runs DevDrop' : 'In a later version'}</span></li>;
      })}</ul>
      <Field label="Address" placeholder="https://files.example.com" inputMode="url" autoFocus value={form.address} onChange={type('address')} />
      <Token value={form.secret} onChange={type('secret')} />
      <div className="grid gap-5 sm:grid-cols-2 [&>*]:content-start">
        <Field label="Name (optional)" hint="Without one, the address is used." maxLength={60} value={form.name} onChange={type('name')} />
        <div><GroupField value={form.group} onChange={type('group')} /></div>
      </div>
    </FormDialog>
  );
}
export const AddButton = ({ children = 'New connection', ...props }) => <Button onClick={() => set({ adding: true })} {...props}><Plus aria-hidden="true" />{children}</Button>;

export function EditDialog({ entry, onClose }) {
  const [form, type] = useForm({ address: entry.address, secret: '', name: entry.name, group: entry.group });
  const moved = form.address.trim() !== entry.address;
  const token = form.secret.trim();
  return (
    <FormDialog title={`Edit ${entry.name}`} about="The name and the group are only used in this app." yes="Save" busyText={token ? 'Connecting…' : undefined} ready={Boolean(form.name.trim() && form.address.trim())} onClose={onClose}
      onSave={async () => { await api('connections/edit', { id: entry.id, name: form.name, group: form.group, address: form.address, ...(token && { secret: token }) }); if (form.group !== entry.group) unfold(form.group); await loadSaved(); tell('Connection saved'); }}>
      <Field label="Name" maxLength={60} value={form.name} onChange={type('name')} />
      <GroupField value={form.group} onChange={type('group')} />
      <Field label="Address" inputMode="url" value={form.address} onChange={type('address')} />
      <Token label={moved ? 'Token' : 'New token (optional)'} hint={moved ? 'Type it again, because the saved one is only for the old address.' : 'Leave it empty to keep the one you have.'} autoFocus={entry.status === 'locked'} value={form.secret} onChange={type('secret')} />
    </FormDialog>
  );
}

export function GroupDialog({ group, onClose }) {
  const [form, type] = useForm({ name: group });
  return (
    <FormDialog title="Rename this group" about="Every connection in it stays in it. With the name of another group, the two become one." yes="Save" ready={Boolean(form.name.trim())} onClose={onClose}
      onSave={async () => { await api('connections/group', { from: group, to: form.name }); await loadSaved(); tell('Group renamed'); }}>
      <Field label="Name" maxLength={40} value={form.name} onChange={type('name')} />
    </FormDialog>
  );
}
