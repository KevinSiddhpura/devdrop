// The page over the screen, for choosing an area of it or a window.
const { devdrop: main } = window; // A second devdrop would clash with that one.
const $ = (id) => document.getElementById(id);
const cancel = () => main.choose(null);
window.addEventListener('contextmenu', (e) => { e.preventDefault(); cancel(); });
window.addEventListener('keydown', (e) => { if (e.key === 'Escape') cancel(); });

const HINTS = {
  area: 'Drag over what you want to capture. Enter takes the whole screen, Esc cancels.',
  text: 'Drag over the text you want to copy. Esc cancels.',
  record: 'Drag over what you want to record. Enter records the whole screen, Esc cancels.',
};
function chooseArea({ way, picture }) {
  const [area, cut, size] = [$('area'), $('cut'), $('size')];
  let start = null;
  const box = (e) => {
    const [x, y] = [Math.min(Math.max(e.clientX, 0), innerWidth), Math.min(Math.max(e.clientY, 0), innerHeight)];
    return { x: Math.min(start.x, x), y: Math.min(start.y, y), width: Math.abs(x - start.x), height: Math.abs(y - start.y) };
  };
  area.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; start = { x: e.clientX, y: e.clientY }; area.setPointerCapture(e.pointerId); });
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
  window.addEventListener('keydown', (e) => { if (e.key === 'Enter') main.choose({ x: 0, y: 0, width: innerWidth, height: innerHeight }); });
  const screen = $('screen');
  $('hint').textContent = HINTS[way];
  screen.hidden = area.hidden = false;
  screen.src = picture;
  return screen.decode().catch(() => {});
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
  if (about.way === 'window') chooseWindow(about.windows); else await chooseArea(about);
  return main.ready();
}).catch(cancel);
