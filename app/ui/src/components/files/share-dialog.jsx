// What others get a link for: several files or a folder to look at and download, or a folder that they can put files in. They don't need DevDrop.
import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Copy, Dices, QrCode } from 'lucide-react';
import { api, get, go, tell } from '@/lib/store';
import { base, touch } from '@/lib/files';
import { aboutLink, endOf, ENDS, isEnding, makePassword, saidOfCopy, toEnding } from '@/lib/links';
import { fromFolder, inWords, isRight, toFolder, toForm, toRules } from '@/lib/asking';
import { stopSharing, usedOf } from '@/lib/shares';
import { Field, Fold, Segments } from '@/components/common/bits';
import { FormDialog } from '@/components/connections/dialogs';
import { Folders, Rules } from '@/components/files/ask-folders';
import { Code } from '@/components/files/qr-dialog';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogColumns, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

const copy = (text, said) => navigator.clipboard.writeText(text).then(() => tell(said), () => tell('Select it to copy it'));
const Copied = ({ label, value, said, children }) => (
  <div className="grid gap-2"><p className="font-medium">{label}</p><div className="flex items-center gap-2"><code className="min-w-0 flex-1 border bg-raised p-3 text-sm select-all wrap-anywhere">{value}</code><Button type="button" variant="outline" aria-label={`Copy the ${label.toLowerCase()}`} onClick={() => copy(value, said ?? `${label} copied`)}><Copy aria-hidden="true" />Copy</Button>{children}</div></div>
);
/** A link, and everything to do with it: copy it, open it, or show it to a phone. */
export function LinkLine({ name, url, limit }) {
  const [code, setCode] = useState(false);
  return (
    <>
      <Copied label="Link" value={url} said={saidOfCopy(limit)}>
        <Button type="button" size="icon" variant="ghost" aria-label="Show as a QR code" title="Show as a QR code" aria-pressed={code} className={code ? 'text-to' : undefined} onClick={() => setCode(!code)}><QrCode aria-hidden="true" /></Button>
        <Button type="button" size="icon" variant="ghost" aria-label="Open link in browser" title="Open link in browser" onClick={() => window.open(url)}><ArrowUpRight aria-hidden="true" /></Button>
      </Copied>
      {code && <Code name={name} url={url} />}
    </>
  );
}

/** The password that a link has now, if DevDrop knows it. */
export function PasswordLine({ id, limit }) {
  const [password, setPassword] = useState();
  useEffect(() => { api('shares/password', { id, url: limit.url, mark: limit.passwordMark }).then((r) => setPassword(r.password), () => setPassword(null)); }, []);
  if (password === undefined) return null;
  return password ? <Copied label="Password" value={password} /> : <p className="text-sm text-muted-foreground">DevDrop doesn't have the password of this link. Choose A new one to get one you can copy.</p>;
}

/** The link and the password, right after they were made. */
export function Done({ title, share, password, onClose }) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{title ?? `${share.name} is shared`}</DialogTitle><DialogDescription>{password ? 'Send the password in another message than the link. You can copy both again under Shared.' : `${aboutLink(share)}.`}</DialogDescription></DialogHeader>
        <DialogBody>
          <LinkLine name={share.name} url={share.url} limit={share} />
          {password && <Copied label="Password" value={password} />}
        </DialogBody>
        <DialogFooter>{get().route !== 'shared' && <Button variant="ghost" onClick={() => { onClose(); go('shared'); }}>See everything shared</Button>}<Button onClick={onClose}>Done</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Until when, and with which password. `had` is how it is now. */
export function Limits({ had, ends, setEnds, locked, setLocked, password, setPassword }) {
  return (
    <>
      <div className="grid gap-2"><p className="font-medium">When does the link end?</p><Segments label="When does the link end?" value={ends} onChange={setEnds} options={[...(had?.expires && !had.ended ? [['kept', 'As now']] : []), ...ENDS]} /></div>
      <div className="grid gap-2"><p className="font-medium">Does it need a password?</p><Segments label="Does it need a password?" value={locked} onChange={setLocked} options={[...(had?.password ? [['kept', 'The same']] : []), ['yes', had?.password ? 'A new one' : 'Yes'], ['no', 'No']]} /></div>
      {locked === 'yes' && <div className="flex flex-wrap items-end gap-2"><Field label="Password" className="flex-1 basis-44" maxLength={200} value={password} onChange={(e) => setPassword(e.target.value)} /><Button type="button" variant="outline" aria-label="Copy the password" title="Copy the password" disabled={!password} onClick={() => copy(password, 'Password copied')}><Copy aria-hidden="true" />Copy</Button><Button type="button" variant="outline" onClick={() => setPassword(makePassword())}><Dices aria-hidden="true" />Make one up</Button></div>}
    </>
  );
}

/** What the link ends with: a name of their own, or something nobody can guess. `had` is the name it has now, `url` the link, and `open` means that there's no password. */
export function Ending({ had, url, ending, setEnding, open }) {
  const said = !isEnding(ending) ? 'Use 3 to 40 letters and digits, with no dash at the end.' : ending ? `The link ends in /s/${ending}` : 'Leave it empty for one that nobody can guess.';
  return (
    <div className="grid gap-2">
      <Field label="Ending of the link" hint={said} placeholder="summer-photos" value={ending} onChange={(e) => setEnding(toEnding(e.target.value))} />
      {ending && isEnding(ending) && open && <p className="text-sm text-warn">Others could guess this ending. A password keeps them out.</p>}
      {url && ending !== had && isEnding(ending) && <p className="text-sm text-warn">The link you gave away stops working.</p>}
    </div>
  );
}
/** Whether the server of a connection knows such endings. */
export const knowsEndings = (id) => Boolean(get().saved.find((c) => c.id === id)?.about?.addresses);

