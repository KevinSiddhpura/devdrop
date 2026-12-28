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
const ask = () => { frame ||= requestAnimationFrame(() => { frame = 0; look(); }); };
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

// ---------- everything else plays when it comes into view, and again when someone points at it ----------
const seen = new IntersectionObserver((entries) => {
  for (const { isIntersecting, target } of entries) {
    if (!isIntersecting) continue;
    seen.unobserve(target);
    play(target);
  }
}, { threshold: 0.35 });
for (const el of [...all('[data-play]'), floor]) {
  if (!still.matches) el.classList.add('wait');
  seen.observe(el);
  if (el === floor) continue;
  el.addEventListener('pointerenter', () => {
    const moving = el.getAnimations({ subtree: true }).some((a) => a.playState === 'running');
    if (!moving && !el.classList.contains('wait')) play(el);
  });
}
