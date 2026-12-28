// A part of the screen that stays on top of everything. It's dragged to move it, and the mouse wheel changes its size.
const { devdrop: main } = window; // A second devdrop would clash with that one.
const $ = (id) => document.getElementById(id);
const close = () => main.pin('close');

let held = null;
window.addEventListener('pointerdown', (e) => { if (e.button !== 0 || e.target.closest('button')) return; held = { x: e.screenX, y: e.screenY }; document.body.setPointerCapture(e.pointerId); main.pin('hold'); });
window.addEventListener('pointermove', (e) => { if (held) main.pin('move', { x: e.screenX - held.x, y: e.screenY - held.y }); });
for (const end of ['pointerup', 'pointercancel']) window.addEventListener(end, () => { held = null; });
window.addEventListener('dblclick', (e) => { if (!e.target.closest('button')) close(); });
window.addEventListener('wheel', (e) => { if (e.deltaY) main.pin('size', e.deltaY < 0 ? 1.1 : 1 / 1.1); });
window.addEventListener('contextmenu', (e) => { e.preventDefault(); main.pin('menu'); });

const ARROWS = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] };
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') close();
  else if (e.key === '+' || e.key === '-') main.pin('size', e.key === '+' ? 1.1 : 1 / 1.1);
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') main.pin('copy');
  else if (ARROWS[e.key]) { const [x, y] = ARROWS[e.key]; main.pin('hold'); main.pin('move', { x, y }); }
});
$('close').addEventListener('click', close);
$('copy').addEventListener('click', () => { main.pin('copy'); $('copy').textContent = 'Copied'; setTimeout(() => { $('copy').textContent = 'Copy'; }, 1500); });

main.pinned().then(async (picture) => {
  if (!picture) return close();
  $('picture').src = picture;
  await $('picture').decode();
  return main.pin('ready');
}).catch(close);
