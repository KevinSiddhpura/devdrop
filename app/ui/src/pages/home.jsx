import { useRef, useState } from 'react';
import { ChevronDown, Plus, Upload } from 'lucide-react';
import { cn } from 'cn';
import { at, go, set, showError, useApp } from '@/lib/store';
import { fromPicker, parent, upload } from '@/lib/files';
import { listed, num, plural, when } from '@/lib/format';
import { openKept, useKept } from '@/lib/kept';
import { iconOf, isCloud, kindOf } from '@/lib/kinds';
import { useNewest } from '@/lib/newest';
import { stateOf, useShares } from '@/lib/shares';
import { Panes, Screen, Section, useWide } from '@/components/common/bits';
import { Dots, Empty } from '@/components/common/pixels';
import { MenuItems } from '@/components/common/right-click';
import { FirstSteps } from '@/components/connections/dialogs';
import { held } from '@/components/connections/list';
import { iconFor, Thumb } from '@/components/files/items';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';

const PLACES = [[0, 33.333], [36.364, 33.333], [72.727, 33.333], [36.364, 0]]; // Where the blocks of the logo are, in percent.
const COLORS = ['#ffc42e', '#74aaff', '#ffc42e', '#74aaff'];
const bad = (c) => ['locked', 'problem'].includes(c.status);
const about = (c) => (bad(c) ? c.problem?.title ?? 'Not connected' : held(c));

/** Your connections, as the blocks of the logo. `onPoint` hears which one you're looking at. */
function Stack({ saved, onPoint }) {
  const shown = saved.slice(0, PLACES.length);
  const more = saved.length - shown.length;
  const place = ([left, top], i) => ({ left: `${left}%`, top: `${top}%`, '--late': `${i * 0.16}s` });
  return (
    <nav aria-label="Your connections" className={cn('stack', shown.length < 3 && 'stack-low')} onPointerLeave={() => onPoint(null)} onBlur={() => onPoint(null)}>
      {shown.map((c, i) => {
        const Icon = iconOf(c);
        return <a key={c.id} href={c.status === 'locked' ? '#/connections' : at('files', c.id)} aria-label={`Open ${c.name}`} title={c.name} className={cn('stack-block land', bad(c) && 'grayscale')} style={{ ...place(PLACES[i], i), background: COLORS[i] }} onPointerEnter={() => onPoint(c)} onFocus={() => onPoint(c)}><Icon aria-hidden="true" /><span>{c.name}</span></a>;
      })}
      {shown.length < PLACES.length && <button type="button" aria-label="Add a connection" className="stack-block stack-free" style={place(PLACES[shown.length], shown.length)} onClick={() => set({ adding: true })}><Plus aria-hidden="true" /><span>Add</span></button>}
      <div className="stack-tray display"><span aria-hidden="true">DevDrop</span>{more > 0 && <a href="#/connections"><small>{num(more)} more</small></a>}</div>
    </nav>
  );
}
/** The same blocks before anything is connected. Decoration only. */
const Blocks = () => <div aria-hidden="true" className="stack">{PLACES.map(([left, top], i) => <span key={i} className="stack-block land" style={{ left: `${left}%`, top: `${top}%`, '--late': `${i * 0.16}s`, background: COLORS[i] }} />)}<div className="stack-tray display">DevDrop</div></div>;

const LINE = 'flex min-h-12 w-full items-center gap-3 border-b px-6 py-1.5 text-left hover:bg-raised';
const Two = ({ first, second }) => <span className="min-w-0 flex-1"><span className="block truncate">{first}</span><span className="block truncate text-sm text-muted-foreground">{second}</span></span>;
const More = ({ to, children }) => <a href={`#/${to}`} className="hover:text-foreground">{children}</a>;

/** What was changed last, wherever it is. */
function Newest({ saved }) {
  const { files, waiting } = useNewest(saved, 18);
  const names = listed(waiting.map((c) => c.name));
  return (
    <Section title="Newest files" bare meta={files.length > 0 && waiting.length > 0 && <span className="flex items-center gap-2">Looking in {names}<Dots /></span>}>
      {files.length ? <ul className="rows grid grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] gap-3 p-6">{files.map(({ item, from }) => (
        <li key={`${from.id}/${item.path}`} className="min-w-0">
          <button type="button" title={item.path} onClick={() => openKept({ id: from.id, ...item })} className="grid w-full grid-cols-[minmax(0,1fr)] overflow-hidden rounded-md border text-left transition-[translate,border-color] duration-200 hover:-translate-y-0.5 hover:border-input hover:bg-raised">
            <Thumb id={from.id} item={item} cloud={isCloud(from)} className="aspect-4/3 w-full border-b" />
            <span className="px-3 py-2 text-sm"><Two first={item.name} second={saved.length > 1 ? from.name : when(item.modified)} /></span>
          </button>
        </li>))}</ul>
        : waiting.length ? <p role="status" className="flex items-center gap-3 p-6 text-muted-foreground">Looking in {names}<Dots /></p>
          : <Empty title="No files yet" text="Upload the first ones, and they're shown here." />}
    </Section>
  );
}

