import { Fragment, useState } from 'react';
import { ArrowUpRight, ChevronRight, Cloud, ChevronsDownUp, ChevronsUpDown, Ellipsis, FolderOpen, Laptop, Pencil, RefreshCw, Server, Trash2 } from 'lucide-react';
import { cn } from 'cn';
import { change, useSettings } from '@/lib/settings';
import { api, ask, at, check, loadSaved, showError, tell, useApp, visit } from '@/lib/store';
import { num, plural, size } from '@/lib/format';
import { isCloud, kindOf, webOf } from '@/lib/kinds';
import { Act, Note, Row, Segments } from '@/components/common/bits';
import { Dots, Stream } from '@/components/common/pixels';
import { copyItem, MenuItems, offer } from '@/components/common/right-click';
import { EditDialog, GroupDialog, SignInDialog } from '@/components/connections/dialogs';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';

/** Connections by group, as [name, list]. The ones without a group come first, under an empty name. */
export function byGroup(list) {
  const names = [...new Set(list.map((c) => c.group ?? ''))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  return names.map((name) => [name, list.filter((c) => (c.group ?? '') === name)]);
}

const STATUS = { ok: ['Connected', 'text-good', 'border-good bg-good'], problem: ['Not connected', 'text-destructive', 'border-destructive'], locked: ['Needs its token', 'text-warn', 'border-warn'], unknown: ['Not checked yet', 'text-muted-foreground', 'border-input'] };
/** How a connection is, as a small square. The words are always next to it. */
const Mark = ({ c, className }) => <span aria-hidden="true" className={cn('size-2 shrink-0 border', STATUS[c.status][2], className)} />;
const said = (c) => (c.status === 'locked' && isCloud(c) ? 'Needs a sign-in' : STATUS[c.status][0]);
const Status = ({ c, className }) => <span className={cn('text-sm', STATUS[c.status][1], className)}>{said(c)}</span>;
const short = (c) => (isCloud(c) ? `${kindOf(c).name}${c.account === c.name ? '' : `, ${c.account}`}` : c.address.replace(/^https?:\/\//, ''));
export const iconOf = (c) => (isCloud(c) ? Cloud : /^http:/.test(c.address) ? Laptop : Server);
const held = (c) => c.about && (isCloud(c) ? `${size(c.about.size)}${c.about.limit ? ` of ${size(c.about.limit)}` : ''}` : `${plural(c.about.files, 'file')}, ${size(c.about.size)}`);

/** What can be done with a connection. */
const itemsFor = (c, on) => [
  { label: 'Open its files', Icon: FolderOpen, run: () => visit(at('files', c.id)) },
  { label: 'Check again', Icon: RefreshCw, run: () => on.check(c) },
  { label: isCloud(c) ? `Open ${kindOf(c).name} in the browser` : 'Open its web page', Icon: ArrowUpRight, run: () => window.open(webOf(c)) },
  isCloud(c) ? copyItem('Copy account', c.account, 'Account copied') : copyItem('Copy address', c.address, 'Address copied'),
  { label: 'Edit', Icon: Pencil, run: () => on.edit(c) },
  null, { label: 'Remove', Icon: Trash2, danger: true, run: () => on.remove(c) },
];
const rightClick = (c, on) => offer(() => itemsFor(c, on));
const More = ({ c, on, className }) => (
  <DropdownMenu>
    <DropdownMenuTrigger asChild><Button size="icon" variant="ghost" className={className} aria-label={`More for ${c.name}`} title="More"><Ellipsis aria-hidden="true" /></Button></DropdownMenuTrigger>
    <DropdownMenuContent align="end"><MenuItems items={itemsFor(c, on)} /></DropdownMenuContent>
  </DropdownMenu>
);
/** Fixing a connection comes first when there's something to fix. */
const Main = ({ c, on, variant = 'outline' }) => (c.status === 'locked'
  ? isCloud(c) ? <Button size="sm" variant={variant} aria-label={`Sign in to ${c.name}`} onClick={() => on.signIn(c)}>Sign in</Button>
    : <Button size="sm" variant={variant} aria-label={`Type the token of ${c.name}`} onClick={() => on.edit(c)}>Type token</Button>
  : c.status === 'problem' ? <Act size="sm" variant={variant} busy="Checking…" aria-label={`Check ${c.name}`} onError={showError} onAct={() => on.check(c)}>Check</Act>
    : <Button asChild size="sm" variant={variant}><a href={at('files', c.id)} aria-label={`Files of ${c.name}`}>Files</a></Button>);

function Rows({ list, on }) {
  return (
    <ul className="border">{list.map((c) => (
      <li key={c.id} onContextMenu={rightClick(c, on)} className="@container relative border-t bg-background first:border-t-0 hover:bg-raised">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5 pr-2 pl-4">
          <Mark c={c} />
          <div className="grid min-w-0 flex-1 basis-40 items-center gap-x-6 @3xl:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_minmax(0,1fr)]">
            <p className="font-semibold break-words">{c.name}</p><p className="text-sm wrap-anywhere text-muted-foreground">{short(c)}</p><p className="text-sm text-muted-foreground tabular-nums">{held(c)}</p>
          </div>
          <Status c={c} className="@3xl:w-32" />
          <div className="flex items-center gap-1"><Main c={c} on={on} /><More c={c} on={on} /></div>
        </div>
        {c.problem && <p className="px-4 pb-3 pl-10 text-sm"><strong>{c.problem.title}.</strong> <span className="text-muted-foreground">{c.problem.detail} {c.problem.fix}</span></p>}
        {c.busy && <Stream />}
      </li>))}</ul>
  );
}

function Tiles({ list, on }) {
  return (
    <ul className="cells" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 17rem), 1fr))' }}>{list.map((c) => {
      const Kind = iconOf(c);
      return (
        <li key={c.id} onContextMenu={rightClick(c, on)} className="relative grid grid-rows-[auto_1fr_auto] gap-5 bg-background p-4 hover:bg-raised" style={c.status === 'ok' ? { '--mark': 'inset 0 2px 0 var(--good)' } : undefined}>
          <div className="flex items-start justify-between"><Kind className="mt-1 size-5 text-muted-foreground" aria-hidden="true" /><More c={c} on={on} className="-mt-2 -mr-2" /></div>
          <div><h3 className="text-lg font-semibold break-words">{c.name}</h3><p className="text-sm wrap-anywhere text-muted-foreground">{short(c)}</p>{c.problem && <p className="mt-2 text-sm">{c.problem.title}</p>}</div>
          <div className="flex min-h-6 items-center justify-between gap-3">{c.busy ? <span className="flex items-center gap-2 text-sm"><Dots />Checking…</span> : <Status c={c} />}<span className="text-sm text-muted-foreground tabular-nums">{held(c)}</span></div>
          {c.busy && <Stream />}
        </li>);
    })}</ul>
  );
}

