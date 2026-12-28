// The text in a picture. It's copied right away, and can be corrected first, because reading isn't perfect.
import { useEffect, useState } from 'react';
import { Copy } from 'lucide-react';
import { tell } from '@/lib/store';
import { ErrorNote, Row } from '@/components/common/bits';
import { Dots } from '@/components/common/pixels';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';

/** `picture` gives what's read, as something that can be drawn. */
export function TextDialog({ picture, onClose }) {
  const [text, setText] = useState(null);
  const [done, setDone] = useState(0);
  const [error, setError] = useState(null);
  const copy = async (what) => { await navigator.clipboard.writeText(what); tell('The text is copied'); };
  useEffect(() => {
    let mine = true;
    (async () => {
      const { readText } = await import('@/lib/read-text');
      const found = await readText(await picture(), (n) => mine && setDone(n));
      if (!mine) return;
      setText(found);
      if (found) await copy(found).catch(() => {}); // The button is still there.
    })().catch((e) => mine && setError(e.title ? e : { title: 'The text couldn\'t be read', detail: String(e?.message ?? e) }));
    return () => { mine = false; };
  }, []);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader><DialogTitle>Text in this picture</DialogTitle><DialogDescription>{text ? 'It\'s copied. Compare it with the picture, because letters can be mixed up. You can correct it here and copy it again.' : 'It\'s read on this computer, and works best with English and other languages in Latin letters.'}</DialogDescription></DialogHeader>
        {error ? <ErrorNote error={error} /> : text === null ? <p className="flex items-center gap-3 py-6" role="status"><Dots />Reading… {done > 0 && `${Math.round(done * 100)}%`}</p>
          : text ? <textarea aria-label="Text" className="h-[min(20rem,50dvh)] w-full resize-none border border-input bg-background p-3 leading-relaxed" value={text} onChange={(e) => setText(e.target.value)} /> : <p className="py-6">No text was found in it.</p>}
        <Row className="justify-end"><Button variant="outline" onClick={onClose}>Close</Button>{text && <Button onClick={() => copy(text).catch((e) => setError({ title: 'The text couldn\'t be copied', detail: e.message }))}><Copy aria-hidden="true" />Copy</Button>}</Row>
      </DialogContent>
    </Dialog>
  );
}
