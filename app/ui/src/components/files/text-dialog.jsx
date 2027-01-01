// The text in a picture, or what its QR code says. It's copied right away, and can be corrected first, because reading isn't perfect.
import { useEffect, useState } from 'react';
import { ArrowUpRight, Copy, ScanText } from 'lucide-react';
import { addressIn, readCode } from '@/lib/qr';
import { tell } from '@/lib/store';
import { ErrorNote } from '@/components/common/bits';
import { Dots } from '@/components/common/pixels';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

/** `picture` gives what's read, as something that can be drawn. */
export function TextDialog({ picture, onClose }) {
  const [text, setText] = useState(null);
  const [code, setCode] = useState(false); // Whether the text comes from a QR code.
  const [codes, setCodes] = useState(true); // Off once somebody wants the letters around the code.
  const [done, setDone] = useState(0);
  const [error, setError] = useState(null);
  const copy = async (what) => { await navigator.clipboard.writeText(what); tell(codes && code ? 'What the code says is copied' : 'The text is copied'); };
  useEffect(() => {
    let mine = true;
    (async () => {
      const shot = await picture();
      const found = await readCode(shot);
      if (!mine) return;
      if (found && codes) { setCode(true); setText(found.says); await navigator.clipboard.writeText(found.says).then(() => tell('What the code says is copied'), () => {}); return; }
      const { readText } = await import('@/lib/read-text');
      const letters = await readText(found?.rest ?? shot, (n) => mine && setDone(n));
      if (!mine) return;
      setText(letters);
      if (letters) await copy(letters).catch(() => {}); // The button is still there.
    })().catch((e) => mine && setError(e.title ? e : { title: 'The text couldn\'t be read', detail: String(e?.message ?? e) }));
    return () => { mine = false; };
  }, [codes]);
  const lettersOnly = () => { setText(null); setCode(false); setDone(0); setCodes(false); };
  const address = code && text ? addressIn(text) : null;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="lg">
        <DialogHeader><DialogTitle>{code ? 'QR code in this picture' : 'Text in this picture'}</DialogTitle><DialogDescription>{code ? (address ? 'It\'s copied. The code holds a link. Look at the address, and open it only if you trust it.' : 'It\'s copied. This is what the code says.') : text ? 'It\'s copied. Compare it with the picture, because letters can be mixed up. You can correct it here and copy it again.' : 'It\'s read on this computer, and works best with English and other languages in Latin letters.'}</DialogDescription></DialogHeader>
        <DialogBody>{error ? <ErrorNote error={error} /> : text === null ? <p className="flex items-center gap-3 py-6" role="status"><Dots />Reading… {done > 0 && `${Math.round(done * 100)}%`}</p>
          : text ? <textarea aria-label="Text" className={`${code ? 'h-28' : 'h-[min(36rem,55dvh)]'} w-full resize-none border border-input bg-background p-3 leading-relaxed`} value={text} onChange={(e) => setText(e.target.value)} /> : <p className="py-6">No text was found in it.</p>}</DialogBody>
        <DialogFooter>{code && <Button variant="ghost" className="mr-auto" onClick={lettersOnly}><ScanText aria-hidden="true" />Read the text instead</Button>}<Button variant="outline" onClick={onClose}>Close</Button>{address && <Button variant="outline" onClick={() => window.open(address, '_blank', 'noopener')}><ArrowUpRight aria-hidden="true" />Open link</Button>}{text && <Button onClick={() => copy(text).catch((e) => setError({ title: 'The text couldn\'t be copied', detail: e.message }))}><Copy aria-hidden="true" />Copy</Button>}</DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
