import { useState } from 'react';
import { Plus } from 'lucide-react';
import { cn } from 'cn';
import { at, go, set, useApp } from '@/lib/store';
import { parent } from '@/lib/files';
import { num, plural, when } from '@/lib/format';
import { openKept, useKept } from '@/lib/kept';
import { iconOf, kindOf } from '@/lib/kinds';
import { stateOf, useShares } from '@/lib/shares';
import { Dots } from '@/components/common/pixels';
import { Panes, Screen, Section, useWide } from '@/components/common/bits';
import { FirstSteps } from '@/components/connections/dialogs';
import { held } from '@/components/connections/list';
import { iconFor } from '@/components/files/items';
import { Button } from '@/components/ui/button';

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
const More = ({ to, children }) => <a href={`#/${to}`} className="hover:text-foreground">{children}</a>;
const Nothing = ({ children }) => <p className="px-6 py-5 text-muted-foreground">{children}</p>;

/** Things that were opened or starred, from every connection. */
function Kept({ title, items, nothing }) {
  const { saved } = useApp();
  const known = items.filter((one) => saved.some((c) => c.id === one.id)).slice(0, 8);
  return (
    <Section title={title} bare>
      {known.length ? <ul className="rows">{known.map((one) => {
        const Icon = iconFor(one);
        const from = [saved.find((c) => c.id === one.id).name, parent(one.path)].filter(Boolean).join('/');
        return <li key={`${one.id}/${one.path}`}><button type="button" className={LINE} title={one.name} onClick={() => openKept(one)}><Icon className={cn('size-4 shrink-0', one.type === 'folder' ? 'text-to' : 'text-muted-foreground')} aria-hidden="true" /><span className="min-w-0"><span className="block truncate">{one.name}</span><span className="block truncate text-sm text-muted-foreground">{from}</span></span></button></li>;
      })}</ul> : <Nothing>{nothing}</Nothing>}
    </Section>
  );
}

function Shared({ servers }) {
  const { list } = useShares(servers);
  const open = list?.filter((s) => stateOf(s) === 'open') ?? [];
  return (
    <Section title="Shared now" bare meta={open.length > 0 && <More to="shared">All of it</More>}>
      {!list ? <div className="p-6"><Dots /></div> : open.length ? <ul className="rows">{open.slice(0, 8).map((s) => (
        <li key={s.key}><a href="#/shared" className={LINE} title={s.name}><span className="min-w-0 flex-1"><span className="block truncate">{s.name}</span><span className="block truncate text-sm text-muted-foreground">{s.expires ? `Until ${when(s.expires)}` : 'Doesn\'t end'}</span></span>{s.kind === 'page' && <span className="text-sm whitespace-nowrap text-muted-foreground">{s.opened ? `Opened ${plural(s.opened, 'time')}` : 'Not opened yet'}</span>}</a></li>))}</ul>
        : <Nothing>In Files, tick something and choose Share. It's sent as one link.</Nothing>}
    </Section>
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
      <header className={cn('grid shrink-0 items-center gap-8 overflow-clip border-b px-6', wide ? 'grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] py-7' : 'py-8')}>
        <div className="grid justify-items-start gap-5">
          <h1 className="display text-[clamp(2.4rem,min(4.6vw,8vh),5rem)]">All your files,<br /><span className="text-to">in one window</span></h1>
          <p className="min-h-[2lh] max-w-[52ch] text-lg text-muted-foreground">{now ? <><span className="font-medium text-foreground">{now.name}</span><br />{[kindOf(now).name, about(now)].filter(Boolean).join(', ')}</> : saved.length ? 'Choose a block to open what\'s in it, or go on where you left off.' : 'Where do you keep your files? Choose one to begin. You can add more later.'}</p>
          {saved.length > 0 && <div className="flex flex-wrap gap-3"><Button onClick={() => go('files')}>Open your files</Button><Button variant="outline" onClick={() => go('captures')}>Capture the screen</Button></div>}
        </div>
        {(wide || saved.length > 0) && <div className="stack-room justify-self-center">{saved.length ? <Stack saved={saved} onPoint={setPointed} /> : <Blocks />}</div>}
      </header>
      {saved.length ? (
        <Panes cols={servers.length ? '1fr 1fr 1fr' : '1fr 1fr'}>
          <Kept title="Opened lately" items={recent} nothing="Files that you open are listed here." />
          <Kept title="Starred" items={[...starred].reverse()} nothing="Right-click something in Files and choose Star to keep it here." />
          {servers.length > 0 && <Shared servers={servers} />}
        </Panes>
      ) : <div className="p-6"><FirstSteps /></div>}
    </Screen>
  );
}
