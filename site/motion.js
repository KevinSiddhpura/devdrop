// The movements themselves are in style.css. This only says when they play. Nothing is stored or sent.
const still = matchMedia('(prefers-reduced-motion: reduce)');
const all = (what) => [...document.querySelectorAll(what)];

function play(el) {
  el.classList.remove('wait', 'play', 'store', 'next');
  if (still.matches) return;
  void el.offsetWidth; // Makes the browser start the animation from the beginning.
  el.classList.add('play');
}

// ---------- the falling blocks: one file after another goes into DevDrop ----------
const drop = document.querySelector('.drop');
const file = drop.querySelector('.file');
const pause = document.querySelector('.pause');
const names = ['letter.docx', 'budget.xlsx', 'notes.md', 'photo.png', 'invoice.pdf'];
let next = 0;
let paused = still.matches;
let timer;
const only = (name) => { drop.classList.remove('play', 'store', 'next'); void drop.offsetWidth; drop.classList.add(name); };
const soon = () => { clearTimeout(timer); if (!paused) timer = setTimeout(() => (document.hidden || !visible ? soon() : only('store')), 2600); };
let visible = true;
new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(drop);
drop.addEventListener('animationend', (e) => {
  if (e.target !== file) return;
  if (e.animationName === 'store') { next = (next + 1) % names.length; file.textContent = names[next]; only('next'); } else soon();
});
drop.addEventListener('click', () => { clearTimeout(timer); next = (next + 1) % names.length; file.textContent = names[next]; play(drop); });
pause.hidden = still.matches;
pause.addEventListener('click', () => { paused = !paused; pause.textContent = paused ? 'Go on' : 'Pause'; soon(); });
play(drop);

// ---------- the letter: its place follows what is being read ----------
const stage = document.querySelector('.stage');
const steps = all('.steps li');
stage.parentElement.classList.add('moving');
function look() {
  // On a phone the picture covers the upper part, so the line that counts is lower.
  const line = innerHeight * (innerWidth < 860 ? 0.82 : 0.62);
  const now = steps.findLastIndex((li) => li.getBoundingClientRect().top < line);
  if (stage.dataset.step === String(now)) return;
  stage.dataset.step = now;
  steps.forEach((li, i) => li.classList.toggle('now', i === Math.max(now, 0)));
}
let frame = 0;
const ask = () => { frame ||= requestAnimationFrame(() => { frame = 0; look(); where(); }); };
addEventListener('scroll', ask, { passive: true });
addEventListener('resize', ask);
look();

// ---------- the screen: three things to do with it ----------
const screen = document.querySelector('.screen');
const said = document.querySelector('.said');
const SAYS = {
  picture: said.textContent,
  film: 'Record an area or the whole screen for up to an hour, then send it as a video or a GIF.',
  text: 'Drag over anything, even a picture. The text or QR code in it is read on your computer.',
};
for (const button of all('.modes button')) button.addEventListener('click', () => {
  for (const b of all('.modes button')) b.setAttribute('aria-pressed', b === button);
  screen.dataset.mode = button.dataset.mode;
  said.textContent = SAYS[button.dataset.mode];
  play(screen);
});

// ---------- the floor: blocks that pile up, and jump when they are touched ----------
const floor = document.querySelector('.floor');
const COLORS = ['#74aaff', '#ffc42e', '#74aaff', '#f2f1ee', '#ffc42e', '#323338'];
function pile() {
  const n = innerWidth < 620 ? 8 : 16;
  if (floor.childElementCount && Number(floor.style.getPropertyValue('--n')) === n) return;
  floor.style.setProperty('--n', n);
  floor.replaceChildren(...Array.from({ length: n }, (_, x) => {
    // Always the same heights, highest at the right.
    const high = 1 + Math.round(((Math.sin(x * 2.4) + 1) / 2) * 1.4 + (x / n) * 1.6);
    return Array.from({ length: high }, (__, y) => {
      const block = document.createElement('i');
      const set = { '--x': x, '--y': y, '--c': COLORS[(x * 5 + y * 7) % COLORS.length], '--late': (y * 0.35 + ((x * 7) % 11) * 0.06).toFixed(2) };
      for (const [name, value] of Object.entries(set)) block.style.setProperty(name, value);
      return block;
    });
  }).flat());
}
pile();
addEventListener('resize', pile);
const touch = ({ target }) => { if (target.parentElement === floor && !still.matches && !target.classList.contains('jump')) { target.classList.add('jump'); setTimeout(() => target.classList.remove('jump'), 600); } };
floor.addEventListener('pointerover', touch);
floor.addEventListener('pointerdown', touch);

