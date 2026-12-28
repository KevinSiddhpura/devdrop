import fs from 'node:fs';
import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/** What the PDF reader only loads for certain files: fonts, letters of Asian languages, and pictures in rare formats. */
const forPdf = { name: 'for-pdf', closeBundle() { for (const dir of ['cmaps', 'iccs', 'standard_fonts', 'wasm']) fs.cpSync(path.join(import.meta.dirname, 'node_modules/pdfjs-dist', dir), path.resolve(import.meta.dirname, '../public/pdf', dir), { recursive: true }); } };

// The built files go to ../public. They're made for every release and aren't kept in the project.
export default defineConfig({
  plugins: [react(), tailwindcss(), forPdf],
  // The spreadsheet screen is built for the engine that can't read Excel files. This one is the same, and can.
  resolve: { alias: [{ find: /^@ironcalc\/wasm$/, replacement: '@ironcalc/wasm-xlsx' }, { find: /^@\//, replacement: `${path.resolve(import.meta.dirname, 'src')}/` }] },
  build: { outDir: '../public', emptyOutDir: true, assetsInlineLimit: 0 },
});
