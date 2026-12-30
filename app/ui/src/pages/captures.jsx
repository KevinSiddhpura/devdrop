// Pictures and films of the screen: how to take one, where they go, and the links of those that were sent.
import { useCallback, useEffect, useState } from 'react';
import { AppWindow, ChevronDown, ClipboardPaste, Copy, Crop, Film, ImageOff, Monitor, Pencil, Pin, Pipette, Play, QrCode, ScanText, Trash2, Video, X } from 'lucide-react';
import { api, ask, at, showError, tell, useApp, visit } from '@/lib/store';
import { copyLink, openCapture, pressed, shown, takeOne, WAYS } from '@/lib/captures';
import { when } from '@/lib/format';
import { isCloud } from '@/lib/kinds';
import { ENDS } from '@/lib/links';
import { Act, Field, Fold, Intro, Note, Panes, Screen, Section, Segments } from '@/components/common/bits';
import { MenuItems, offer } from '@/components/common/right-click';
import { Setting, SwitchSetting } from '@/components/common/setting';
import { PlaceDialog } from '@/components/files/dialogs';
import { QrDialog } from '@/components/files/qr-dialog';
import { Thumb } from '@/components/files/items';
import { FormDialog } from '@/components/connections/dialogs';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';

const ICONS = { area: Crop, window: AppWindow, screen: Monitor, record: Video, text: ScanText, pin: Pin, color: Pipette, paste: ClipboardPaste };

export function CapturesPage() {
  const { saved } = useApp();
  const [all, setAll] = useState(null);
  const [choosing, setChoosing] = useState(false);
  const [keying, setKeying] = useState(null);
  const load = useCallback(() => api('captures').then(setAll, () => {}), []);
  // A shortcut works while another program is in front, so this page can be out of date at any time.
  useEffect(() => { load(); const t = setInterval(() => { if (!document.hidden) load(); }, 3000); window.addEventListener('focus', load); return () => { clearInterval(t); window.removeEventListener('focus', load); }; }, []);
  const change = async (patch) => setAll(await api('captures/change', patch));
  const quietly = (patch) => change(patch).catch(showError);
  const target = saved.find((c) => c.id === all?.id);
  return (
    <Screen>
      <Intro title={<>Capture and <span className="text-to">share</span></>} art="capture" action={all?.can && <div className="flex flex-wrap gap-2">{[['area', 'Area'], ['window', 'Window'], ['screen', 'Whole screen'], ['record', 'Record']].map(([way, label]) => { const Icon = ICONS[way]; return <Button key={way} size="sm" variant={way === 'area' ? 'default' : 'outline'} onClick={() => takeOne(way)}><Icon aria-hidden="true" />{label}</Button>; })}
        <DropdownMenu><DropdownMenuTrigger asChild><Button size="sm" variant="outline">More<ChevronDown aria-hidden="true" /></Button></DropdownMenuTrigger><DropdownMenuContent align="end"><MenuItems items={['text', 'pin', 'color'].map((way) => ({ label: WAYS[way], Icon: ICONS[way], run: () => takeOne(way) }))} /></DropdownMenuContent></DropdownMenu></div>}>Take a picture or a video of your screen and share it with a link.</Intro>
      {all && <Panes cols="1fr 1.2fr">
        <Section title="How it works" className="gap-0 py-2">
          <SwitchSetting title="Share automatically" text={all.after === 'send' && target ? 'Every capture is uploaded, and its link is copied.' : 'Off, so you can edit a capture before you send it.'} checked={all.after === 'send' && Boolean(target)} onChange={(on) => (on && !target ? setChoosing('send') : quietly({ after: on ? 'send' : 'edit' }))} />
          <Setting title={<p className="font-medium">Where captures go</p>} text={target ? `${target.name}${all.folder ? `, in ${all.folder}` : ''}` : 'Not chosen yet. You\'re asked the first time you send one.'}><Button size="sm" variant="outline" disabled={!saved.length} onClick={() => setChoosing(true)}>{target ? 'Change' : 'Choose'}</Button></Setting>
          {target && <p className="border-b py-3 text-sm text-muted-foreground">{isCloud(target) ? 'Only people who can already open the file in your drive can open these links.' : 'Anybody with the link can open the capture.'}</p>}
          {target?.does.links && <Setting title={<p className="font-medium">When their links end</p>} text="The capture itself stays on your server."><Segments label="When links of captures end" value={String(all.ends ?? 'never')} onChange={(v) => quietly({ ends: v === 'never' ? null : Number(v) })} options={ENDS} /></Setting>}
          <SwitchSetting title="Keyboard shortcuts" text="They work in every program while DevDrop is running." checked={all.on} onChange={(on) => quietly({ on })} />
          {all.on && <div className="pt-4 pb-2"><Fold key={all.taken.length} open={all.taken.length > 0} title="See and change the shortcuts"><div>{Object.entries(WAYS).map(([way, label]) => <Setting key={way} title={<p>{label}</p>} text={all.taken.includes(way) ? <span className="text-warn">Another program uses this shortcut. Choose a different one.</span> : undefined}><Button size="sm" variant="outline" aria-label={`Shortcut for ${label}: ${shown(all.keys[way])}`} onClick={() => setKeying(way)}>{shown(all.keys[way])}</Button></Setting>)}</div></Fold></div>}
          {!all.can && <div className="py-4"><Note title="Captures are taken by the DevDrop app" detail="This page is open without it." /></div>}
        </Section>
        <div>
          {all.drafts.length > 0 && <Section title="Not sent yet" bare><ul className="rows">{all.drafts.map((d) => <Draft key={d.key} one={d} onGone={setAll} />)}</ul></Section>}
          <Section title="Sent" bare meta={all.sent.length > 0 && <Button size="sm" variant="ghost" onClick={() => ask('Clear this list?', 'The files and their links stay as they are.', 'Clear', async () => setAll(await api('captures/forget', {})))}>Clear</Button>}>
            {!all.sent.length && <p className="p-6 text-muted-foreground">What you send is listed here, with its link.</p>}
            <ul className="rows">{all.sent.map((one) => <Sent key={`${one.id}/${one.path}`} one={one} from={saved.find((c) => c.id === one.id)} onGone={setAll} />)}</ul>
          </Section>
        </div>
      </Panes>}
      {choosing && <PlaceDialog title="Where do captures go?" yes="Use this folder" id={target?.id} folder={all.folder} onClose={() => setChoosing(false)} onChoose={(id, folder) => change({ id, folder, ...(choosing === 'send' && { after: 'send' }) })} />}
      {keying && <KeyDialog way={keying} now={all.keys[keying]} onClose={() => setKeying(null)} onSave={(key) => change({ keys: { [keying]: key } })} />}
    </Screen>
  );
}

