// The page over the screen, for choosing an area of it or a window.
const { devdrop: main } = window; // A second devdrop would clash with that one.
const $ = (id) => document.getElementById(id);
const cancel = () => main.choose(null);
window.addEventListener('contextmenu', (e) => { e.preventDefault(); cancel(); });
window.addEventListener('keydown', (e) => { if (e.key === 'Escape') cancel(); });

const HINTS = {
  area: 'Drag over the part you want to capture. Esc cancels.',
  text: 'Drag over the text or the QR code. Esc cancels.',
  pin: 'Drag over what should stay on the screen. Esc cancels.',
  color: 'Click the colour you want. The arrow keys move by one dot, Enter takes it, Esc cancels.',
  record: 'Drag over the part you want to record. Esc cancels.',
};
function chooseArea({ way, picture }) {
  const [area, cut, size] = [$('area'), $('cut'), $('size')];
  let start = null;
  const box = (e) => {
    const [x, y] = [Math.min(Math.max(e.clientX, 0), innerWidth), Math.min(Math.max(e.clientY, 0), innerHeight)];
    return { x: Math.min(start.x, x), y: Math.min(start.y, y), width: Math.abs(x - start.x), height: Math.abs(y - start.y) };
  };
  area.addEventListener('pointerdown', (e) => { if (e.button !== 0 || e.target === $('all')) return; start = { x: e.clientX, y: e.clientY }; area.setPointerCapture(e.pointerId); });
  area.addEventListener('pointermove', (e) => {
    if (!start) return;
    const b = box(e);
    area.classList.add('on');
    cut.hidden = size.hidden = false;
    Object.assign(cut.style, { left: `${b.x}px`, top: `${b.y}px`, width: `${b.width}px`, height: `${b.height}px` });
    size.textContent = `${Math.round(b.width * devicePixelRatio)} × ${Math.round(b.height * devicePixelRatio)}`;
    Object.assign(size.style, { left: `${Math.min(b.x, innerWidth - 130)}px`, top: `${b.y > 36 ? b.y - 34 : b.y + 8}px` });
  });
  area.addEventListener('pointerup', (e) => {
    if (!start) return;
    const b = box(e);
    start = null;
    // A click that wasn't meant to drag begins again.
    if (b.width < 4 || b.height < 4) { area.classList.remove('on'); cut.hidden = size.hidden = true; return; }
    main.choose(b);
  });
  const whole = () => main.choose({ x: 0, y: 0, width: innerWidth, height: innerHeight });
  window.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); whole(); } });
  $('all').addEventListener('click', whole);
  $('all').hidden = !['area', 'record'].includes(way);
  const screen = $('screen');
  $('hint').firstElementChild.textContent = HINTS[way];
  screen.hidden = area.hidden = false;
  screen.src = picture;
  return screen.decode().catch(() => {});
}

/** Shows the dots around the pointer in large, and takes the colour of the one in the middle. */
async function chooseColor({ way, picture }) {
  const [AROUND, LARGE] = [9, 8]; // Dots on each side of the middle one, and how large each is shown.
  const [area, screen, lens] = [$('area'), $('screen'), $('lens')];
  $('hint').firstElementChild.textContent = HINTS[way];
  area.classList.add('color');
  screen.hidden = area.hidden = false;
  screen.src = picture;
  await screen.decode();
  const [width, height] = [screen.naturalWidth, screen.naturalHeight];
  const all = Object.assign(document.createElement('canvas'), { width, height }).getContext('2d', { willReadFrequently: true });
  all.drawImage(screen, 0, 0);
  const near = $('near').getContext('2d');
  let [x, y, color] = [Math.floor(width / 2), Math.floor(height / 2), null];
  const look = (toX, toY) => {
    [x, y] = [Math.min(Math.max(Math.floor(toX), 0), width - 1), Math.min(Math.max(Math.floor(toY), 0), height - 1)];
    color = `#${[...all.getImageData(x, y, 1, 1).data].slice(0, 3).map((n) => n.toString(16).padStart(2, '0')).join('')}`.toUpperCase();
    near.fillStyle = '#12151b';
    near.fillRect(0, 0, 152, 152);
    near.imageSmoothingEnabled = false;
    near.drawImage(all.canvas, x - AROUND, y - AROUND, 2 * AROUND + 1, 2 * AROUND + 1, 0, 0, 152, 152);
    for (const [style, by] of [['#000000', 1], ['#ffffff', 0]]) { near.strokeStyle = style; near.strokeRect(AROUND * LARGE - by - 0.5, AROUND * LARGE - by - 0.5, LARGE + 2 * by + 1, LARGE + 2 * by + 1); }
    $('patch').style.background = $('code').textContent = color;
    lens.hidden = false;
    // Next to the pointer, on the side where there is room.
    const [left, top] = [(x / width) * innerWidth, (y / height) * innerHeight];
    Object.assign(lens.style, { left: `${left + 24 + 154 > innerWidth ? left - 24 - 154 : left + 24}px`, top: `${top + 24 + 190 > innerHeight ? top - 24 - 190 : top + 24}px` });
  };
  const at = (e) => look((e.clientX / innerWidth) * width, (e.clientY / innerHeight) * height);
  area.addEventListener('pointermove', at);
  area.addEventListener('pointerleave', () => { lens.hidden = true; }); // It's on another screen now.
  area.addEventListener('pointerup', (e) => { if (e.button === 0) { at(e); main.choose({ color }); } });
  const STEPS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  window.addEventListener('keydown', (e) => {
    if (STEPS[e.key]) look(x + STEPS[e.key][0], y + STEPS[e.key][1]);
    else if (e.key === 'Enter' && color) main.choose({ color });
  });
}

/** Some windows never give a picture. Nobody should have to wait for one. */
const within = (work, what) => Promise.race([work, new Promise((_, no) => { setTimeout(() => no(new Error(what)), 8000); })]);
/** One picture of a window, in its real size. */
async function take(id) {
  const stream = await within(navigator.mediaDevices.getUserMedia({ audio: false, video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: id, maxWidth: 16384, maxHeight: 16384 } } }), 'it never opened');
  try {
    const video = Object.assign(document.createElement('video'), { srcObject: stream, muted: true });
    await within(video.play(), 'no picture of it came');
    const canvas = Object.assign(document.createElement('canvas'), { width: video.videoWidth, height: video.videoHeight });
    canvas.getContext('2d').drawImage(video, 0, 0);
    const blob = await new Promise((done) => { canvas.toBlob(done, 'image/png'); });
    return new Uint8Array(await blob.arrayBuffer());
  } finally { for (const track of stream.getTracks()) track.stop(); }
}
function chooseWindow(all) {
  $('windows').hidden = false;
  let going = false;
  for (const { id, name, picture } of all) {
    const button = document.createElement('button');
    button.type = 'button';
    const img = Object.assign(document.createElement('img'), { alt: '', src: picture });
    button.append(img, Object.assign(document.createElement('span'), { textContent: name }));
    button.addEventListener('click', async () => {
      if (going) return;
      going = true;
      main.choose(await take(id).then((bytes) => ({ bytes }), (err) => ({ failed: `${err.name}: ${err.message}` })));
    });
    $('list').append(button);
  }
  $('list').firstElementChild?.focus();
}

main.about().then(async (about) => {
  if (!about) return cancel();
  if (about.way === 'window') chooseWindow(about.windows); else await (about.way === 'color' ? chooseColor : chooseArea)(about);
  return main.ready();
}).catch(cancel);