// ---------- the pictures: blocks fall into a drawing, cover the place, and fall away from the picture ----------
// b, y and w are the logo's colours. A dot is empty.
const SHAPES = {
  folder: ['bbbbb.......', 'bbbbbb......', 'yyyyyyyyyyyy', 'yyyyyyyyyyyy', 'yyyyywwyyyyy', 'yyyyywwyyyyy', 'yyyyyyyyyyyy', 'yyyyyyyyyyyy'],
  pencil: ['........bb..', '.......bbbb.', '......yybbb.', '.....yyyyb..', '....yyyyy...', '...yyyyy....', '..yyyyy.....', '.wwyyy......', '.wwwy.......', '.bww........'],
  pen: ['.....bb......', '....b..b.....', '....b..b..b..', '....b.b..b.b.', '....bb...b.b.', '..b.b...b..bb', '.b.bb..b.....', '..bb.bb......', '.............', 'yyyyyyyyyyyyy'],
  camera: ['....www.....', '...wwwww....', 'bbbbbbbbbbbb', 'bbbbyyyybbwb', 'bbbyy..yybbb', 'bbby....ybbb', 'bbbyy..yybbb', 'bbbbyyyybbbb', 'bbbbbbbbbbbb'],
  lock: ['...wwww...', '..ww..ww..', '..w....w..', '..w....w..', 'yyyyyyyyyy', 'yyyybbyyyy', 'yyyybbyyyy', 'yyyyybyyyy', 'yyyyyyyyyy'],
  rack: ['wwwwwwwwwwww', 'wbbwwwwwwyww', 'wwwwwwwwwwww', '............', 'bbbbbbbbbbbb', 'bwwbbbbbbybb', 'bbbbbbbbbbbb', '............', 'wwwwwwwwwwww', 'wbbwwwwwwyww', 'wwwwwwwwwwww'],
  shield: ['bbbbbyyyyy', 'bbbbbyyyyy', 'bbbbbyywyy', 'bbbbbywwyy', 'bwbbbwwyyy', 'bwwbwwyyyy', '.bwwwwyyy.', '.bbwwyyyy.', '..bbbyyy..', '...bbyy...', '....by....'],
};
const PAINT = { b: '#74aaff', y: '#ffc42e', w: '#f2f1ee' };
const drop3 = (t) => t * t * t;
const settle = (t) => 1 - (1 - t) ** 3;
const part = (now, from, long) => Math.min(1, Math.max(0, (now - from) / long));

