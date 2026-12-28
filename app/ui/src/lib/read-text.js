// Reads the text in a picture, on this computer. The reader is only loaded when it's needed, and never asks another computer for anything.
import workerPath from 'tesseract.js/dist/worker.min.js?url';
import corePath from 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url';

const LARGE = 40; // Millions of dots. More takes too long.
let reader = null;
let rest = null;
let told = () => {};

async function start() {
  const { createWorker } = await import('tesseract.js');
  const full = (at) => new URL(at, location.href).href;
  // Without this, a reader that can't start would leave everybody waiting. The letters it knows are copied there by vite.config.js.
  return new Promise((done, fail) => {
    createWorker('eng', 1, { workerPath: full(workerPath), corePath: full(corePath), langPath: full('/text'), workerBlobURL: false, cacheMethod: 'none', errorHandler: (err) => fail(err), logger: (m) => { if (m.status === 'recognizing text') told(m.progress); } }).then(done, fail);
  });
}
/** Letters on a screen are small, and often light on dark. The reader learned from printed pages, so it gets something more like one. */
function likePaper(picture) {
  const { width, height } = picture;
  const scale = Math.min(3, Math.max(1, Math.sqrt((LARGE * 1e6) / (width * height))), 10_000 / Math.max(width, height));
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  const tiny = new OffscreenCanvas(32, 32).getContext('2d');
  tiny.drawImage(picture, 0, 0, 32, 32);
  const { data } = tiny.getImageData(0, 0, 32, 32);
  let light = 0;
  for (let i = 0; i < data.length; i += 4) light += data[i] * 0.3 + data[i + 1] * 0.6 + data[i + 2] * 0.1;
  ctx.filter = `grayscale(1)${light / 1024 < 110 ? ' invert(1)' : ''}`;
  ctx.drawImage(picture, 0, 0, canvas.width, canvas.height);
  return canvas.convertToBlob({ type: 'image/png' });
}
/** `onProgress` gets how much is done, from 0 to 1. The answer is empty when there is no text. */
export async function readText(picture, onProgress = () => {}) {
  clearTimeout(rest);
  told = onProgress;
  reader ??= start();
  try {
    const { data } = await (await reader).recognize(await likePaper(picture));
    return data.text.replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
  } catch (err) {
    reader = null;
    throw { title: 'The text couldn\'t be read', detail: String(err?.message ?? err), fix: 'Try it again.' };
  } finally {
    // It needs much memory, so it doesn't stay for long.
    rest = setTimeout(() => { reader?.then((r) => r.terminate(), () => {}); reader = null; }, 60_000);
  }
}