/** Shares `items`, asks for files `into` a folder, or changes a `share` that's there. */
export function ShareDialog({ id, items, into, share, onClose }) {
  const asks = into !== undefined || share?.kind === 'request';
  const [name, setName] = useState(share?.name ?? (asks ? 'Send me your files' : items.length === 1 ? items[0].name : 'Files for you'));
  const [ends, setEnds] = useState(!share ? '7' : share.expires && !share.ended ? 'kept' : 'never');
  const [locked, setLocked] = useState(share ? (share.password ? 'kept' : 'no') : 'yes');
  const [password, setPassword] = useState(makePassword);
  const [rules, setRules] = useState(() => toForm(share));
  const [folders, setFolders] = useState(() => (share?.folders ?? []).map(toFolder));
  const [several, setSeveral] = useState(folders.length > 0);
  const had = share?.address ?? '';
  const [ending, setEnding] = useState(had);
  const [made, setMade] = useState(null);
  const largest = get().saved.find((c) => c.id === id)?.about?.largest;
  const done = useRef(false);
  const secret = locked === 'yes' ? password : null;
  const to = share ? share.folder : into;
  const ruled = asks && to !== null && (!share || Boolean(share.folders)); // A server from before that doesn't mention any.
  const names = folders.filter((one) => one.path !== null).map((one) => one.name.trim().toLowerCase());
  const filled = !ruled || (several ? folders.length > 0 && names.every(Boolean) && new Set(names).size === names.length && folders.every(isRight) : isRight(rules));
  const severalOrNot = (yes) => { setSeveral(yes); if (yes && !folders.length) setFolders([toFolder()]); };
  const save = async () => {
    const wish = { name, ...(ends !== 'kept' && { expires: endOf(ends) }), ...(locked !== 'kept' && { password: secret }), ...(ending !== had && { address: ending || null }), ...(ruled && (several ? { folders: folders.map(fromFolder) } : { ...toRules(rules), folders: [] })) };
    const next = await (share ? api('shares/change', { id, share: share.id, wish }) : asks ? api('shares/ask', { id, path: into, ...wish }) : api('shares/add', { id, paths: items.map((i) => i.path), ...wish }));
    touch();
    if (share && !secret && ending === had) { tell('Saved'); return; }
    done.current = true; // The link and the password come next.
    setMade(next);
  };
  if (made) return <Done title={asks || share ? 'Your link is ready' : undefined} share={made} password={secret} onClose={onClose} />;
  const what = items?.length === 1 ? items[0].name : `${items?.length} things`;
  const folder = items?.some((i) => i.type === 'folder');
  const title = share ? share.name : asks ? 'Ask for files' : `Share ${what}`;
  const about = share ? `${asks ? (to === null ? 'Its folder is gone. ' : `Files go to ${to || 'the top folder'}. `) : ''}${usedOf(share)}.` : asks ? `Whoever has the link can put files into ${to ? base(to) : 'the top folder'}, without DevDrop. They don't see what's in it.` : `One link to a page where everything can be downloaded, without DevDrop.${folder ? ' What you add to the folder later is shared too, except files that begin with a dot.' : ''}`;
  return (
    <FormDialog size="lg" title={title} about={about} yes={share ? 'Save' : asks ? 'Make the link' : 'Share'} ready={Boolean(name.trim()) && filled && isEnding(ending) && !(locked === 'yes' && !password)} onSave={save} onClose={() => { if (!done.current) onClose(); }}
      aside={share && <Button type="button" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => { onClose(); stopSharing([share]); }}>Stop sharing</Button>}>
      {share?.url && <LinkLine name={share.name} url={share.url} limit={share} />}
      <DialogColumns className={several ? '@3xl:grid-cols-[3fr_2fr]' : undefined}><div>
      {share?.url && share.password && <PasswordLine id={id} limit={share} />}
      <Field label="Title of the page" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
      {knowsEndings(id) && <Ending {...{ had, ending, setEnding }} url={share?.url} open={locked === 'no'} />}
      {ruled && (
        <div className="grid gap-5">
          <div className="grid gap-2"><p className="font-medium">Where do they put the files?</p><Segments label="Where do they put the files?" value={several ? 'several' : 'one'} onChange={(v) => severalOrNot(v === 'several')} options={[['one', 'All in one folder'], ['several', 'In several folders']]} /></div>
          {several ? <Folders {...{ id, folders, setFolders, largest }} into={to} /> : <Fold title={`What can be sent: ${inWords(rules)}`}><Rules form={rules} onChange={(next) => setRules({ ...rules, ...next })} largest={largest} /></Fold>}
        </div>
      )}
      {!share && !asks && <p className="text-sm text-muted-foreground">Meanwhile, the usual links of these files don't work.</p>}
      </div><div><Limits had={share} {...{ ends, setEnds, locked, setLocked, password, setPassword }} /></div></DialogColumns>
    </FormDialog>
  );
}
