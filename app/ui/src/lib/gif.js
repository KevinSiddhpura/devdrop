// Makes a GIF of a film: smaller, with fewer pictures and colours, because GIFs get large quickly.
import { applyPalette, GIFEncoder, quantize } from 'gifenc';

export const LONGEST = 60; // Seconds.
const PICTURES = 10; // A second.
const WIDEST = 800;

const moved = (video, to) => new Promise((done, fail) => {
  const over = (run, value) => { clearTimeout(late); video.onseeked = video.onerror = null; run(value); };
  const late = setTimeout(() => over(fail, new Error('The film stopped.')), 15_000);
  video.onseeked = () => over(done);
  video.onerror = () => over(fail, new Error('The film can\'t be read.'));
  video.currentTime = to;
});
/** `onProgress` gets how much is done, from 0 to 1, and `stop` is an AbortSignal. */
export async function makeGif(url, { onProgress = () => {}, stop } = {}) {
  const video = Object.assign(document.createElement('video'), { muted: true, preload: 'auto' });
  await new Promise((done, fail) => { video.onloadeddata = done; video.onerror = () => fail(new Error('The film can\'t be read.')); video.src = url; });
  try {
    const scale = Math.min(1, WIDEST / video.videoWidth);
    const [width, height] = [Math.round(video.videoWidth * scale), Math.round(video.videoHeight * scale)];
    const ctx = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
    const count = Math.max(1, Math.floor(Math.min(video.duration, LONGEST) * PICTURES));
    const gif = GIFEncoder();
    // A picture that's the same as the one before only makes that one stay longer.
    let last = null;
    let stays = 0;
    const write = () => { const palette = quantize(last, 256); gif.writeFrame(applyPalette(last, palette), width, height, { palette, delay: (stays * 1000) / PICTURES }); };
    for (let n = 0; n < count; n++) {
      stop?.throwIfAborted();
      await moved(video, Math.min(n / PICTURES + 0.001, video.duration));
      ctx.drawImage(video, 0, 0, width, height);
      const { data } = ctx.getImageData(0, 0, width, height);
      if (last && same(last, data)) stays++;
      else { if (last) write(); last = data; stays = 1; }
      onProgress((n + 1) / count);
    }
    write();
    gif.finish();
    return new Blob([gif.bytesView()], { type: 'image/gif' });
  } finally { video.removeAttribute('src'); video.load(); }
}
function same(a, b) {
  const [x, y] = [new Uint32Array(a.buffer), new Uint32Array(b.buffer)];
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
  return true;
}
