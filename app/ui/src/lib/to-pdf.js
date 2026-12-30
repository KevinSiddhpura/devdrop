// Turns a document of nearly any kind into a PDF, on this computer. LibreOffice does it, inside the page: it can't reach other files, or the internet.
import { ending } from '@/lib/files';

const TIME = 120_000;
let queue = Promise.resolve();

/** LibreOffice takes anything it doesn't know for text, and shows a page of nonsense. */
function isDocument(bytes) {
  const [a, b] = bytes;
  if (a === 0xd0 && b === 0xcf) { // Programs from before 2007. Its first page says where the lists of its contents are, and with a part missing, they often are too.
    if (bytes.length < 1536) return false;
    const view = new DataView(bytes.buffer, bytes.byteOffset), page = 2 ** view.getUint16(30, true);
    const lists = [view.getUint32(48, true)];
    for (let i = 76; i < 512; i += 4) if (view.getUint32(i, true) < 0xfffffff0) lists.push(view.getUint32(i, true));
    return lists.every((n) => (n + 1) * page < bytes.length);
  }
  if (a === 0x50 && b === 0x4b) { // A zip archive, which has its list at the end.
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 66_000); i--) if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 5 && bytes[i + 3] === 6) return true;
    return false;
  }
  if (a === 0xff && b === 0x57) return true; // WordPerfect
  return bytes.length > 0 && !/[\0-\x08]/.test(new TextDecoder().decode(bytes.subarray(0, 4096)));
}
/** Every document gets its own LibreOffice, which is gone afterwards. It needs much memory, and one document can't disturb the next. */
function turn(name, bytes, to) {
  let worker, timer;
  return new Promise((done, fail) => {
    if (!isDocument(bytes)) throw { title: 'This document can\'t be shown here', detail: 'What\'s in it isn\'t a document.', fix: 'It may be damaged. Download it, and try another program.' };
    const not = (detail) => fail({ title: 'This document can\'t be shown here', detail, fix: 'It may be damaged or have a password. Download it, and open it with another program.' });
    timer = setTimeout(() => not('It takes too long to open.'), TIME);
    worker = new Worker('/office/worker.js');
    worker.onmessage = ({ data: { made, problem } }) => {
      if (made) done(made);
      else if (/is missing|dsoffice/.test(problem)) fail({ title: 'This copy of DevDrop can\'t show this kind of document', fix: 'Get the newest DevDrop from its website, or download the document and open it with another program.' });
      else not(problem);
    };
    worker.onerror = (e) => { e.preventDefault(); not(e.message); };
    worker.postMessage({ ending: ending(name), bytes, to });
  }).finally(() => { clearTimeout(timer); worker?.terminate(); });
}
/** `to` is 'pdf', or 'docx' and 'xlsx' for a copy that can be edited. One after another, because each needs much memory. */
export function convert(name, bytes, to = 'pdf') {
  const mine = queue.then(() => turn(name, bytes, to));
  queue = mine.catch(() => {});
  return mine;
}
