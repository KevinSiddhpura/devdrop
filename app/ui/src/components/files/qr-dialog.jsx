// A link as a QR code, so that a phone can open it.
import { useEffect, useState } from 'react';
import { makeCode } from '@/lib/qr';
import { ErrorNote } from '@/components/common/bits';
import { Dots } from '@/components/common/pixels';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

/** The code itself. */
export function Code({ name, url }) {
  const [code, setCode] = useState(null);
  const [error, setError] = useState(null);
  const here = ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname);
  useEffect(() => { let mine = true; makeCode(url).then((c) => mine && setCode(c), (e) => mine && setError({ title: 'The code couldn\'t be made', detail: String(e?.message ?? e) })); return () => { mine = false; }; }, [url]);
  return (
    <>
      {error ? <ErrorNote error={error} /> : !code ? <Dots /> : <svg role="img" aria-label={`QR code of the link to ${name}`} viewBox={`0 0 ${code.size} ${code.size}`} shapeRendering="crispEdges" className="mx-auto w-full max-w-72 bg-white"><path d={code.path} fill="black" /></svg>}
      {here && <p className="text-sm text-warn">This server's address only works on this computer, so a phone can't open it. Its DOMAIN setting needs an address that others can reach.</p>}
    </>
  );
}

export function QrDialog({ name, url, about, onClose }) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="sm">
        <DialogHeader><DialogTitle>Open it on a phone</DialogTitle><DialogDescription>Point the phone's camera at this code. {about}</DialogDescription></DialogHeader>
        <DialogBody><Code name={name} url={url} />
        <p className="text-sm break-all text-muted-foreground">{url}</p></DialogBody>
        <DialogFooter><Button variant="outline" onClick={onClose}>Close</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
