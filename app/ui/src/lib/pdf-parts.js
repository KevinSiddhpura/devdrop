// What everything that reads a PDF needs from PDF.js, the reader of Firefox.
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

GlobalWorkerOptions.workerSrc = workerUrl;
export const EXTRAS = { cMapUrl: '/pdf/cmaps/', cMapPacked: true, iccUrl: '/pdf/iccs/', standardFontDataUrl: '/pdf/standard_fonts/', wasmUrl: '/pdf/wasm/' };

/** The first page as a small picture. It fails when the file is damaged or needs a password. */
export async function firstPage(bytes, width) {
  const task = getDocument({ data: bytes, ...EXTRAS });
  try {
    const page = await (await task.promise).getPage(1);
    const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });
    // A page can be a very long strip, and only its top is shown.
    const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(viewport.width), height: Math.min(Math.round(viewport.height), width * 2) });
    await page.render({ canvas, viewport }).promise;
    return await new Promise((done, fail) => canvas.toBlob((blob) => (blob ? done(blob) : fail(new Error('It couldn\'t be drawn'))), 'image/webp', 0.85));
  } finally { task.destroy(); }
}
