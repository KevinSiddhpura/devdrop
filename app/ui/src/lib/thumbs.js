// Small pictures of files, for the grid and the details. Google and Microsoft have them ready. For a server of your own they're made here.
import { useEffect, useState } from 'react';
import { ending, opensIn, pictureType, read } from '@/lib/files';
import { keep, kept } from '@/lib/pictures';
import { convert } from '@/lib/to-pdf';

const AT_ONCE = 4;
const KEPT = 400;
const WIDE = 480; // Sharp enough for the details, too.
const MOST = 12 * 1024 * 1024; // A larger file would take too long, only to be made small.
const PAPER = new Set(['pdf', 'word', 'sheet', 'pages']);
const HAVE = new Set('pdf mp4 mov m4v webm mkv avi heic heif tif tiff psd raw cr2 nef dng doc docx xls xlsx ppt pptx odt ods odp'.split(' ')); // What Google and Microsoft make pictures of, besides pictures.
const known = new Map(); // key -> address, null when there is none, or what is still coming
/** What LibreOffice has to open takes much longer, so it doesn't keep the others waiting. */
const lanes = { quick: { most: AT_ONCE, waiting: [], busy: 0 }, slow: { most: 1, waiting: [], busy: 0 } };
let noOffice = false; // Whether this copy of DevDrop comes without it.

const canHaveThumb = (item, cloud) => item.type === 'file' && (opensIn(item) === 'picture' || (!cloud && PAPER.has(opensIn(item)) && !(item.bytes > MOST)) || (cloud && (item.online || Boolean(pictureType(item.name)) || HAVE.has(ending(item.name)))));

/** A vector picture is small already, and can't be drawn here before it's shown. */
async function shrink(bytes, name) {
  const whole = new Blob([bytes], { type: pictureType(name) });
  if (ending(name) === 'svg') return whole;
  const full = await createImageBitmap(whole);
  const { width, height } = full;
  if (width <= WIDE && height <= WIDE) { full.close(); return whole; }
  const small = await createImageBitmap(full, { ...(width >= height ? { resizeWidth: WIDE } : { resizeHeight: WIDE }), resizeQuality: 'medium' });
  full.close();
  const canvas = new OffscreenCanvas(small.width, small.height);
  canvas.getContext('2d').drawImage(small, 0, 0);
  small.close();
  return canvas.convertToBlob({ type: 'image/webp', quality: 0.85 });
}
/** The first page of a document on a server of your own. */
async function paper(key, id, item, kind) {
  const known = await kept(key);
  if (known) return known.blob;
  if (kind !== 'pdf' && noOffice) return null;
  const { bytes } = await read(id, item.path);
  let blob = null;
  try {
    const { firstPage } = await import('@/lib/pdf-parts');
    blob = await firstPage(kind === 'pdf' ? bytes : await convert(item.name, bytes, 'pdf', true), WIDE);
  } catch (err) { if (err.code === 'no_office') { noOffice = true; return null; } } // Damaged, or with a password. It isn't tried again.
  keep(key, blob);
  return blob;
}
async function make(key, id, item, cloud) {
  if (cloud) {
    const res = await fetch('/api/files/thumbnail', { method: 'POST', headers: { 'x-devdrop': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ id, path: item.path }) });
    if (res.ok && !res.headers.get('content-type')?.includes('json')) return URL.createObjectURL(await res.blob().then((b) => new Blob([b], { type: 'image/jpeg' })));
  }
  const kind = opensIn(item);
  if (!cloud && PAPER.has(kind)) { const blob = await paper(key, id, item, kind); return blob && URL.createObjectURL(blob); }
  if (kind !== 'picture' || item.bytes > MOST) return null;
  return URL.createObjectURL(await shrink((await read(id, item.path)).bytes, item.name));
}
function next(lane) {
  while (lane.busy < lane.most && lane.waiting.length) {
    const { run, wanted, drop } = lane.waiting.shift();
    if (!wanted()) { drop(); continue; }
    lane.busy++;
    run().finally(() => { lane.busy--; next(lane); });
  }
}
/** One picture. `wanted` says whether somebody still looks at it when its turn comes. */
function load(key, id, item, cloud, wanted) {
  if (known.has(key)) return Promise.resolve(known.get(key));
  const lane = !cloud && ['word', 'sheet', 'pages'].includes(opensIn(item)) ? lanes.slow : lanes.quick;
  const coming = new Promise((done) => {
    lane.waiting.push({ wanted, drop: () => { known.delete(key); done(undefined); }, run: () => make(key, id, item, cloud).catch(() => null).then((url) => {
      known.set(key, url);
      for (const [old, value] of known) { if (known.size <= KEPT) break; if (typeof value?.then === 'function') continue; known.delete(old); if (value) URL.revokeObjectURL(value); }
      done(url);
    }) });
  });
  known.set(key, coming);
  next(lane);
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
