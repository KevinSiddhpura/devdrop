// What the keyboard does. Pages and documents only say what can be done with them. Where the keys belong to a text that's being typed, they're left alone.
import { useEffect, useRef } from 'react';

export const isCtrl = (e) => (e.ctrlKey || e.metaKey) && !e.altKey;
/** A text box. The checkboxes in a list aren't one. */
export const inField = (el) => Boolean(el.closest?.('input:not([type=checkbox], [type=radio]), textarea, select'));
/** An editor, which has keys of its own for nearly everything. */
export const inEditor = (el) => Boolean(el.closest?.('[contenteditable=true], .cm-editor, [data-keys]'));
/** The window or menu above the page, while there is one. */
export const above = () => [...document.querySelectorAll('[role=dialog], [role=alertdialog], [role=menu]')].at(-1);

/** Calls `run` for keys that are meant for the page: nothing is being typed, and nothing is open above it. */
export function useKeys(run) {
  const now = useRef(run);
  now.current = run;
  useEffect(() => {
    const press = (e) => { if (!e.defaultPrevented && !e.isComposing && !inField(e.target) && !inEditor(e.target) && !above()) now.current(e); };
    document.addEventListener('keydown', press);
    return () => document.removeEventListener('keydown', press);
  }, []);
}

const all = new Set();
/** Says what Ctrl+A does as long as `box` is on the screen: ticks a list, or selects the text of a document. */
export function useAll(box, run) {
  const now = useRef(run);
  now.current = run;
  useEffect(() => {
    const one = { box, run: () => now.current() };
    all.add(one);
    return () => { all.delete(one); };
  }, []);
}
export function chooseAll() {
  const top = above();
  const one = [...all].find(({ box }) => box.current?.checkVisibility() && (!top || top.contains(box.current)));
  one?.run();
}
export const selectText = (el) => window.getSelection().selectAllChildren(el);
/** Puts the keyboard on the page itself, for example after everything was ticked. */
export const toPage = () => document.getElementById('main')?.focus({ preventScroll: true });
