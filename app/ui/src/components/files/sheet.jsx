import { useEffect, useMemo, useRef, useState } from 'react';
import { darkThemeVariables, init, IronCalc } from '@ironcalc/workbook';
import '@ironcalc/workbook/style.css';
import { Dots } from '@/components/common/pixels';
import { listed } from '@/lib/format';
import { isDark, useSettings } from '@/lib/settings';
import { openWorkbook, wasm } from '@/lib/workbook';

// See index.css: the sheet stays white, and everything around it is dark.
const DARK = { ...darkThemeVariables, '--palette-common-white': '#fff', '--palette-common-black': '#1b1c1f', '--palette-sheet-grid-color': '#e0e0e0', '--palette-sheet-default-text-color': '#1b1c1f', '--palette-sheet-grid-separator-color': '#c4c4c4' };

export function Sheet({ bytes, onReady, onChange, onNote, onError, readOnly }) {
  const [book, setBook] = useState(null);
  const now = useRef(onChange);
  now.current = onChange;
  useSettings();
  useEffect(() => {
    let here = true, timer;
    init({ module_or_path: wasm }).then(() => openWorkbook(bytes)).then((opened) => {
      if (!here) return;
      setBook(opened);
      if (readOnly) return;
      // The engine doesn't say when something changes, so it's asked.
      const look = () => { if (opened.changed()) now.current(); };
      timer = setInterval(look, 250);
      onReady(async () => {
        // A cell that's still being typed in takes the text once it loses the focus.
        document.activeElement?.blur?.();
        await new Promise((r) => { setTimeout(r, 30); });
        look();
        const { bytes: body, lost } = opened.save();
        return { body: new Blob([body]), lost };
      });
      const about = [opened.hidden.length && `This workbook has ${listed(opened.hidden)}, which DevDrop doesn't show. They stay in the file when you save.`, opened.unknown && 'Some formulas can\'t be worked out here and show an error. They are kept, and still work in Excel.'].filter(Boolean);
      if (about.length) onNote(about.join(' '));
    }, (err) => { if (here) onError(err.title ? err : { title: 'The spreadsheet editor didn\'t start', detail: String(err?.message ?? err) }); });
    return () => { here = false; clearInterval(timer); };
  }, []);
  const dark = isDark();
  // It forgets the clipboard and what's being typed when it's drawn anew, so that only happens for another theme.
  const screen = useMemo(() => book && <IronCalc model={book.model} themeVariables={dark ? DARK : undefined} canEdit={!readOnly} />, [book, dark]);
  if (!book) return <p className="flex items-center gap-3 p-6"><Dots />Opening…</p>;
  return <div data-keys="" className="absolute inset-0">{screen}</div>;
}
