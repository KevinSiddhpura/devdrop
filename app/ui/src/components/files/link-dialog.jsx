// Who can open a file with its link: everybody who has it, only for a while or with a password, or nobody.
import { useState } from 'react';
import { Dices } from 'lucide-react';
import { aboutLink, changeLink, endOf, ENDS, makePassword } from '@/lib/links';
import { Field, Segments } from '@/components/common/bits';
import { FormDialog } from '@/components/connections/dialogs';
import { Button } from '@/components/ui/button';

const WHO = [['all', 'Anybody'], ['some', 'With a limit'], ['none', 'Nobody']];
export function LinkDialog({ id, item, onClose }) {
  const { limit } = item;
  const [who, setWho] = useState(limit?.off && !limit.shared ? 'none' : limit ? 'some' : 'all');
  const [ends, setEnds] = useState(limit?.expires ? 'kept' : limit && !limit.off ? 'never' : '7');
  const [locked, setLocked] = useState(limit?.password ? 'kept' : 'no');
  const [password, setPassword] = useState('');
  const had = limit && !limit.off;
  const save = () => {
    if (who === 'all') return changeLink(id, item.path, null);
    if (who === 'none') return changeLink(id, item.path, { off: true });
    return changeLink(id, item.path, { ...(ends !== 'kept' && { expires: endOf(ends) }), ...(locked !== 'kept' && { password: locked === 'yes' ? password : null }) });
  };
  const useless = who === 'some' && ends === 'never' && locked === 'no';
  const about = { all: 'Everybody who gets the link can open the file, as long as it\'s there.', some: 'The file gets a link of its own. The usual link doesn\'t work meanwhile.', none: limit?.shared ? 'No link works, and it\'s left out of folders you share.' : 'No link works. Only you can open it, in DevDrop.' }[who];
  return (
    <FormDialog title={`Link to ${item.name}`} about={`Now: ${aboutLink(limit)}.`} yes={who === 'none' ? 'Turn the link off' : 'Save and copy link'} ready={!useless && !(who === 'some' && locked === 'yes' && !password) && !(who === 'some' && ends === 'kept' && limit?.ended)} onSave={save} onClose={onClose}>
      <div className="grid gap-2"><p className="font-medium">Who can open it?</p><Segments label="Who can open it?" value={who} onChange={setWho} options={limit?.shared ? WHO.slice(1) : WHO} /><p className="text-sm text-muted-foreground">{about}</p></div>
      {who === 'some' && <>
        <div className="grid gap-2"><p className="font-medium">When does the link end?</p><Segments label="When does the link end?" value={ends} onChange={setEnds} options={[...(limit?.expires && !limit.ended ? [['kept', 'As now']] : []), ...ENDS]} /></div>
        <div className="grid gap-2"><p className="font-medium">Does it need a password?</p><Segments label="Does it need a password?" value={locked} onChange={setLocked} options={[...(limit?.password ? [['kept', 'The same']] : []), ['no', 'No'], ['yes', limit?.password ? 'A new one' : 'Yes']]} /></div>
        {locked === 'yes' && <div className="flex items-start gap-2"><Field label="Password" className="flex-1" maxLength={200} hint="Send it in another message than the link. DevDrop can't show it again later." value={password} onChange={(e) => setPassword(e.target.value)} /><Button type="button" variant="outline" className="mt-8" onClick={() => setPassword(makePassword())}><Dices aria-hidden="true" />Make one up</Button></div>}
        {useless && <p className="text-sm text-warn">Choose an end or a password, or choose Anybody.</p>}
        {had && <p className="text-sm text-muted-foreground">The link you gave away stays the same. To make it useless, choose Nobody first.</p>}
      </>}
    </FormDialog>
  );
}
