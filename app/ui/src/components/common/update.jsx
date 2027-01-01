import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Check } from 'lucide-react';
import { cn } from 'cn';
import { AUTHOR } from '@/lib/author';
import { allTransfers } from '@/lib/files';
import { plural } from '@/lib/format';
import { api, ask, checkUpdate, get, loadUpdate, opens, openUpdate, set, showError, tell, useApp } from '@/lib/store';
import { Act, ErrorNote, Note, Row, Section } from '@/components/common/bits';
import { Setting, SwitchSetting } from '@/components/common/setting';
import { Dots } from '@/components/common/pixels';
import { Meter } from '@/components/common/meter';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

const send = (name, body = {}) => async () => { set({ update: await api(`update/${name}`, body) }); loadUpdate(); };
const Page = ({ href, children, size }) => <Button asChild size={size} variant="outline"><a href={href} target="_blank" rel="noreferrer" aria-label={`${children}, ${opens()}`}>{children}<ArrowUpRight aria-hidden="true" /></a></Button>;
const Releases = ({ size }) => <Page size={size} href={`${AUTHOR.project}/releases`}>All releases on GitHub</Page>;
const News = ({ items }) => <ul className="grid list-disc gap-2 pl-5 marker:text-muted-foreground">{items.map((t) => <li key={t} className="wrap-anywhere">{t}</li>)}</ul>;
const day = (date) => new Date(`${date}T12:00`).toLocaleDateString(undefined, { dateStyle: 'medium' });

const PHASE = { downloading: 'Downloading', verifying: 'Verifying', waiting: 'Waiting to install', ready: 'Ready to install', restarting: 'Installing' };
const CHECKS = ['It\'s exactly the file on GitHub, and signed by the maker of DevDrop', 'Nothing is missing or added, and it runs on this computer', 'Every file is saved correctly on your disk'];
/** An update that's on its way, in the window and under the top bar. */
function Progress({ update: { work, latest } }) {
  const name = `${PHASE[work.phase]} version ${latest?.version ?? ''}`;
  return (
    <Note title={name} detail={{ downloading: `${work.percent == null ? '' : `${work.percent}%. `}You can go on working.`, verifying: 'Making sure it\'s complete and safe to install. You can go on working.', ready: `Everything checks out. DevDrop restarts in ${plural(work.seconds ?? 0, 'second')}.`, waiting: `It's downloaded and verified. It's installed as soon as ${work.waitingFor ?? 'everything'} is finished.`, restarting: 'DevDrop comes back by itself in a few seconds.' }[work.phase]}>
      {work.phase === 'downloading' && work.percent != null && <Meter value={work.percent} label={name} className="mt-2 w-full max-w-md" />}
      {work.phase === 'verifying' && <ul className="mt-2 grid gap-2 text-foreground">{CHECKS.map((c, i) => <li key={c} className={cn('flex items-center gap-3', i > work.checked && 'text-muted-foreground')}><span className="grid w-6 shrink-0 place-items-center">{i < work.checked ? <Check className="size-4 text-good" aria-label="Done" /> : i === work.checked ? <Dots /> : <span aria-hidden="true" className="size-1.5 bg-input" />}</span>{c}</li>)}</ul>}
      {work.phase !== 'restarting' && <Row className="mt-2"><Act size="sm" variant="outline" onAct={send('cancel')} onError={showError}>Cancel the update</Act></Row>}
    </Note>
  );
}

/** Under the top bar on every page: an update that's on its way, and one that didn't work. */
export function UpdateBar() {
  const { update } = useApp();
  if (!update) return null;
  const { work, error, result, version } = update;
  const close = <Row className="mt-2"><Act size="sm" variant="outline" onAct={send('seen')} onError={showError}>Close</Act></Row>;
  const note = work ? <Progress update={update} />
    : error ? <Note kind="bad" title={error.title} detail={error.detail} fix={error.fix}>{close}</Note>
      : result && !result.ok && <Note kind="warn" title={`The update didn't work, so you still have version ${version}`} detail={`${result.reason} Nothing was lost.`}>{close}</Note>;
  return note && <div className="border-b px-6 py-4">{note}</div>;
}

/** Whether a window may open by itself now, without covering another one or catching what somebody types. */
const undisturbed = () => !document.querySelector('[data-state=open]:is([role=dialog], [role=alertdialog], [role=menu], [role=listbox])') && !document.activeElement?.matches('input, textarea, select, [contenteditable]');

