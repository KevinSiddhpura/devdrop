// Plays each animation when it comes into view, and again when someone points at it or presses it.
// The movements are in style.css. Nothing is stored or sent.
const still = matchMedia('(prefers-reduced-motion: reduce)');

function play(el) {
  el.classList.remove('wait', 'play');
  if (still.matches) return;
  void el.offsetWidth; // Makes the browser start the animation from the beginning.
  el.classList.add('play');
}

const drop = document.querySelector('.drop');
const names = ['letter.docx', 'budget.xlsx', 'notes.md', 'photo.png'];
let next = 0;
play(drop);
drop.addEventListener('click', () => {
  next = (next + 1) % names.length;
  drop.querySelector('.file').textContent = names[next];
  play(drop);
});

const seen = new IntersectionObserver((entries) => {
  for (const { isIntersecting, target } of entries) {
    if (!isIntersecting) continue;
    seen.unobserve(target);
    play(target);
  }
}, { threshold: 0.4 });

for (const el of document.querySelectorAll('[data-play]')) {
  if (!still.matches) el.classList.add('wait');
  seen.observe(el);
  el.addEventListener('pointerenter', () => {
    const moving = el.getAnimations({ subtree: true }).some((a) => a.playState === 'running');
    if (!moving && !el.classList.contains('wait')) play(el);
  });
}
