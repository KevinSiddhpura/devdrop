// The bar that records a part of the screen. What it records goes to the file bit by bit, so its length doesn't matter for the memory.
const { devdrop: main } = window; // A second devdrop would clash with that one.
const $ = (id) => document.getElementById(id);
const PICTURES = 30; // A second.
const [WIDEST, HIGHEST] = [2560, 1440]; // More would be too much work for most computers.
const LONGEST = 60 * 60; // Seconds. Somebody may forget that it's running.
const FORMATS = ['video/mp4;codecs=avc1', 'video/mp4'];

async function record({ id, part }) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: id, maxWidth: 16384, maxHeight: 16384, maxFrameRate: PICTURES } } });
  const video = Object.assign(document.createElement('video'), { srcObject: stream, muted: true });
  await video.play();
  const from = { x: Math.round(part.x * video.videoWidth), y: Math.round(part.y * video.videoHeight), width: Math.max(2, Math.round(part.width * video.videoWidth)), height: Math.max(2, Math.round(part.height * video.videoHeight)) };
  const scale = Math.min(1, WIDEST / from.width, HIGHEST / from.height);
  const even = (n) => Math.max(2, Math.floor((n * scale) / 2) * 2); // The format only knows even sizes.
  const canvas = Object.assign(document.createElement('canvas'), { width: even(from.width), height: even(from.height) });
  const ctx = canvas.getContext('2d', { alpha: false });
  const draw = () => ctx.drawImage(video, from.x, from.y, from.width, from.height, 0, 0, canvas.width, canvas.height);
  draw();
  const mimeType = FORMATS.find((f) => MediaRecorder.isTypeSupported(f));
  if (!mimeType) throw new Error('This computer can\'t make films.');
  const recorder = new MediaRecorder(canvas.captureStream(PICTURES), { mimeType, videoBitsPerSecond: Math.min(10e6, Math.max(1.5e6, canvas.width * canvas.height * PICTURES * 0.08)) });
  let sending = Promise.resolve();
  let dropped = false;
  recorder.ondataavailable = (e) => { sending = sending.then(async () => { if (e.data.size && !dropped) main.recorded(new Uint8Array(await e.data.arrayBuffer())); }); };
  const end = new Promise((done) => {
    recorder.onstop = () => done(null);
    recorder.onerror = (e) => done(e.error?.message ?? 'The film couldn\'t be made.');
  });
  recorder.start(1000);
  const drawing = setInterval(draw, 1000 / PICTURES);
  const start = performance.now();
  const stop = () => { if (recorder.state !== 'inactive') recorder.stop(); };
  const show = () => {
    const s = Math.floor((performance.now() - start) / 1000);
    $('time').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    if (s >= LONGEST) stop();
  };
  show();
  const clock = setInterval(show, 250);
  document.body.classList.add('on');
  $('stop').onclick = stop;
  $('drop').onclick = () => { dropped = true; stop(); };
  main.onStop(stop);
  stream.getVideoTracks()[0].onended = stop; // Its screen was unplugged.
  const problem = await end;
  clearInterval(drawing); clearInterval(clock);
  for (const track of stream.getTracks()) track.stop();
  await sending;
  if (dropped) window.close(); else main.recordEnd(problem);
}
$('drop').onclick = () => window.close();
main.recorder().then((about) => (about ? record(about) : window.close())).catch((err) => main.recordEnd(`${err.name}: ${err.message}`));
