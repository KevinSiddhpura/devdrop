// Looking at pictures, films and music.
import { useEffect, useRef, useState } from 'react';
import { Maximize, ScanText, ZoomIn, ZoomOut } from 'lucide-react';
import { api } from '@/lib/store';
import { pictureType } from '@/lib/files';
import { above, inField } from '@/lib/keys';
import { cn } from 'cn';
import { ErrorNote } from '@/components/common/bits';
import { Dots } from '@/components/common/pixels';
import { TextDialog } from '@/components/files/text-dialog';
import { Button } from '@/components/ui/button';

export const Tool = ({ label, Icon, ...props }) => <Button size="icon" variant="ghost" className="size-9" aria-label={label} title={label} {...props}><Icon aria-hidden="true" /></Button>;

const [LEAST, MOST] = [0.05, 16];
export function Picture({ name, bytes }) {
  const [url, setUrl] = useState(null);
  const [bad, setBad] = useState(false);
  const [zoom, setZoom] = useState(null); // null fits it into the window.
  const [own, setOwn] = useState(null);
  const [reading, setReading] = useState(false);
  const img = useRef(null);
  const box = useRef(null);
  useEffect(() => { const made = URL.createObjectURL(new Blob([bytes], { type: pictureType(name) })); setUrl(made); return () => URL.revokeObjectURL(made); }, [bytes]);
  const by = (times) => setZoom((old) => Math.min(MOST, Math.max(LEAST, (old ?? img.current.clientWidth / img.current.naturalWidth) * times)));
  useEffect(() => {
    const turn = (e) => { if (!e.ctrlKey || !img.current) return; e.preventDefault(); by(e.deltaY < 0 ? 1.15 : 1 / 1.15); };
    box.current.addEventListener('wheel', turn, { passive: false });
    return () => box.current?.removeEventListener('wheel', turn);
  }, []);
  if (bad) return <div ref={box} className="p-6"><p>This picture can't be shown. It may be damaged.</p></div>;
  return (
    <>
      <div className="flex min-h-11 items-center gap-1 border-b px-6 text-sm">
        <span className="mr-auto text-muted-foreground tabular-nums">{own && own[0] > 0 && `${own[0]} × ${own[1]}`}</span>
        <Tool label="Zoom out" Icon={ZoomOut} onClick={() => by(0.8)} /><span className="w-14 text-center tabular-nums">{zoom ? `${Math.round(zoom * 100)}%` : 'Fits'}</span><Tool label="Zoom in" Icon={ZoomIn} onClick={() => by(1.25)} /><Tool label="Fit into the window" Icon={Maximize} onClick={() => setZoom(null)} />
        <Tool label="Copy the text in this picture" Icon={ScanText} disabled={!own?.[0]} onClick={() => setReading(true)} />
      </div>
      {reading && <TextDialog picture={async () => createImageBitmap(img.current)} onClose={() => setReading(false)} />}
      <div ref={box} className={cn('grid min-h-60 flex-1 overflow-auto bg-sunken', !zoom && 'grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] p-6')}>
        {url && <img ref={img} src={url} alt={name} draggable={false} className={cn('m-auto', zoom ? 'max-w-none' : 'max-h-full max-w-full object-contain')} style={zoom && own ? { width: own[0] * zoom } : undefined}
          onLoad={(e) => setOwn([e.currentTarget.naturalWidth, e.currentTarget.naturalHeight])} onDoubleClick={() => setZoom(zoom ? null : 1)} onError={() => setBad(true)} />}
      </div>
    </>
  );
}

const SKIP = 5; // Seconds.
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
/** A film or a sound that the keys work on, wherever the focus is: the arrows skip and change the volume, and Space stops it for a moment. */
export function Media({ kind: Kind, ...props }) {
  const media = useRef(null);
  const [said, setSaid] = useState(null); // What a key just did, for a moment.
  useEffect(() => {
    let timer;
    const say = (text) => { clearTimeout(timer); setSaid(text); timer = setTimeout(() => setSaid(null), 900); };
    const press = (e) => {
      const el = media.current;
      const top = above();
      if (!el || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || inField(e.target) || (top && !top.contains(el))) return;
      // A film that was recorded in a browser may not say how long it is.
      const end = Number.isFinite(el.duration) ? el.duration : el.seekable.length ? el.seekable.end(el.seekable.length - 1) : 0;
      const skip = (by) => { if (!end) return; el.currentTime = Math.min(end, Math.max(0, el.currentTime + by)); say(`${by < 0 ? '−' : '+'}${SKIP} s, ${clock(el.currentTime)}`); };
      const louder = (by) => { el.muted = false; el.volume = Math.min(1, Math.max(0, Math.round((el.volume + by) * 10) / 10)); say(`Volume ${Math.round(el.volume * 100)}%`); };
      const pause = () => { if (el.paused) el.play().catch(() => {}); else el.pause(); };
      const run = {
        arrowleft: () => skip(-SKIP), arrowright: () => skip(SKIP), arrowup: () => louder(0.1), arrowdown: () => louder(-0.1),
        ' ': !e.target.closest?.('button, a, input') && (() => { if (!e.repeat) pause(); }),
        m: () => { el.muted = !el.muted; say(el.muted ? 'Sound off' : 'Sound on'); },
        f: Kind === 'video' && (() => { if (document.fullscreenElement) document.exitFullscreen(); else el.requestFullscreen().catch(() => {}); }),
      }[e.key.toLowerCase()];
      if (!run) return;
      // Before anything else gets it, or the player's own controls would do it a second time.
      e.preventDefault();
      e.stopImmediatePropagation();
      run();
    };
    window.addEventListener('keydown', press, true);
    return () => { clearTimeout(timer); window.removeEventListener('keydown', press, true); };
  }, []);
  return <><Kind ref={media} controls {...props} />{said && <p role="status" className="pointer-events-none absolute top-6 left-1/2 -translate-x-1/2 border bg-raised px-4 py-2 font-medium tabular-nums">{said}</p>}</>;
}

/** It plays while it's coming in, so a long film starts right away. */
export function Player({ id, path, name, kind }) {
  const [url, setUrl] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => { let mine = true; api('files/play', { id, path }).then((r) => mine && setUrl(r.url), (e) => mine && setError(e)); return () => { mine = false; }; }, [id, path]);
  const failed = () => setError({ title: 'This can\'t be played here', detail: 'It may be in a format that DevDrop doesn\'t know, or the connection was lost.', fix: 'Try again, or download it and open it with another program.' });
  return (
    <div className={cn('relative grid min-h-60 flex-1 place-items-center overflow-hidden', kind === 'video' ? 'bg-black' : 'bg-sunken p-6')}>
      {error ? <div className="bg-background p-6"><ErrorNote error={error} /></div> : !url ? <Dots /> : <Media kind={kind} src={url} autoPlay aria-label={name} className={kind === 'video' ? 'size-full min-h-0 object-contain' : 'w-full max-w-xl'} onError={failed} />}
    </div>
  );
}
