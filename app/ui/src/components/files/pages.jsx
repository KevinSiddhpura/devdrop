// A document of another program, shown as the pages it would have on paper. Nothing in it is changed.
import { useEffect, useState } from 'react';
import { Pdf } from '@/components/files/pdf';
import { Dots } from '@/components/common/pixels';
import { convert } from '@/lib/to-pdf';

/** `because` is why the editor didn't take it, if it was tried first. That says more than what went wrong here. */
export function Pages({ name, bytes, because, onError, plain }) {
  const [pdf, setPdf] = useState(null);
  useEffect(() => {
    let mine = true;
    convert(name, bytes).then((made) => mine && setPdf(made), (err) => mine && onError(because ?? err));
    return () => { mine = false; };
  }, []);
  if (!pdf) return <p className="flex items-center gap-3 p-6" role="status"><Dots />Getting the pages ready…</p>;
  return <Pdf name={name} bytes={pdf} onError={onError} plain={plain} />;
}