function KeyDialog({ way, now, onSave, onClose }) {
  const [key, setKey] = useState(now);
  const press = (e) => {
    if (['Tab', 'Escape', 'Enter'].includes(e.key) && !e.ctrlKey && !e.altKey) return;
    e.preventDefault();
    if (e.key === 'Backspace' || e.key === 'Delete') return setKey('');
    const next = pressed(e);
    return next && setKey(next);
  };
  // Windows only says when Print Screen is let go.
  return (
    <FormDialog title={`Shortcut: ${WAYS[way]}`} about="Press the keys together. Backspace turns this one off." yes="Save" onSave={() => onSave(key)} onClose={onClose}>
      <Field label="Shortcut" autoFocus readOnly value={shown(key)} onKeyDown={press} onKeyUp={(e) => { if (e.code === 'PrintScreen') press(e); }} />
    </FormDialog>
  );
}

function Draft({ one, onGone }) {
  const [url, setUrl] = useState(null);
  const film = one.kind === 'film';
  useEffect(() => { if (film) return undefined; let made; let mine = true; openCapture(one.key).then((b) => { if (mine) setUrl(made = URL.createObjectURL(b)); }, () => {}); return () => { mine = false; if (made) URL.revokeObjectURL(made); }; }, [one.key]);
  const open = () => visit(`#/capture/${one.key}`);
  return (
    <li className="flex items-center gap-4 border-b px-6 py-3">
      <button type="button" className="h-14 w-20 shrink-0 bg-muted" aria-label={`${film ? 'Open the recording' : 'Edit the capture'} from ${when(one.when)}`} onClick={open}>{film ? <Film className="mx-auto size-5 text-muted-foreground" aria-hidden="true" /> : url && <img src={url} alt="" className="size-full object-cover" />}</button>
      <p className="min-w-0 flex-1">{film && 'Recording, '}{when(one.when)}</p>
      <Button size="sm" variant="outline" onClick={open}>{film ? <><Play aria-hidden="true" />Watch</> : <><Pencil aria-hidden="true" />Edit</>}</Button>
      <Act size="icon" variant="ghost" busy="" aria-label="Delete this capture" title="Delete" onError={showError} onAct={async () => onGone(await api('captures/discard', { key: one.key }))}><Trash2 aria-hidden="true" /></Act>
    </li>
  );
}
function Sent({ one, from, onGone }) {
  const [code, setCode] = useState(false);
  const forget = async () => { onGone(await api('captures/forget', { item: { id: one.id, path: one.path } })); tell('Taken off the list'); };
  const open = () => visit(at('open', one.id, one.path));
  return (
    <li className="flex items-center gap-4 border-b px-6 py-3" onContextMenu={offer(() => [one.url && { label: 'Copy link', Icon: Copy, run: () => copyLink(one) }, one.url && { label: 'Show as a QR code', Icon: QrCode, run: () => setCode(true) }, from && { label: 'Open', run: open }, null, { label: 'Take it off this list', Icon: X, run: forget }].filter((x) => x !== '' && x !== undefined))}>
      {from ? <button type="button" className="h-14 w-20 shrink-0" aria-label={`Open ${one.name}`} onClick={open}><Thumb id={one.id} item={one} cloud={isCloud(from)} className="size-full" /></button> : <span className="grid h-14 w-20 shrink-0 place-items-center bg-muted"><ImageOff className="size-5 text-muted-foreground" aria-hidden="true" /></span>}
      <div className="min-w-0 flex-1"><p className="truncate" title={one.name}>{one.name}</p><p className="text-sm text-muted-foreground">{when(one.modified)}, {from ? from.name : 'a connection that was removed'}</p></div>
      {one.url && <Act size="sm" variant="outline" onError={showError} onAct={() => copyLink(one)}><Copy aria-hidden="true" />Copy link</Act>}
      {one.url && <Button size="icon" variant="ghost" aria-label={`QR code for ${one.name}`} title="Show as a QR code" onClick={() => setCode(true)}><QrCode aria-hidden="true" /></Button>}
      <Act size="icon" variant="ghost" busy="" aria-label={`Take ${one.name} off this list`} title="Take it off this list" onError={showError} onAct={forget}><X aria-hidden="true" /></Act>
      {code && <QrDialog name={one.name} url={one.url} about={one.open ? '' : 'It only opens for people who can open the file in your drive.'} onClose={() => setCode(false)} />}
    </li>
  );
}