/** Things that were opened or starred, from every connection. Nothing is shown while there are none. */
function Kept({ title, items, most }) {
  const { saved } = useApp();
  const known = items.filter((one) => saved.some((c) => c.id === one.id)).slice(0, most);
  return known.length > 0 && (
    <Section title={title} bare>
      <ul className="rows">{known.map((one) => {
        const Icon = iconFor(one);
        const from = [saved.find((c) => c.id === one.id).name, parent(one.path)].filter(Boolean).join('/');
        return <li key={`${one.id}/${one.path}`}><button type="button" className={LINE} title={one.name} onClick={() => openKept(one)}><Icon className={cn('size-4 shrink-0', one.type === 'folder' ? 'text-to' : 'text-muted-foreground')} aria-hidden="true" /><Two first={one.name} second={from} /></button></li>;
      })}</ul>
    </Section>
  );
}

function Shared({ servers }) {
  const { list } = useShares(servers);
  const open = list?.filter((s) => stateOf(s) === 'open') ?? [];
  return open.length > 0 && (
    <Section title="Shared now" bare meta={<More to="shared">See all</More>}>
      <ul className="rows">{open.slice(0, 4).map((s) => <li key={s.key}><a href="#/shared" className={LINE} title={s.name}><Two first={s.name} second={s.expires ? `Until ${when(s.expires)}` : 'Doesn\'t end'} />{s.kind === 'page' && <span className="text-sm whitespace-nowrap text-muted-foreground">{s.opened ? `Opened ${plural(s.opened, 'time')}` : 'Not opened yet'}</span>}</a></li>)}</ul>
    </Section>
  );
}

/** How much is in each connection, and how much still fits where that's known. */
const Space = ({ saved }) => (
  <Section title="Space used" bare meta={<More to="connections">See all</More>}>
    <ul className="rows">{saved.slice(0, 6).map((c) => {
      const Icon = iconOf(c);
      const part = c.about?.limit ? Math.min(1, c.about.size / c.about.limit) : null;
      return <li key={c.id}><a href={bad(c) ? '#/connections' : at('files', c.id)} title={c.name} className={LINE}><Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" /><span className="min-w-0 flex-1"><Two first={c.name} second={about(c) || 'Not checked yet'} />{part !== null && !bad(c) && <span aria-hidden="true" className="mt-1 block h-1 bg-muted"><span className={cn('block h-full', part > 0.9 ? 'bg-warn' : 'bg-to')} style={{ width: `${Math.max(1, part * 100)}%` }} /></span>}</span></a></li>;
    })}</ul>
  </Section>
);

/** Puts files into the top folder of a connection. With more than one, it asks which. */
function UploadButton({ saved }) {
  const picker = useRef(null);
  const into = useRef(null);
  const works = saved.filter((c) => c.status === 'ok');
  const choose = (c) => { into.current = c; picker.current.click(); };
  const label = <><Upload aria-hidden="true" />Upload</>;
  return (
    <>
      <input ref={picker} type="file" multiple hidden aria-label="Files to upload" onChange={(e) => { const list = fromPicker(e.target.files); e.target.value = ''; upload(into.current.id, '', list).catch(showError); }} />
      {works.length > 1 ? <DropdownMenu><DropdownMenuTrigger asChild><Button variant="outline">{label}<ChevronDown aria-hidden="true" /></Button></DropdownMenuTrigger><DropdownMenuContent align="start"><MenuItems items={works.map((c) => ({ label: c.name, Icon: iconOf(c), run: () => choose(c) }))} /></DropdownMenuContent></DropdownMenu>
        : <Button variant="outline" disabled={!works.length} onClick={() => choose(works[0])}>{label}</Button>}
    </>
  );
}

export function HomePage() {
  const { saved } = useApp();
  const { starred, recent } = useKept();
  const wide = useWide(62);
  const [pointed, setPointed] = useState(null);
  const servers = saved.filter((c) => c.does?.shares);
  const now = pointed && saved.find((c) => c.id === pointed.id);
  return (
    <Screen>
      {/* The blocks are centred above the right part of the page. */}
      <header className={cn('grid shrink-0 items-center gap-8 overflow-clip border-b px-6 py-6', wide && 'grid-cols-[minmax(0,2.4fr)_minmax(0,1fr)] gap-x-[7.2rem]')}>
        <div className="grid justify-items-start gap-4">
          <h1 className="display text-[clamp(2rem,min(3.4vw,6vh),3.75rem)]">All your files,<br /><span className="text-to">in one window</span></h1>
          <p className="max-w-[62ch] text-muted-foreground">{now ? <><span className="font-medium text-foreground">{now.name}</span>, {[kindOf(now).name, about(now)].filter(Boolean).join(', ')}</> : saved.length ? 'Choose a block to open what\'s in it, or go on where you left off.' : 'Where do you keep your files? Choose one to begin. You can add more later.'}</p>
          {saved.length > 0 && <div className="flex flex-wrap gap-3"><Button onClick={() => go('files')}>Open your files</Button><UploadButton saved={saved} /><Button variant="outline" onClick={() => go('captures')}>Capture the screen</Button></div>}
        </div>
        {(wide || saved.length > 0) && <div className="stack-room justify-self-center">{saved.length ? <Stack saved={saved} onPoint={setPointed} /> : <Blocks />}</div>}
      </header>
      {saved.length ? (
        <Panes cols="2.4fr 1fr">
          <Newest saved={saved} />
          <div>
            <Kept title="Starred" items={[...starred].reverse()} most={5} />
            <Kept title="Opened lately" items={recent} most={5} />
            {servers.length > 0 && <Shared servers={servers} />}
            <Space saved={saved} />
          </div>
        </Panes>
      ) : <div className="p-6"><FirstSteps /></div>}
    </Screen>
  );
}
