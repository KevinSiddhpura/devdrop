// Small pictures of files, for the grid and the details. They're kept in memory only, and gone when DevDrop closes.
import { useEffect, useState } from 'react';
import { ending, opensIn, pictureType, read } from '@/lib/files';

const AT_ONCE = 4;
const KEPT = 400;
const WIDE = 480; // Sharp enough for the details, too.
const MOST = 12 * 1024 * 1024; // A larger picture would take too long, only to be made small.
const HAVE = new Set('pdf mp4 mov m4v webm mkv avi heic heif tif tiff psd raw cr2 nef dng doc docx xls xlsx ppt pptx odt ods odp'.split(' ')); // What Google and Microsoft make pictures of, besides pictures.
const known = new Map(); // key -> address, null when there is none, or what is still coming
const waiting = [];
let busy = 0;

export const canHaveThumb = (item, cloud) => item.type === 'file' && (opensIn(item) === 'picture' || (cloud && (item.online || Boolean(pictureType(item.name)) || HAVE.has(ending(item.name)))));

/** A vector picture is small already, and can't be drawn here before it's shown. */
async function shrink(bytes, name) {
  const whole = new Blob([bytes], { type: pictureType(name) });
  if (ending(name) === 'svg') return whole;
  const { width, height, close } = await createImageBitmap(whole).then((b) => ({ width: b.width, height: b.height, close: b.close() }));
  void close;
  if (width <= WIDE && height <= WIDE) return whole;
  const small = await createImageBitmap(whole, { ...(width >= height ? { resizeWidth: WIDE } : { resizeHeight: WIDE }), resizeQuality: 'medium' });
  const canvas = new OffscreenCanvas(small.width, small.height);
  canvas.getContext('2d').drawImage(small, 0, 0);
  small.close();
  return canvas.convertToBlob({ type: 'image/webp', quality: 0.85 });
}
async function make(id, item, cloud) {
  if (cloud) {
    const res = await fetch('/api/files/thumbnail', { method: 'POST', headers: { 'x-devdrop': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ id, path: item.path }) });
    if (res.ok && !res.headers.get('content-type')?.includes('json')) return URL.createObjectURL(await res.blob().then((b) => new Blob([b], { type: 'image/jpeg' })));
  }
  if (opensIn(item) !== 'picture' || item.bytes > MOST) return null;
  return URL.createObjectURL(await shrink((await read(id, item.path)).bytes, item.name));
}
function next() {
  while (busy < AT_ONCE && waiting.length) {
    const { run, wanted, drop } = waiting.shift();
    if (!wanted()) { drop(); continue; }
    busy++;
    run().finally(() => { busy--; next(); });
  }
}
/** One picture. `wanted` says whether somebody still looks at it when its turn comes. */
function load(key, id, item, cloud, wanted) {
  if (known.has(key)) return Promise.resolve(known.get(key));
  const coming = new Promise((done) => {
    waiting.push({ wanted, drop: () => { known.delete(key); done(undefined); }, run: () => make(id, item, cloud).catch(() => null).then((url) => {
      known.set(key, url);
      for (const [old, value] of known) { if (known.size <= KEPT) break; if (typeof value?.then === 'function') continue; known.delete(old); if (value) URL.revokeObjectURL(value); }
      done(url);
    }) });
  });
  known.set(key, coming);
  next();
  return coming;
}

/** The address of a small picture, once `ref` is on the screen. Null when there is none. */
export function useThumb(ref, id, item, cloud) {
  const can = canHaveThumb(item, cloud);
  const key = `${id}/${item.path}/${item.bytes}/${item.modified}`;
  const [got, setGot] = useState(null);
  useEffect(() => {
    if (!can) return undefined;
    let mine = true;
    const eye = new IntersectionObserver(([seen]) => {
      if (!seen.isIntersecting) return;
      eye.disconnect();
      const look = (again) => load(key, id, item, cloud, () => mine).then((url) => { if (!mine) return; if (url === undefined && again) look(false); else setGot({ key, url: url ?? null }); });
      look(true);
    }, { rootMargin: '200px' });
    eye.observe(ref.current);
    return () => { mine = false; eye.disconnect(); };
  }, [key, can]);
  return can && got?.key === key ? got.url : null;
}
