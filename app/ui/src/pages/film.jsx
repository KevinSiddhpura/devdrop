// A recording of the screen that isn't sent yet: look at it, then send it as a film or as a GIF.
import { useEffect, useRef, useState } from 'react';
import { Clapperboard, Download, Send, Trash2 } from 'lucide-react';
import { api, ask, showError, visit } from '@/lib/store';
import { finished, sendCapture } from '@/lib/captures';
import { size } from '@/lib/format';
import { Act, ErrorNote, Section } from '@/components/common/bits';
import { Dots } from '@/components/common/pixels';
import { PlaceDialog } from '@/components/files/dialogs';
import { Media } from '@/components/files/view';
import { Button } from '@/components/ui/button';

export function Film({ id: key }) {
  const [url, setUrl] = useState(null);
  const [error, setError] = useState(null);
  const [long, setLong] = useState(0);
  const [gif, setGif] = useState(null); // { done } while it's made, then { url, blob }.
  const [choosing, setChoosing] = useState(false);
  const making = useRef(null);
  useEffect(() => { let mine = true; api('captures/play', { key }).then((r) => mine && setUrl(r.url), (e) => mine && setError(e)); return () => { mine = false; making.current?.abort(); }; }, [key]);
  useEffect(() => () => { if (gif?.url) URL.revokeObjectURL(gif.url); }, [gif?.url]);
  const make = async () => {
    const { makeGif } = await import('@/lib/gif');
    const stop = making.current = new AbortController();
    setGif({ done: 0 });
    try { const blob = await makeGif(url, { stop: stop.signal, onProgress: (done) => setGif({ done }) }); setGif({ blob, url: URL.createObjectURL(blob) }); } catch (e) { setGif(null); if (!stop.signal.aborted) showError({ title: 'The GIF couldn\'t be made', detail: e.message, fix: 'Send it as a video instead.' }); }
  };
  const deliver = async () => finished(await sendCapture(gif?.blob ?? null, key, gif?.blob ? 'gif' : 'film'));
  const send = async () => { if ((await api('captures')).id) await deliver(); else setChoosing(true); };
  const save = () => Object.assign(document.createElement('a'), { href: gif?.url ?? url, download: gif?.url ? 'Recording.gif' : 'Recording.mp4' }).click();
  const discard = () => ask('Delete this recording?', 'It wasn\'t sent, so it\'s gone for good.', 'Delete', async () => { await api('captures/discard', { key }).catch(showError); visit('#/captures'); }, true);
  if (error) return <Section title="Recording"><ErrorNote error={error} /><div><Button variant="outline" onClick={() => visit('#/captures')}>Go to your captures</Button></div></Section>;
  const busy = gif && !gif.blob;
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b px-6 py-2">
        <h1 className="text-lg font-semibold">Recording</h1>
        <p className="text-sm text-muted-foreground" role="status">{busy ? `Making a GIF… ${Math.round(gif.done * 100)}%` : gif ? `GIF, ${size(gif.blob.size)}` : long > 60 ? 'A GIF takes the first minute' : ''}</p>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button size="icon" variant="ghost" className="text-destructive hover:text-destructive" aria-label="Delete" title="Delete" onClick={discard}><Trash2 aria-hidden="true" /></Button>
          <Button size="icon" variant="ghost" aria-label="Save on this computer" title="Save on this computer" disabled={!url || busy} onClick={save}><Download aria-hidden="true" /></Button>
          {busy ? <Button size="sm" variant="outline" onClick={() => making.current.abort()}>Cancel</Button> : gif ? <Button size="sm" variant="outline" onClick={() => setGif(null)}>Back to the video</Button> : <Button size="sm" variant="outline" disabled={!long} onClick={make}><Clapperboard aria-hidden="true" />Make a GIF</Button>}
          <Act size="sm" busy="Sending…" disabled={!url || busy} onError={showError} onAct={send}><Send aria-hidden="true" />{gif?.blob ? 'Send GIF and copy link' : 'Send and copy link'}</Act>
        </div>
      </div>
      <div className="relative grid min-h-60 flex-1 place-items-center overflow-hidden bg-muted p-6">
        {!url ? <Dots /> : gif?.url ? <img src={gif.url} alt="Your recording as a GIF" className="max-h-full max-w-full object-contain" /> : <Media kind="video" src={url} aria-label="Your recording" className="max-h-full min-h-0 max-w-full object-contain" onLoadedMetadata={(e) => setLong(e.currentTarget.duration)} onError={() => setError({ title: 'This recording can\'t be played', detail: 'It may have been cut off.', fix: 'Record it again.' })} />}
      </div>
      {choosing && <PlaceDialog title="Where do captures go?" yes="Send there" folder="Screenshots" onClose={() => setChoosing(false)} onChoose={async (id, folder) => { await api('captures/change', { id, folder }); await deliver(); }} />}
    </>
  );
}
