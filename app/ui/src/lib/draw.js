// Draws what was added to a capture. The screen and the file that's sent are made by the same code, so they're always the same.

export const COLORS = ['#ff3b30', '#ffb800', '#34c759', '#2f7bff', '#111111', '#ffffff'];
/** How thick lines are, so they can be seen on a large picture too. */
export const unitOf = (picture) => Math.max(3, Math.round(Math.max(picture.width, picture.height) / 400));
export const sizeOfText = (picture) => unitOf(picture) * 7;
export const boxOf = ([a, b]) => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) });
const dark = (color) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)); return r * 0.3 + g * 0.6 + b * 0.1 < 128; };

/** So few and large squares that nothing in them can be worked out again. */
function hide(ctx, picture, box) {
  const x = Math.max(0, Math.floor(box.x)); const y = Math.max(0, Math.floor(box.y));
  const width = Math.min(picture.width, Math.ceil(box.x + box.width)) - x; const height = Math.min(picture.height, Math.ceil(box.y + box.height)) - y;
  if (width < 1 || height < 1) return;
  const square = Math.max(16, unitOf(picture) * 4, Math.min(width, height) / 3);
  const small = new OffscreenCanvas(Math.max(1, Math.round(width / square)), Math.max(1, Math.round(height / square)));
  const tiny = small.getContext('2d');
  tiny.imageSmoothingQuality = 'high';
  tiny.drawImage(picture, x, y, width, height, 0, 0, small.width, small.height);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(small, x, y, width, height);
  ctx.restore();
}
const DRAW = {
  hide: (ctx, picture, s) => hide(ctx, picture, boxOf(s.points)),
  highlight(ctx, _, s) { const b = boxOf(s.points); ctx.save(); ctx.globalCompositeOperation = 'multiply'; ctx.globalAlpha = 0.45; ctx.fillStyle = s.color; ctx.fillRect(b.x, b.y, b.width, b.height); ctx.restore(); },
  box(ctx, picture, s) { const b = boxOf(s.points); ctx.lineWidth = unitOf(picture); ctx.strokeStyle = s.color; ctx.lineJoin = 'round'; ctx.strokeRect(b.x, b.y, b.width, b.height); },
  arrow(ctx, picture, s) {
    const [a, b] = s.points;
    const unit = unitOf(picture);
    const long = Math.hypot(b.x - a.x, b.y - a.y);
    const head = Math.min(unit * 6, long);
    const way = Math.atan2(b.y - a.y, b.x - a.x);
    const at = (angle, far) => [b.x - far * Math.cos(way + angle), b.y - far * Math.sin(way + angle)];
    ctx.strokeStyle = ctx.fillStyle = s.color;
    ctx.lineWidth = unit * 1.4;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(...at(0, head * 0.7)); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(...at(0.45, head)); ctx.lineTo(...at(-0.45, head)); ctx.closePath(); ctx.fill();
  },
  pen(ctx, picture, s) { ctx.strokeStyle = s.color; ctx.lineWidth = unitOf(picture); ctx.lineCap = ctx.lineJoin = 'round'; ctx.beginPath(); s.points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.stroke(); },
  text(ctx, picture, s) {
    const high = sizeOfText(picture);
    ctx.font = `600 ${high}px system-ui, sans-serif`;
    ctx.textBaseline = 'top';
    ctx.lineJoin = 'round';
    ctx.lineWidth = high / 6;
    ctx.strokeStyle = dark(s.color) ? '#ffffff' : '#111111';
    ctx.fillStyle = s.color;
    ctx.strokeText(s.text, s.points[0].x, s.points[0].y);
    ctx.fillText(s.text, s.points[0].x, s.points[0].y);
  },
};
/** What's hidden comes first, so nothing that was drawn is hidden along with it. */
export function draw(canvas, picture, { shapes, crop }) {
  Object.assign(canvas, { width: crop.width, height: crop.height });
  const ctx = canvas.getContext('2d');
  ctx.translate(-crop.x, -crop.y);
  ctx.drawImage(picture, 0, 0);
  for (const s of [...shapes.filter((x) => x.tool === 'hide'), ...shapes.filter((x) => x.tool !== 'hide')]) DRAW[s.tool](ctx, picture, s);
}