const Fact = ({ name, children }) => <div className="grid gap-x-6 border-t py-2.5 first:border-t-0 @md:grid-cols-[9rem_minmax(0,1fr)]"><dt className="text-muted-foreground">{name}</dt><dd className="wrap-anywhere">{children}</dd></div>;
function About({ c, on }) {
  const Kind = iconOf(c);
  return (
    <section aria-label={`About ${c.name}`} onContextMenu={rightClick(c, on)} className="@container relative grid content-start gap-5 p-5">
      <div className="flex items-start gap-4"><Kind className="mt-1.5 size-5 shrink-0 text-muted-foreground" aria-hidden="true" /><div className="min-w-0"><h3 className="display text-2xl break-words">{c.name}</h3><p className="mt-1.5 flex items-center gap-2"><Mark c={c} /><Status c={c} /></p></div></div>
      {c.problem && <Note kind="warn" title={c.problem.title} detail={c.problem.detail} fix={c.problem.fix} />}
      <dl className="border-y">
        {isCloud(c) ? <Fact name="Account">{c.account}</Fact> : <Fact name="Address">{c.address}</Fact>}
        {c.about && isCloud(c) && <Fact name="Space used">{held(c)}</Fact>}
        {c.about && !isCloud(c) && <><Fact name="Files">{num(c.about.files)}</Fact><Fact name="Space used">{size(c.about.size)}</Fact>{c.about.largest && <Fact name="Largest upload">{size(c.about.largest)}</Fact>}</>}
        <Fact name={isCloud(c) ? 'Sign-in' : 'Token'}>{c.status === 'locked' ? (isCloud(c) ? 'Has to be done again' : 'Has to be typed again') : 'Encrypted on this computer'}</Fact>
        <Fact name="Group">{c.group || 'None'}</Fact>
        <Fact name="Last checked">{c.at ? new Date(c.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : 'Not yet'}</Fact>
      </dl>
      <Row className="gap-2">
        <Main c={c} on={on} variant="default" />
        <Button size="sm" variant="outline" aria-label={`Edit ${c.name}`} onClick={() => on.edit(c)}>Edit</Button>
        <Button asChild size="sm" variant="outline"><a href={webOf(c)} target="_blank" rel="noreferrer">Web page<ArrowUpRight aria-hidden="true" /></a></Button>
        <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" aria-label={`Remove ${c.name}`} onClick={() => on.remove(c)}>Remove</Button>
      </Row>
      {c.busy && <Stream />}
    </section>
  );
}

/** The connections on the left, and everything about the chosen one on the right. */
function Details({ items, on }) {
  const [id, setId] = useState(null);
  const chosen = items.find((c) => c.id === id) ?? items[0];
  return (
    <div className="@container"><div className="grid border @3xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <div className="min-w-0 border-b @3xl:border-r @3xl:border-b-0">
        <Groups items={items} on={on} tight>{(list) => <ul>{list.map((c) => (
          <li key={c.id} onContextMenu={rightClick(c, on)} className="border-t first:border-t-0"><button type="button" aria-current={c.id === chosen.id || undefined} className={cn('flex min-h-(--control) w-full items-center gap-3 px-4 py-2 text-left', c.id === chosen.id ? 'bg-accent' : 'hover:bg-raised')} onClick={() => setId(c.id)}>
            <Mark c={c} /><span className="min-w-0 flex-1 font-medium break-words">{c.name}</span><span className="sr-only">{said(c)}</span><ChevronRight className={cn('size-4 shrink-0 text-muted-foreground', c.id !== chosen.id && 'invisible')} aria-hidden="true" />
          </button></li>))}</ul>}</Groups>
      </div>
      {/* Stays in view next to a long list. */}
      <div className="min-w-0 self-start @3xl:sticky @3xl:top-13"><About key={chosen.id} c={chosen} on={on} /></div>
    </div></div>
  );
}

/** The connections without a group first, then each group under its name. `children` draws a list of them. */
function Groups({ items, on, tight, children }) {
  const { closed } = useSettings();
  return (
    <div className={tight ? 'grid' : 'grid gap-5'}>
      {byGroup(items).map(([name, list]) => {
        if (!name) return <Fragment key="">{children(list)}</Fragment>;
        const open = !closed.includes(name);
        const toggle = () => change({ closed: open ? [...closed, name] : closed.filter((n) => n !== name) });
        const wrong = list.filter((c) => c.problem).length;
        return (
          <section key={name} aria-label={name} className={cn('grid min-w-0', tight ? 'border-t first:border-t-0' : 'gap-2')}>
            <div onContextMenu={offer(() => [{ label: open ? 'Fold up' : 'Unfold', Icon: open ? ChevronsDownUp : ChevronsUpDown, run: toggle }, { label: 'Rename group', Icon: Pencil, run: () => on.renameGroup(name) }])} className={cn('flex items-center justify-between gap-2', tight && 'min-h-9 bg-raised pl-2', tight && open && 'border-b')}>
              <h3 className="min-w-0"><button type="button" aria-expanded={open} className="flex min-h-9 items-center gap-2 text-left" onClick={toggle}>
                <ChevronRight className={cn('size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')} aria-hidden="true" /><span className="font-semibold break-words">{name}</span><span className="shrink-0 text-sm text-muted-foreground">{list.length}{!open && wrong > 0 && `, ${wrong} not connected`}</span>
              </button></h3>
              <Button size="icon" variant="ghost" className="size-9" aria-label={`Rename the group ${name}`} title="Rename group" onClick={() => on.renameGroup(name)}><Pencil aria-hidden="true" /></Button>
            </div>
            {open && children(list)}
          </section>);
      })}
    </div>
  );
}

const LAYOUTS = [['rows', 'Rows'], ['tiles', 'Tiles'], ['details', 'Details']];
/** Which of the three ways the page shows its connections. */
export const LayoutSwitch = () => <Segments label="Show as" value={useSettings().connections} onChange={(connections) => change({ connections })} options={LAYOUTS} />;

export function ConnectionList() {
  const { saved } = useApp();
  const { connections: layout } = useSettings();
  const [editing, setEditing] = useState(null);
  const [group, setGroup] = useState(null);
  const [signing, setSigning] = useState(null);
  const on = {
    check: (c) => check(c.id), edit: setEditing, signIn: setSigning, renameGroup: setGroup,
    remove: (c) => ask(`Remove ${c.name} from the list?`, isCloud(c) ? `Its sign-in is deleted from this computer. The files stay in ${kindOf(c).name}. ${c.kind === 'google' ? 'Google also ends the access of DevDrop on your other computers, so sign in there again if you use it there.' : 'To end the access at Microsoft too, remove DevDrop on the privacy page of your account.'}` : 'Its name, address and token are removed from this computer. The server and the files on it aren\'t touched.', 'Remove', async () => { await api('connections/remove', { id: c.id }); await loadSaved(); tell('Connection removed'); }, true),
  };
  const Layout = layout === 'tiles' ? Tiles : Rows;
  return (
    <>
      {layout === 'details' ? <Details items={saved} on={on} /> : <Groups items={saved} on={on}>{(some) => <Layout list={some} on={on} />}</Groups>}
      {editing && <EditDialog entry={editing} onClose={() => setEditing(null)} />}
      {signing && <SignInDialog entry={signing} onClose={() => setSigning(null)} />}
      {group && <GroupDialog group={group} onClose={() => setGroup(null)} />}
    </>
  );
}
