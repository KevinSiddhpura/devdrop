// QR codes: making one from a link, and reading the one in a picture. Both happen on this computer.
const LARGEST = 1600; // Dots on the longer side. Larger pictures are made smaller first, because looking takes long otherwise.

/** The code as a path of an SVG whose dots are 1 wide, with the empty edge that readers need. */
export async function makeCode(text) {
  const { encodeQR } = await import('qr');
  const rows = encodeQR(text, 'raw', { border: 4 });
  return { size: rows.length, path: rows.flatMap((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : ''))).join('') };
}
/** What the QR code in a picture says, or null when there is none. */
export async function readCode(picture) {
  const { decodeQR } = await import('qr/decode.js');
  const { width, height } = picture;
  const fits = Math.min(1, LARGEST / Math.max(width, height));
  // Sometimes a code is only found in another size, such as a very small one.
  for (const scale of [...new Set([fits, Math.min(3, fits * 2), fits / 2])]) {
    // The empty edge around it may have been left out when it was chosen.
    const [w, h] = [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
    const edge = 24;
    const ctx = new OffscreenCanvas(w + 2 * edge, h + 2 * edge).getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, w + 2 * edge, h + 2 * edge);
    ctx.imageSmoothingEnabled = scale < 1;
    ctx.drawImage(picture, edge, edge, w, h);
    try { const text = decodeQR(ctx.getImageData(0, 0, w + 2 * edge, h + 2 * edge)); if (text) return text; } catch { /* None in this size. */ }
  }
  return null;
}
/** The address in a text, when it's nothing else and safe to open. */
export function addressIn(text) { try { const url = new URL(text.trim()); return url.protocol === 'https:' ? url.href : null; } catch { return null; } }
