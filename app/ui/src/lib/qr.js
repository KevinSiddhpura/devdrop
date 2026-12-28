// QR codes: making one from a link, and reading the one in a picture. Both happen on this computer.
const LARGEST = 1600; // Dots on the longer side. Larger pictures are made smaller first, because looking takes long otherwise.

/** The code as a path of an SVG whose dots are 1 wide, with the empty edge that readers need. */
export async function makeCode(text) {
  const { encodeQR } = await import('qr');
  const rows = encodeQR(text, 'raw', { border: 4 });
  return { size: rows.length, path: rows.flatMap((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : ''))).join('') };
}
/** `corners` are the middles of the large squares, so the code itself reaches further. */
function cover(picture, corners) {
  if (!corners) return picture;
  const canvas = new OffscreenCanvas(picture.width, picture.height);
  const ctx = canvas.getContext('2d');
  const [midX, midY] = [0, 1].map((i) => corners.reduce((sum, c) => sum + c[i], 0) / 4);
  ctx.drawImage(picture, 0, 0);
  ctx.fillStyle = 'white';
  ctx.beginPath();
  for (const [x, y] of corners) ctx.lineTo(midX + (x - midX) * 1.5, midY + (y - midY) * 1.5);
  ctx.fill();
  return canvas;
}
/** What the QR code in a picture says, and the picture without the code, whose dots look like letters otherwise. Null when there is none. */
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
    let corners;
    try {
      const says = decodeQR(ctx.getImageData(0, 0, w + 2 * edge, h + 2 * edge), { pointsOnDetect: (at) => { corners = at; } });
      if (says) return { says, rest: cover(picture, corners && [corners.tl, corners.tr, corners.br, corners.bl].map(({ x, y }) => [(x - edge) / scale, (y - edge) / scale])) };
    } catch { /* None in this size. */ }
  }
  return null;
}
/** The address in a text, when it's nothing else and safe to open. */
export function addressIn(text) { try { const url = new URL(text.trim()); return url.protocol === 'https:' ? url.href : null; } catch { return null; } }
