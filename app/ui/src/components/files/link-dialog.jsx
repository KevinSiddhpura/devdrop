// Sharing one file: its link, and who can open it. That's everybody who has the link, only for a while or with a password, or nobody.
import { useRef, useState } from 'react';
import { aboutLink, changeLink, endOf, isEnding, makePassword } from '@/lib/links';
import { Segments } from '@/components/common/bits';
import { FormDialog } from '@/components/connections/dialogs';
import { DialogColumns } from '@/components/ui/dialog';
import { Done, Ending, knowsEndings, Limits, LinkLine, PasswordLine } from '@/components/files/share-dialog';

const WHO = [['all', 'Anybody'], ['some', 'With a limit'], ['none', 'Nobody']];
export function LinkDialog({ id, item, onClose }) {
  const { limit } = item;
  const first = limit?.off && !limit.shared ? 'none' : limit ? 'some' : 'all';
  const [who, setWho] = useState(first);
  const [ends, setEnds] = useState(limit?.expires ? 'kept' : limit && !limit.off ? 'never' : '7');
  const [locked, setLocked] = useState(limit?.password ? 'kept' : 'no');
  const [password, setPassword] = useState(makePassword);
  const own = limit?.address ?? '';
  const [ending, setEnding] = useState(own);
  const [made, setMade] = useState(null);
  const done = useRef(false);
  const had = limit && !limit.off;
  const save = async () => {
    if (who === 'all') { await changeLink(id, item.path, null); return; }
    if (who === 'none') { await changeLink(id, item.path, { off: true }); return; }
    const next = await changeLink(id, item.path, { ...(ends !== 'kept' && { expires: endOf(ends) }), ...(locked !== 'kept' && { password: locked === 'yes' ? password : null }), ...(ending !== own && { address: ending || null }) });
    if (locked !== 'yes') return;
    done.current = true; // The link and the password come next.
    setMade(next);
  };
  if (made) return <Done share={{ name: item.name, url: made.url, ...made.limit }} password={password} onClose={onClose} />;
  const same = who === first && (who !== 'some' || (had && ends === (limit.expires ? 'kept' : 'never') && locked === (limit.password ? 'kept' : 'no') && ending === own));
  const useless = who === 'some' && ends === 'never' && locked === 'no' && !ending;
  const about = { all: 'Everybody who gets the link, as long as the file is there.', some: 'The file gets a link of its own, and DevDrop counts how often it\'s opened. The usual link doesn\'t work meanwhile.', none: limit?.shared ? 'No link works, and it\'s left out of folders you share.' : 'No link works. Only you can open it, in DevDrop.' }[who];
  return (
    <FormDialog size="lg" title={`Share ${item.name}`} about={`${aboutLink(limit)}.`} yes={who === 'none' ? 'Turn the link off' : 'Save and copy link'} ready={!same && !useless && !(who === 'some' && !isEnding(ending)) && !(who === 'some' && locked === 'yes' && !password) && !(who === 'some' && ends === 'kept' && limit?.ended)} onSave={save} onClose={() => { if (!done.current) onClose(); }}>
      {item.url && <LinkLine name={item.name} url={item.url} limit={limit} />}
      <DialogColumns className={who === 'some' ? undefined : '@3xl:grid-cols-1'}><div>
        {item.url && limit?.password && <PasswordLine id={id} limit={{ ...limit, url: item.url }} />}
        <div className="grid gap-2"><p className="font-medium">Who can open it?</p><Segments label="Who can open it?" value={who} onChange={setWho} options={limit?.shared || limit?.hidden ? WHO.slice(1) : WHO} /><p className="text-sm text-muted-foreground">{about}</p></div>
        {who === 'some' && knowsEndings(id) && <Ending {...{ had: own, ending, setEnding }} url={had && item.url} open={locked === 'no'} />}
        {who === 'some' && had && ending === own && <p className="text-sm text-muted-foreground">The link you gave away stays the same. To make it useless, choose Nobody first.</p>}
      </div>{who === 'some' && <div>
        <Limits had={limit} {...{ ends, setEnds, locked, setLocked, password, setPassword }} />
        {useless && <p className="text-sm text-warn">Choose an end, a password{knowsEndings(id) && ', an ending of your own'} or Anybody.</p>}
      </div>}</DialogColumns>
    </FormDialog>
  );
}
