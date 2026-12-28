import { useId, useState } from 'react';
import { ArrowUpRight, Plus } from 'lucide-react';
import { cn } from 'cn';
import { api, at, get, loadSaved, set, signIn, tell, useApp, visit } from '@/lib/store';
import { isCloud, KINDS, kindOf } from '@/lib/kinds';
import { change, current } from '@/lib/settings';
import { byGroup } from '@/components/connections/list';
import { ErrorNote, Field, Note, Row } from '@/components/common/bits';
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

/** A form in a window that stays open, with what went wrong, until it worked. With `onStop`, it can be closed while it's busy. */
export function FormDialog({ title, about, yes, busyText = 'One moment…', ready = true, onSave, onStop, onClose, children }) {
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const save = async () => { setBusy(true); setError(null); try { await onSave(); onClose(); } catch (e) { setError(e); setBusy(false); } };
  const leave = () => { if (busy && !onStop) return; onStop?.(); onClose(); };
  return (
    <Dialog open onOpenChange={(o) => !o && leave()}>
      <DialogContent>
        <DialogHeader><DialogTitle className="break-words">{title}</DialogTitle><DialogDescription>{about}</DialogDescription></DialogHeader>
        <form className="grid gap-5" onSubmit={(e) => { e.preventDefault(); if (!busy && ready) save(); }}>
          {children}
          <ErrorNote error={error} />
          <Row className="justify-end"><Button type="button" variant="outline" disabled={busy && !onStop} onClick={leave}>{busy && onStop ? 'Cancel' : 'Go back'}</Button><Button type="submit" disabled={!ready} aria-disabled={busy || undefined} aria-busy={busy}>{busy ? <><Dots />{busyText}</> : yes}</Button></Row>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const useForm = (start) => { const [form, setForm] = useState(start); return [form, (name) => (e) => setForm((f) => ({ ...f, [name]: e.target.value }))]; };
const Token = (props) => <Field label="Token" type="password" hint="It's AUTH_TOKEN in the .env file on your server. It's encrypted here, and only your own Windows account can open it." {...props} />;

/** Which kind to connect to. The ones this copy can't connect to yet say so. */
function KindPicker({ value, onChange, ready }) {
  return (
    <div role="radiogroup" aria-label="Where the files are" className="cells border" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 9rem), 1fr))' }}>{Object.entries(KINDS).map(([kind, { Icon, name, about }]) => {
      const here = kind === value;
      const can = ready?.[kind] !== false;
      return (
        <label key={kind} className={cn('relative grid content-start gap-1.5 p-3 has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-ring', here ? 'bg-raised' : 'bg-background', can ? 'cursor-pointer hover:bg-raised' : 'text-muted-foreground')} style={here ? { '--mark': 'inset 0 3px 0 var(--foreground)' } : undefined}>
          <input type="radio" name="kind" className="sr-only" checked={here} disabled={!can} onChange={() => onChange(kind)} /><Icon className="size-5" aria-hidden="true" /><span className="font-medium">{name}</span><span className="text-sm text-muted-foreground">{can ? about : 'Not in this version yet'}</span>
        </label>);
    })}</div>
  );
}
/** What there is to do while the sign-in is open in the browser. */
const Waiting = ({ by, page }) => page && <Note title="Finish in your browser" detail={`${by} asks there who you are and whether DevDrop may manage your files. DevDrop never sees your password.`}><div><Button type="button" size="sm" variant="outline" onClick={page.open}>Open the page again<ArrowUpRight aria-hidden="true" /></Button></div></Note>;

