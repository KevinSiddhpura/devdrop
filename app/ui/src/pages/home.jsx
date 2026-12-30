import { useEffect, useState } from 'react';
import { Camera, ClipboardPaste, Inbox, Plus, ScanText, Search, Upload, Video } from 'lucide-react';
import { cn } from 'cn';
import { takeOne } from '@/lib/captures';
import { at, set, useApp } from '@/lib/store';
import { parent } from '@/lib/files';
import { num, plural, when } from '@/lib/format';
import { openKept, remember, useKept } from '@/lib/kept';
import { iconOf, kindOf } from '@/lib/kinds';
import { stateOf, usedOf, useShares } from '@/lib/shares';
import { Panes, Screen, Section, useWide } from '@/components/common/bits';
import { UploadButton } from '@/components/common/main-buttons';
import { FirstSteps } from '@/components/connections/dialogs';
import { held } from '@/components/connections/list';
import { PlaceDialog } from '@/components/files/dialogs';
import { iconFor } from '@/components/files/items';
import { ShareDialog } from '@/components/files/share-dialog';

const PLACES = [[0, 33.333], [36.364, 33.333], [72.727, 33.333], [36.364, 0]]; // Where the blocks of the logo are, in percent.
const COLORS = ['#ffc42e', '#74aaff', '#ffc42e', '#74aaff'];
const bad = (c) => ['locked', 'problem'].includes(c.status);
const about = (c, before) => (bad(c) ? c.problem?.title ?? 'Not connected' : held(c) || before?.text);

/** Your connections, as the blocks of the logo in a row. */
function Shelf({ saved }) {
  const shown = saved.slice(0, 4);
  const more = saved.length - shown.length;
  return (
    <nav aria-label="Your connections" className="shelf">
      {shown.map((c, i) => {
        const Icon = iconOf(c);
        return <a key={c.id} href={at('files', c.id)} aria-label={`Open ${c.name}`} title={`${c.name}, ${about(c) || kindOf(c).name}`} className={cn('shelf-block land', bad(c) && 'grayscale')} style={{ '--late': `${i * 0.09}s`, background: COLORS[i] }}><Icon aria-hidden="true" /><span>{c.name}</span></a>;
      })}
      {more > 0 && <a href="#/files" className="shelf-block shelf-free"><span>{num(more)} more</span></a>}
      {saved.length < 4 && <button type="button" aria-label="Add a connection" className="shelf-block shelf-free" onClick={() => set({ adding: true })}><Plus aria-hidden="true" /><span>Add</span></button>}
    </nav>
  );
}
/** The logo, before anything is connected. Decoration only. */
const Blocks = () => <div aria-hidden="true" className="stack">{PLACES.map(([left, top], i) => <span key={i} className="stack-block land" style={{ left: `${left}%`, top: `${top}%`, '--late': `${i * 0.16}s`, background: COLORS[i] }} />)}<div className="stack-tray display">DevDrop</div></div>;

const LINE = 'flex min-h-12 w-full items-center gap-3 border-b px-6 py-1.5 text-left hover:bg-raised';
const Two = ({ first, second }) => <span className="min-w-0 flex-1"><span className="block truncate">{first}</span><span className="block truncate text-sm text-muted-foreground">{second}</span></span>;
const More = ({ to, children }) => <a href={`#/${to}`} className="hover:text-foreground">{children}</a>;

const TILE = 'start flex min-h-34 w-full flex-col items-start justify-between gap-4 border p-5 text-left transition-colors hover:border-input hover:bg-raised disabled:opacity-50';
const Face = ({ Icon, title, text, color }) => <><span className="start-block" style={{ background: color }}><Icon aria-hidden="true" /></span><span className="grid gap-0.5"><span className="font-semibold">{title}</span><span className="text-sm text-muted-foreground">{text}</span></span></>;

/** What can be done from here. Nothing in it has to be asked for first, so it's there at once. Alone on the page, it's as tall as the page. */
function Start({ servers, alone }) {
  const [asking, setAsking] = useState(null); // 'where', and then the connection and the folder.
  const tiles = [
    ['Take a screenshot', 'Mark it, then share its link', Camera, () => takeOne('area')],
    ['Record the screen', 'As a video or a GIF', Video, () => takeOne('record')],
    ['Copy text from the screen', 'Also reads QR codes', ScanText, () => takeOne('text')],
    ['Upload what\'s copied', 'A picture or a text', ClipboardPaste, () => takeOne('paste')],
    servers.length ? ['Ask for files', 'Others send them with a link', Inbox, () => setAsking('where')] : ['Find a file', 'In all your connections', Search, () => set({ quick: true })],
  ];
  return (
    <section aria-label="Start" className={cn('p-6', alone && 'flex h-full flex-col')}>
      <ul className={cn('rows grid grid-cols-[repeat(auto-fit,minmax(13rem,1fr))] gap-3', alone && 'max-h-[34rem] flex-1 auto-rows-fr')}>
        <li><UploadButton button={{ className: cn(TILE, 'h-full') }}><Face Icon={Upload} title="Upload files" text="Or drop them into a folder" color={COLORS[0]} /></UploadButton></li>
        {tiles.map(([title, text, Icon, run], i) => <li key={title}><button type="button" className={cn(TILE, 'h-full')} onClick={run}><Face {...{ Icon, title, text }} color={COLORS[(i + 1) % 2]} /></button></li>)}
      </ul>
      {asking === 'where' && <PlaceDialog title="Where should the files go?" yes="Choose this folder" fits={(c) => c.does?.shares && c.status === 'ok'} onChoose={(id, into) => setAsking({ id, into })} onClose={() => setAsking(null)} />}
      {asking?.id && <ShareDialog {...asking} onClose={() => setAsking(null)} />}
    </section>
  );
}

