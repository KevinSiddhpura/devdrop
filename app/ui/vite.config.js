import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The built files go to ../public. They're made for every release and aren't kept in the project.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  // The spreadsheet screen is built for the engine that can't read Excel files. This one is the same, and can.
  resolve: { alias: [{ find: /^@ironcalc\/wasm$/, replacement: '@ironcalc/wasm-xlsx' }, { find: /^@\//, replacement: `${path.resolve(import.meta.dirname, 'src')}/` }] },
  build: { outDir: '../public', emptyOutDir: true, assetsInlineLimit: 0 },
});