export function AddDialog() {
  const { adding } = useApp();
  return adding && <Add start={adding} />;
}
/** `start` is the kind that was chosen already, or true. */
function Add({ start }) {
  const { kinds: ready } = useApp();
  const [kind, setKind] = useState(KINDS[start] ? start : ['google', 'onedrive'].find((k) => ready?.[k]) ?? 'server');
  const [page, setPage] = useState(null);
  const [form, type] = useForm({ address: '', secret: '', name: '', group: '' });
  const { by } = KINDS[kind];
  const save = async () => {
    let made;
    if (!by) { made = await api('connections/add', { kind, ...form }); await loadSaved(); tell('Connected'); } else {
      made = await signIn({ kind, name: form.name, group: form.group }, setPage).finally(() => setPage(null));
      tell(made.again ? `${made.name} was connected already, and is signed in again` : 'Connected');
    }
    unfold(form.group);
    // Its files are what somebody wants to see next.
    if (get().saved.find((c) => c.id === made.id)?.about?.manage) visit(at('files', made.id));
  };
  return (
    <FormDialog title="New connection" about="Where are the files you want to manage?" yes={by ? `Sign in with ${by}` : 'Connect'} busyText={by ? 'Waiting…' : 'Connecting…'} ready={Boolean(by || (form.address.trim() && form.secret.trim()))} onClose={() => set({ adding: false })} onStop={page?.stop} onSave={save}>
      {!page && <KindPicker value={kind} onChange={setKind} ready={ready} />}
      <Waiting by={by} page={page} />
      {!by && <><Field label="Address" placeholder="https://files.example.com" inputMode="url" value={form.address} onChange={type('address')} />
        <Token value={form.secret} onChange={type('secret')} /></>}
      {!page && <div className="grid gap-5 sm:grid-cols-2 [&>*]:content-start">
        <Field label="Name (optional)" hint={by ? 'Without one, the account is used.' : 'Without one, the address is used.'} maxLength={60} value={form.name} onChange={type('name')} />
        <div><GroupField value={form.group} onChange={type('group')} /></div>
      </div>}
    </FormDialog>
  );
}
/** For a connection whose sign-in isn't accepted any more. */
export function SignInDialog({ entry, onClose }) {
  const [page, setPage] = useState(null);
  const { by } = kindOf(entry);
  return (
    <FormDialog title={`Sign in to ${entry.name}`} about={`Use the account ${entry.account}.`} yes={`Sign in with ${by}`} busyText="Waiting…" onClose={onClose} onStop={page?.stop}
      onSave={async () => { await signIn({ id: entry.id }, setPage).finally(() => setPage(null)); tell('Signed in'); }}>
      <Waiting by={by} page={page} />
    </FormDialog>
  );
}
/** The first thing to do: one large button for each kind. */
export function FirstSteps() {
  const { kinds: ready } = useApp();
  return (
    <ul className="cells border" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 14rem), 1fr))' }}>{Object.entries(KINDS).map(([kind, { Icon, name, about, by }]) => {
      const can = ready?.[kind] !== false;
      return (
        <li key={kind} className="grid bg-background"><button type="button" disabled={!can} className={cn('grid content-start justify-items-start gap-3 p-6 text-left', can ? 'hover:bg-raised' : 'text-muted-foreground')} onClick={() => set({ adding: kind })}>
          <Icon className={cn('size-8', can && 'text-to')} aria-hidden="true" /><span className="display text-xl">{name}</span><span className="text-muted-foreground">{can ? (by ? `Sign in with your ${by} account. Nothing to set up.` : 'For a server that runs DevDrop. You need its address and token.') : 'Not in this version yet'}</span>
        </button></li>);
    })}</ul>
  );
}
export const AddButton = ({ children = 'New connection', ...props }) => <Button onClick={() => set({ adding: true })} {...props}><Plus aria-hidden="true" />{children}</Button>;

export function EditDialog({ entry, onClose }) {
  const [form, type] = useForm({ address: entry.address ?? '', secret: '', name: entry.name, group: entry.group });
  const cloud = isCloud(entry);
  const moved = !cloud && form.address.trim() !== entry.address;
  const token = form.secret.trim();
  return (
    <FormDialog title={`Edit ${entry.name}`} about="The name and the group are only used in this app." yes="Save" busyText={token ? 'Connecting…' : undefined} ready={Boolean(form.name.trim() && (cloud || form.address.trim()))} onClose={onClose}
      onSave={async () => { await api('connections/edit', { id: entry.id, name: form.name, group: form.group, ...(!cloud && { address: form.address }), ...(token && { secret: token }) }); if (form.group !== entry.group) unfold(form.group); await loadSaved(); tell('Connection saved'); }}>
      <Field label="Name" maxLength={60} value={form.name} onChange={type('name')} />
      <GroupField value={form.group} onChange={type('group')} />
      {!cloud && <Field label="Address" inputMode="url" value={form.address} onChange={type('address')} />}
      {!cloud && <Token label={moved ? 'Token' : 'New token (optional)'} hint={moved ? 'Type it again, because the saved one is only for the old address.' : 'Leave it empty to keep the one you have.'} autoFocus={entry.status === 'locked'} value={form.secret} onChange={type('secret')} />}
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
