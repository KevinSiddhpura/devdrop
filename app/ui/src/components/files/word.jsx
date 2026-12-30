import { useEffect, useMemo, useRef, useState } from 'react';
import { DocxEditor } from '@eigenpal/docx-editor-react';
import '@eigenpal/docx-editor-react/styles.css';
import { Dots } from '@/components/common/pixels';
import { openDocument } from '@/lib/document';
import { selectText, useAll } from '@/lib/keys';
import { isDark, useSettings } from '@/lib/settings';

const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });

export function Word({ bytes, onReady, onChange, onError, readOnly }) {
  const editor = useRef(null), before = useRef(null);
  const box = useRef(null);
  // For reading, only the pages that are shown can be selected. The document itself is somewhere outside the window.
  useAll(box, () => {
    if (readOnly) { const pages = box.current.querySelector('.paged-editor__pages'); if (pages) selectText(pages); return; }
    const own = editor.current?.getEditorRef();
    if (own && before.current) { own.focus(); own.setSelection(0, own.getView().state.doc.content.size); }
  });
  const now = useRef(null);
  now.current = { onChange, onError };
  const [file, setFile] = useState(null);
  const [ready, setReady] = useState(false);
  const failed = (err) => now.current.onError(err?.title ? err : { title: 'This document can\'t be opened here', detail: String(err?.message ?? err), fix: 'It may be damaged. Download it, and open it with Word or LibreOffice.' });
  useSettings();
  useEffect(() => { try { setFile(openDocument(bytes)); } catch (err) { failed(err); } }, []);
  useEffect(() => {
    if (!file) return undefined;
    if (readOnly) { setReady(true); return undefined; }
    let here = true;
    // What the editor makes of the document by itself, to know later what was changed. Nobody can type until that's there.
    (async () => {
      for (let i = 0; here && i < 300; i++) {
        await pause(100);
        const made = editor.current?.getEditorRef() && await editor.current.save({ selective: false }).catch(() => null);
        if (!made || !here) continue;
        before.current = made;
        onReady(async () => {
          const after = await editor.current.save({ selective: false });
          if (!after) throw new Error('The editor has no document.');
          const { bytes: body, lost } = file.carry(before.current, after);
          return { body: new Blob([body]), lost };
        });
        setReady(true);
        return;
      }
      if (here) failed(new Error('It takes too long to open.'));
    })();
    return () => { here = false; };
  }, [file]);
  const dark = isDark();
  const screen = useMemo(() => file && (
    <DocxEditor ref={editor} documentBuffer={file.forEditor} mode={readOnly ? 'viewing' : 'editing'} readOnly={readOnly} author="Me" colorMode={dark ? 'dark' : 'light'} showFileOpen={false} showHelpMenu={false} documentNameEditable={false} showOutlineButton={false} className="absolute inset-0"
      onChange={() => { if (before.current) now.current.onChange(); }} onError={failed} />
  ), [file, dark]);
  return <>{screen && <div ref={box} inert={!ready} className="absolute inset-0">{screen}</div>}{!ready && <p className="absolute inset-0 z-10 flex items-start gap-3 bg-background p-6"><Dots />Opening…</p>}</>;
}
