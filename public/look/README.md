What shows PDFs, Word files and workbooks on the page of a link. It runs in the visitor's browser, so these are copies and not packages: the server would otherwise need about 60 MB for them.

- `look.js` is DevDrop's own.
- `pdf.min.mjs`, `pdf.worker.min.mjs`, `fonts/` and `wasm/` come from [pdfjs-dist](https://www.npmjs.com/package/pdfjs-dist) 6.5.438, the same version as in `app/ui`. A test says when they differ.
- `docx-preview.min.js` is [docx-preview](https://www.npmjs.com/package/docx-preview) 0.4.1, and `jszip.min.js` is [JSZip](https://www.npmjs.com/package/jszip) 3.10.2.

The licences are next to them.