/** What was opened last, to go on with it. This is known on this computer, so it's there at once too. */
function Lately({ items }) {
  return (
    <Section title="Opened lately" bare>
      <ul className="rows grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-3 p-6">{items.map(({ one, from }) => {
        const Icon = iconFor(one);
        return <li key={`${one.id}/${one.path}`} className="min-w-0"><button type="button" title={one.name} onClick={() => openKept(one)} className="flex w-full items-center gap-3 border p-3 text-left transition-colors hover:border-input hover:bg-raised"><span className="grid size-10 shrink-0 place-items-center bg-muted"><Icon className="size-5 text-to" aria-hidden="true" /></span><Two first={one.name} second={from} /></button></li>;
      })}</ul>
    </Section>
  );
}

const Starred = ({ items }) => (
  <Section title="Starred" bare>
    <ul className="rows">{items.map(({ one, from }) => {
      const Icon = iconFor(one);
      return <li key={`${one.id}/${one.path}`}><button type="button" className={LINE} title={one.name} onClick={() => openKept(one)}><Icon className={cn('size-4 shrink-0', one.type === 'folder' ? 'text-to' : 'text-muted-foreground')} aria-hidden="true" /><Two first={one.name} second={from} /></button></li>;
    })}</ul>
  </Section>
);

/** These have to be asked for, so they're the last thing in their column and push nothing away when they come. */
function Shared({ servers }) {
  const { list } = useShares(servers);
  const open = list?.filter((s) => stateOf(s) === 'open') ?? [];
  return open.length > 0 && (
    <Section title="Shared now" bare meta={<More to="shared">See all</More>}>
      <ul className="rows">{open.slice(0, 4).map((s) => <li key={s.key}><a href="#/shared" className={LINE} title={s.name}><Two first={s.name} second={s.expires ? `Until ${when(s.expires)}` : 'Doesn\'t end'} />{s.kind !== 'file' && <span className="text-sm whitespace-nowrap text-muted-foreground">{s.kind === 'request' ? usedOf(s) : s.opened ? `Opened ${plural(s.opened, 'time')}` : 'Not opened yet'}</span>}</a></li>)}</ul>
    </Section>
  );
}

/** How much is in each connection, and how much still fits where that's known. Until it's checked again, it says what was there the last time. */
function Space({ saved }) {
  const { held: before } = useKept();
  const now = Object.fromEntries(saved.filter((c) => c.about).map((c) => [c.id, { text: held(c), part: c.about.limit ? Math.min(1, c.about.size / c.about.limit) : null }]));
  useEffect(() => remember(now));
  return (
    <Section title="Space used" bare meta={saved.length > 6 && <More to="files">See all</More>}>
      <ul className="rows">{saved.slice(0, 6).map((c) => {
        const Icon = iconOf(c);
        const part = (now[c.id] ?? before[c.id])?.part ?? null;
        return <li key={c.id}><a href={at('files', c.id)} title={c.name} className={LINE}><Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" /><span className="min-w-0 flex-1"><Two first={c.name} second={about(c, before[c.id]) || kindOf(c).name} />{part !== null && !bad(c) && <span aria-hidden="true" className="mt-1 block h-1 bg-muted"><span className={cn('block h-full', part > 0.9 ? 'bg-warn' : 'bg-to')} style={{ width: `${Math.max(1, part * 100)}%` }} /></span>}</span></a></li>;
      })}</ul>
    </Section>
  );
}

export function HomePage() {
  const { saved } = useApp();
  const { starred, recent } = useKept();
  const wide = useWide(62);
  const servers = saved.filter((c) => c.does?.shares);
  /** The first few that are still connected, with where they are. */
  const known = (items, most) => items.flatMap((one) => { const c = saved.find((x) => x.id === one.id); return c ? [{ one, from: [c.name, parent(one.path)].filter(Boolean).join('/') }] : []; }).slice(0, most);
  const [lately, stars] = [known(recent, 9), known([...starred].reverse(), 5)];
  return (
    <Screen>
      {saved.length ? (
        <header className="flex shrink-0 flex-wrap items-end justify-between gap-x-10 gap-y-4 overflow-clip border-b px-6 pt-5 pb-4">
          <h1 className="display text-[clamp(1.5rem,2.2vw,2.25rem)]">All your files,<br /><span className="text-to">in one window</span></h1>
          <Shelf saved={saved} />
        </header>
      ) : (
        <header className={cn('grid shrink-0 items-center gap-8 overflow-clip border-b px-6 py-6', wide && 'grid-cols-[minmax(0,2.4fr)_minmax(0,1fr)] gap-x-[7.2rem]')}>
          <div className="grid justify-items-start gap-4">
            <h1 className="display text-[clamp(2rem,min(3.4vw,6vh),3.75rem)]">All your files,<br /><span className="text-to">in one window</span></h1>
            <p className="max-w-[62ch] text-muted-foreground">Where do you keep your files? Choose one to begin. You can add more later.</p>
          </div>
          {wide && <div className="stack-room justify-self-center"><Blocks /></div>}
        </header>
      )}
      {saved.length ? (
        <Panes cols="2.4fr 1fr">
          <div>
            <Start servers={servers} alone={!lately.length} />
            {lately.length > 0 && <Lately items={lately} />}
          </div>
          <div>
            {stars.length > 0 && <Starred items={stars} />}
            <Space saved={saved} />
            {servers.length > 0 && <Shared servers={servers} />}
          </div>
        </Panes>
      ) : <div className="p-6"><FirstSteps /></div>}
    </Screen>
  );
}
