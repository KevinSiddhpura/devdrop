import { useEffect, useRef } from 'react';
import { defaultHighlightStyle, HighlightStyle, indentUnit, LanguageDescription, syntaxHighlighting } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import { Compartment, EditorState } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { indentWithTab } from '@codemirror/commands';
import { tags } from '@lezer/highlight';
import { basicSetup } from 'codemirror';
import { useAll } from '@/lib/keys';

// The colours are the ones of the app, so they change along with light, dark and high contrast.
const theme = EditorView.theme({
  '&': { height: '100%', color: 'var(--foreground)', backgroundColor: 'var(--background)', fontSize: '.9375rem' },
  '.cm-scroller': { fontFamily: 'var(--label-font)', lineHeight: '1.7' },
  '.cm-content': { caretColor: 'var(--foreground)', padding: '.75rem 0' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--foreground)' },
  '.cm-gutters': { backgroundColor: 'var(--background)', color: 'var(--muted-foreground)', borderRight: '1px solid var(--border)' },
  '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'var(--raised)' },
  '&.cm-focused': { outline: 'none' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection': { backgroundColor: 'color-mix(in srgb, var(--to) 35%, transparent) !important' },
  '.cm-panels, .cm-tooltip': { backgroundColor: 'var(--raised)', color: 'var(--foreground)', borderColor: 'var(--border)' },
  '.cm-textfield, .cm-button': { backgroundColor: 'var(--background)', backgroundImage: 'none', color: 'var(--foreground)', border: '1px solid var(--input)', borderRadius: 0 },
  '.cm-foldPlaceholder': { backgroundColor: 'var(--muted)', color: 'var(--foreground)', border: 0 },
});
const colours = HighlightStyle.define([
  { tag: [tags.keyword, tags.operatorKeyword, tags.modifier], color: 'var(--violet)' }, { tag: [tags.string, tags.special(tags.string), tags.regexp], color: 'var(--good)' }, { tag: [tags.number, tags.bool, tags.null, tags.atom], color: 'var(--from)' },
  { tag: [tags.comment, tags.quote], color: 'var(--muted-foreground)', fontStyle: 'italic' }, { tag: [tags.propertyName, tags.attributeName, tags.definition(tags.variableName), tags.function(tags.variableName)], color: 'var(--to)' }, { tag: [tags.typeName, tags.className, tags.tagName], color: 'var(--rose)' },
  { tag: tags.heading, fontWeight: '700', color: 'var(--to)' }, { tag: tags.strong, fontWeight: '700' }, { tag: tags.emphasis, fontStyle: 'italic' }, { tag: [tags.link, tags.url], color: 'var(--teal)', textDecoration: 'underline' }, { tag: tags.invalid, color: 'var(--destructive)' },
]);

/** A box for text and code. `onReady` gets a function that returns the text as it would be saved. */
export function Code({ name, text, separator, onReady, onChange, onSave, readOnly }) {
  const place = useRef(null);
  const now = useRef({});
  const editor = useRef(null);
  useAll(place, () => { const view = editor.current; view.focus(); view.dispatch({ selection: { anchor: 0, head: view.state.doc.length } }); });
  now.current = { onChange, onSave };
  useEffect(() => {
    const language = new Compartment();
    const view = new EditorView({
      parent: place.current,
      state: EditorState.create({ doc: text, extensions: [
        // Only these count as the end of a line, so a file is saved with exactly the ones it had.
        EditorState.lineSeparator.of(separator), basicSetup, EditorView.lineWrapping, indentUnit.of('  '), theme, syntaxHighlighting(colours), syntaxHighlighting(defaultHighlightStyle, { fallback: true }), language.of([]),
        keymap.of([{ key: 'Mod-s', preventDefault: true, run: () => { now.current.onSave?.(); return true; } }, indentWithTab]),
        EditorView.contentAttributes.of({ 'aria-label': `The text of ${name}. Press Escape, then Tab, to leave it.` }),
        EditorView.updateListener.of((u) => { if (u.docChanged) now.current.onChange?.(); }),
        ...(readOnly ? [EditorState.readOnly.of(true), EditorView.editable.of(false), EditorView.contentAttributes.of({ tabindex: '0' })] : []),
      ] }),
    });
    editor.current = view;
    let here = true;
    LanguageDescription.matchFilename(languages, name)?.load().then((support) => { if (here) view.dispatch({ effects: language.reconfigure(support) }); }, () => {});
    if (!readOnly) { onReady(() => view.state.sliceDoc()); view.focus(); }
    return () => { here = false; view.destroy(); };
  }, []);
  return <div ref={place} className="h-full min-h-80 min-w-0 overflow-hidden" />;
}
