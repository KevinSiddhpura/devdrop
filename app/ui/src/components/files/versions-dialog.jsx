// The older versions of a file: look at one, download it, or go back to it.
import { useEffect, useState } from 'react';
import { Download, Eye } from 'lucide-react';
import { api, showError, tell } from '@/lib/store';
import { download, opensIn, touch } from '@/lib/files';
import { plural, size } from '@/lib/format';
import { Act, ErrorNote, Row } from '@/components/common/bits';
import { Dots } from '@/components/common/pixels';
import { Preview } from '@/components/files/preview';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';

const at = (when) => new Date(when).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
/** The name with the time of the version in it, so that it's clear which one was downloaded. */
function named(name, when) {
  const two = (n) => String(n).padStart(2, '0');
  const d = new Date(when), dot = name.lastIndexOf('.');
  const [stem, end] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
  return `${stem} (${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}.${two(d.getMinutes())})${end}`;
}

export function VersionsDialog({ id, item, onClose }) {
  const [found, setFound] = useState(null);
  const [error, setError] = useState(null);
  const [looking, setLooking] = useState(null);
  useEffect(() => { api('files/versions', { id, path: item.path }).then(setFound, setError); }, []);
  const old = (v) => ({ ...item, bytes: v.bytes, old: v.id });
  const seen = (v) => ['video', 'audio', null].includes(opensIn(old(v))) === false;
  const back = async (v) => { await api('files/use-version', { id, path: item.path, old: v.id }); touch(); tell('The older version is back. The one before it is kept too'); onClose(); };
  const days = found?.days;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle className="break-words">Older versions of {item.name}</DialogTitle><DialogDescription>{days ? `When a file is saved again or replaced, the one before is kept for ${plural(days, 'day')}.` : days === 0 ? 'This server deletes everything for good right away. Set TRASH_DAYS in its .env file to change that.' : 'When a file is saved again or replaced, the one before is kept.'}</DialogDescription></DialogHeader>
        {error ? <ErrorNote error={error} /> : !found ? <Dots /> : !found.items.length ? <p>There are none yet.</p> : (
          <ul className="max-h-[50vh] overflow-y-auto border">{found.items.map((v) => (
            <li key={v.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t px-4 py-2 first:border-t-0">
              <div className="min-w-0 flex-1 basis-44"><p>{at(v.modified)}</p><p className="text-sm text-muted-foreground">{size(v.bytes)}</p></div>
              {seen(v) && <Button size="icon" variant="ghost" className="size-9" aria-label={`Look at the one from ${at(v.modified)}`} title="Preview" onClick={() => setLooking(old(v))}><Eye aria-hidden="true" /></Button>}
              <Button size="icon" variant="ghost" className="size-9" aria-label={`Download the one from ${at(v.modified)}`} title="Download" onClick={() => download(id, [{ ...old(v), saveAs: named(item.name, v.modified) }]).catch(showError)}><Download aria-hidden="true" /></Button>
              <Act size="sm" variant="outline" aria-label={`Go back to the one from ${at(v.modified)}`} onError={setError} onAct={() => back(v)}>Go back to this</Act>
            </li>))}</ul>
        )}
        <Row className="justify-end"><Button variant="outline" onClick={onClose}>Close</Button></Row>
        {looking && <Preview id={id} items={[looking]} first={looking} onClose={() => setLooking(null)} />}
      </DialogContent>
    </Dialog>
  );
}
