// Small pictures of documents, kept on this computer, because making one takes a while. They're gone when their connection is removed.
const MOST = 500;
const opened = new Promise((done, fail) => {
  const ask = indexedDB.open('devdrop-pictures', 1);
  ask.onupgradeneeded = () => ask.result.createObjectStore('pictures').createIndex('at', 'at');
  ask.onsuccess = () => done(ask.result);
  ask.onerror = () => fail(ask.error);
});
opened.catch(() => {}); // Then they're made again each time.
const run = async (mode, work) => {
  const store = (await opened).transaction('pictures', mode).objectStore('pictures');
  const ask = work(store);
  return new Promise((done, fail) => { ask.onsuccess = () => done(ask.result); ask.onerror = () => fail(ask.error); });
};
/** { blob }, where blob is null for a document that has no picture, or undefined when it isn't known yet. */
export const kept = (key) => run('readonly', (s) => s.get(key)).catch(() => undefined);
export async function keep(key, blob) {
  try {
    await run('readwrite', (s) => s.put({ blob, at: Date.now() }, key));
    const extra = (await run('readonly', (s) => s.count())) - MOST;
    if (extra > 0) for (const old of await run('readonly', (s) => s.index('at').getAllKeys(null, extra))) await run('readwrite', (s) => s.delete(old));
  } catch { /* fine */ }
}
export const forgetPictures = (id) => run('readwrite', (s) => s.delete(IDBKeyRange.bound(`${id}/`, `${id}/\uffff`))).catch(() => {});