/** Plays once in `show`, which holds the picture. The shape stays when there's no picture. */
function build(show, rows, done) {
  const stage = show.closest('section');
  const canvas = document.createElement('canvas');
  canvas.className = 'blocks';
  canvas.setAttribute('aria-hidden', 'true');
  show.append(canvas);
  const picture = show.querySelector(':scope > :not(canvas)');
  const box = show.getBoundingClientRect();
  const above = Math.max(0, box.top - stage.getBoundingClientRect().top) + 40;
  const [w, h] = [box.width, Math.min(box.height, innerHeight * 1.2)];
  const dense = Math.min(2, devicePixelRatio);
  canvas.width = w * dense;
  canvas.height = (h + above) * dense;
  canvas.style.cssText = `width:${w}px;height:${h + above}px;top:${-above}px`;
  const pen = canvas.getContext('2d');
  pen.scale(dense, dense);
  pen.translate(0, above);

  const wide = Math.max(...rows.map((r) => r.length));
  const size = Math.floor(Math.min((w * 0.62) / wide, (h * 0.68) / rows.length, 30));
  const [left, top] = [(w - size * wide) / 2, (h - size * rows.length) / 2];
  const blocks = rows.flatMap((row, y) => [...row].flatMap((c, x) => (PAINT[c]
    ? [{ x: left + x * size, y: top + y * size, color: PAINT[c], late: (rows.length - 1 - y) * 60 + ((x * 7 + y * 3) % 5) * 26 }] : [])));
  // The places that cover the picture: as many as there are blocks, or a few less.
  const across = Math.max(1, Math.floor(Math.sqrt((blocks.length * w) / h)));
  const down = Math.floor(blocks.length / across);
  const cell = [w / across, h / down];
  blocks.sort((a, b) => a.y - b.y || a.x - b.x).forEach((block, i) => {
    const n = i % (across * down);
    Object.assign(block, { cx: (n % across) * cell[0], cy: Math.floor(n / across) * cell[1], wait: (down - Math.floor(n / across)) * 35 + (((n * 13) % 7) * 18) });
  });

  const FALL = 480;
  const built = rows.length * 60 + 130 + FALL;
  const cover = built + 380;
  const covered = cover + 420;
  const end = covered + down * 35 + 130 + 620;
  let first;
  let opened = false;
  const open = () => { if (!opened) { opened = true; show.classList.replace('covered', 'opening'); done(); } };
  if (picture) show.classList.add('covered'); else done();
  function draw(time) {
    first ??= time;
    const now = time - first;
    pen.clearRect(0, -above, w, h + above);
    for (const b of blocks) {
      const fall = part(now, b.late, FALL);
      if (!fall) continue;
      const spread = picture ? settle(part(now, cover, 420)) : 0;
      const gone = picture ? drop3(part(now, covered + b.wait, 620)) : 0;
      // It lands, and gives a little.
      const land = part(now, b.late + FALL, 160);
      const x = b.x + (b.cx - b.x) * spread;
      let y = b.y - (1 - fall ** 2) * (b.y + above + size) - Math.sin(land * Math.PI) * size * 0.16;
      y += (b.cy - y) * spread + gone * (h + cell[1]);
      pen.fillStyle = b.color;
      pen.fillRect(x, y, size + (cell[0] - size) * spread - 1, size + (cell[1] - size) * spread - 1);
    }
    if (picture && now >= covered) open();
    if (now < (picture ? end : built + 200)) requestAnimationFrame(draw);
    else if (picture) { canvas.remove(); show.classList.remove('opening'); }
  }
  requestAnimationFrame(draw);
  // If the browser stops drawing, the picture is shown all the same.
  if (picture) setTimeout(open, end + 1500);
}

// ---------- everything else plays when it comes into view, and again when someone points at it ----------
const shows = all('.show');
const inShow = (el) => el.closest('.show');
const seen = new IntersectionObserver((entries) => {
  for (const { isIntersecting, target } of entries) {
    if (!isIntersecting) continue;
    seen.unobserve(target);
    if (target.matches('.show') && !still.matches) build(target, SHAPES[target.closest('section').dataset.shape], () => target.querySelectorAll('[data-play]').forEach(play));
    else play(target);
  }
}, { threshold: 0.3 });
for (const el of [...all('[data-play]'), floor, ...all('.words'), ...shows]) {
  const plays = el.matches('[data-play]');
  if (!still.matches) el.classList.add(el.matches('.show') && el.childElementCount ? 'covered' : 'wait');
  if (!plays || !inShow(el) || still.matches) seen.observe(el);
  if (!plays) continue;
  el.addEventListener('pointerenter', () => {
    const moving = el.getAnimations({ subtree: true }).some((a) => a.playState === 'running');
    if (!moving && !el.classList.contains('wait')) play(el);
  });
}

// ---------- the bar at the top, and the ruler: where on the page somebody is ----------
const [tabs, ruler] = [document.querySelector('.tabs'), document.querySelector('.ruler')];
const parts = [...tabs.children].map((link) => [link, document.querySelector(link.hash)]);
const mark = document.createElement('i');
tabs.prepend(mark);
function where() {
  const now = parts.findLast(([, el]) => el.getBoundingClientRect().top < innerHeight * 0.45)?.[0];
  for (const [link] of parts) if (link === now) link.setAttribute('aria-current', 'true'); else link.removeAttribute('aria-current');
  const [a, b] = [tabs, now?.firstChild].map((el) => el?.getBoundingClientRect());
  Object.assign(mark.style, b ? { opacity: 1, left: `${b.left - a.left}px`, top: `${b.top - a.top}px`, width: `${b.width}px`, height: `${b.height}px` } : { opacity: 0 });
  const room = document.documentElement.scrollHeight - innerHeight;
  ruler.style.setProperty('--y', `${-scrollY}px`);
  ruler.style.setProperty('--p', room > 0 ? Math.min(1, scrollY / room) : 0);
}
document.fonts.ready.then(where);
where();