/** Offers a new version, now or later. Opens by itself once for each version. */
export function UpdateDialog() {
  const { update, updateOpen, newsOpen } = useApp();
  const [error, setError] = useState(null);
  const { latest, later, work, version, canInstall } = update ?? {};
  const closed = useRef(null); // An answer from just before closing it must not open it again.
  const offer = latest && !later && !work && !update.error && !update.result && closed.current !== latest.version;
  // Asked again with every look at the update, so a window that was in the way only delays it.
  useEffect(() => { if (offer && !updateOpen && !newsOpen && undisturbed()) openUpdate(); }, [update]);
  useEffect(() => { if (updateOpen) setError(null); }, [updateOpen]);
  const close = () => {
    closed.current = latest?.version;
    set({ updateOpen: false });
    if (offer) send('later')().catch(showError);
  };
  return (
    <Dialog open={Boolean(updateOpen && latest)} onOpenChange={(o) => { if (!o) close(); }}>
      <DialogContent calm>
        {latest && <>
          <DialogHeader><DialogTitle>Version {latest.version} is ready</DialogTitle><DialogDescription>You have {version}. {canInstall ? 'DevDrop closes for a few seconds and comes back by itself. Your connections stay as they are.' : 'This copy can\'t update itself, so get the new one on GitHub. Unzip it over this folder after quitting DevDrop. Your data folder stays.'}</DialogDescription></DialogHeader>
          <DialogBody>{latest.news.length > 0 && <div className="grid gap-3"><h3 className="font-semibold">What's new</h3><News items={latest.news} /></div>}
          {work ? <Progress update={update} /> : <ErrorNote error={error ?? update.error} />}</DialogBody>
          <DialogFooter className="justify-between">
            <Row>{!work && (canInstall ? <Act busy="Starting…" onAct={send('start')} onError={setError}>Update now</Act> : <Page href={latest.page}>Get it on GitHub</Page>)}<Button variant="outline" onClick={close}>{work ? 'Hide this' : 'Later'}</Button></Row>
            <Releases />
          </DialogFooter>
        </>}
      </DialogContent>
    </Dialog>
  );
}

/** What's new in this version and the ones before. Opens by itself once after an update. */
export function NewsDialog() {
  const { update, newsOpen, updateOpen } = useApp();
  const [news, setNews] = useState(null);
  const [error, setError] = useState(null);
  const closed = useRef(false);
  const updated = update?.result?.ok === true && !closed.current;
  useEffect(() => { if (updated && !newsOpen && !updateOpen && undisturbed()) set({ newsOpen: true }); }, [update]);
  useEffect(() => { if (newsOpen && !news) { setError(null); api('news').then(setNews, setError); } }, [newsOpen]);
  const close = () => {
    closed.current ||= updated;
    set({ newsOpen: false });
    if (updated) send('seen')().catch(showError);
  };
  const [now, ...before] = news ?? [];
  return (
    <Dialog open={newsOpen} onOpenChange={(o) => { if (!o) close(); }}>
      <DialogContent calm>
        <DialogHeader><DialogTitle>What's new in {update?.version ?? 'DevDrop'}</DialogTitle><DialogDescription>{updated ? 'DevDrop was updated. Your connections and settings are as they were.' : now && `Released ${day(now.date)}`}</DialogDescription></DialogHeader>
        <DialogBody><ErrorNote error={error} />
        {now && <News items={now.items} />}
        {before.length > 0 && <Accordion type="multiple" className="border-y">{before.map((n) => <AccordionItem key={n.version} value={n.version}><AccordionTrigger>Version {n.version}, {day(n.date)}</AccordionTrigger><AccordionContent><News items={n.items} /></AccordionContent></AccordionItem>)}</Accordion>}</DialogBody>
        <DialogFooter className="justify-between"><Button onClick={close}>Close</Button><Releases /></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** On the Settings page: which version this is, and whether to look for new ones. */
export function Updates() {
  const { update } = useApp();
  const [error, setError] = useState(null);
  if (!update) return null;
  const { version, latest, on, checkedAt, work } = update;
  const look = async () => { setError(null); await checkUpdate(); };
  return (
    <Section title="Updates" meta={`Version ${version}`} className="gap-0 py-2">
      {error && <div className="py-5"><ErrorNote error={error} /></div>}
      {latest && !work && <Setting title={<p className="font-medium">Version {latest.version} is ready</p>} text="Nothing is installed until you say so."><Button size="sm" onClick={openUpdate}>See the update</Button></Setting>}
      <SwitchSetting title="Check for updates once a day" text="DevDrop asks GitHub which version is the newest. It sends nothing about you, your servers or your data, and installs nothing until you press Update now." checked={on} onChange={(v) => send('turn', { on: v })().catch(showError)} />
      <Setting title={<p className="font-medium">Look for a new version now</p>} text={checkedAt ? `Last checked ${new Date(checkedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}` : 'Not checked yet'}><Act variant="outline" size="sm" busy="Checking…" disabled={Boolean(work)} onAct={look} onError={setError}>Check for updates</Act></Setting>
      <Setting title={<p className="font-medium">What changed in each version</p>}><Row><Button size="sm" variant="outline" onClick={() => set({ newsOpen: true })}>What's new</Button><Releases size="sm" /></Row></Setting>
    </Section>
  );
}

const leave = async () => { set({ closed: true }); await api('quit', {}).catch(() => {}); };
const quit = () => { const going = allTransfers(get()).filter((t) => ['waiting', 'running'].includes(t.state)).length; if (get().unsaved || going) ask('Quit anyway?', get().unsaved ? `Your changes to ${get().unsaved} aren't saved, and are lost then.` : 'Files are still on their way. They stop, and have to be started again.', 'Quit', leave, true); else leave(); };

/** On the Settings page: how DevDrop starts and stops. */
export function Closing() {
  const { desktop } = useApp();
  if (!desktop) return null;
  const turn = (name, on, off) => async (is) => { try { set({ desktop: await api('desktop', { [name]: is }) }); tell(is ? on : off); } catch (e) { showError(e); } };
  return (
    <>
      <Section title="Starting and closing" className="gap-0 py-2">
        {desktop.able && <SwitchSetting title="Start with Windows" checked={desktop.start} onChange={turn('start', 'DevDrop starts with Windows', 'DevDrop only starts when you open it')} text="DevDrop waits next to the clock, so your capture shortcuts always work." />}
        <SwitchSetting title="Keep running when I close the window" checked={desktop.tray} onChange={turn('tray', 'DevDrop keeps running when you close the window', 'Closing the window quits DevDrop')} text="DevDrop stays next to the clock. When this is off, closing the window quits it." />
        <Setting title={<p className="font-medium">Quit DevDrop</p>} text="Shortcuts and notifications stop until you open it again."><Button size="sm" variant="outline" onClick={quit}>Quit</Button></Setting>
      </Section>
      {desktop.able && <Section title="Notifications" className="gap-0 py-2">
        <SwitchSetting title="Links and files you asked for" checked={desktop.links} onChange={turn('links', 'You hear about your links', 'No more notifications about links')} text="When somebody opens a link you shared, or sends you files. A plain link without a limit isn't counted." />
        <SwitchSetting title="Long uploads and downloads" checked={desktop.transfers} onChange={turn('transfers', 'You hear when long transfers finish', 'No more notifications about transfers')} text="When they finish while you're in another window." />
      </Section>}
    </>
  );
}

/** On the Settings page: who made it. */
export const About = () => (
  <Section title="About DevDrop">
    <p>Made by <a href={AUTHOR.github} target="_blank" rel="noreferrer" aria-label={`${AUTHOR.name} on GitHub, ${opens()}`} className="font-medium underline decoration-border underline-offset-4 hover:decoration-foreground">{AUTHOR.name}</a></p>
    <div><Page size="sm" href={AUTHOR.project}>DevDrop on GitHub</Page></div>
  </Section>
);

/** On the Settings page: where downloaded files go. */
export function Downloads() {
  const [folder, setFolder] = useState(null);
  useEffect(() => { api('downloads').then((d) => setFolder(d.folder), () => {}); }, []);
  const change = (path) => async () => { const before = folder; const next = (await api(path, {})).folder; setFolder(next); if (next !== before) tell('Downloads go there from now on'); };
  return (
    <Section title="Downloads">
      <p>Downloaded files go to <strong className="wrap-anywhere">{folder ?? '…'}</strong></p>
      <div className="flex flex-wrap gap-3"><Act size="sm" variant="outline" busy="Choosing…" onError={showError} onAct={change('downloads/choose')}>Choose another folder</Act><Act size="sm" variant="ghost" onError={showError} onAct={change('downloads/usual')}>Use the DevDrop folder</Act></div>
    </Section>
  );
}
