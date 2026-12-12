import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  publicDir: false,
  esbuild: { jsx: 'automatic' },
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    outDir: 'web/generated',
    lib: {
      entry: fileURLToPath(new URL('./src/renderer/features/canvas/CanvasToolbar.tsx', import.meta.url)),
      formats: ['es'],
      fileName: () => 'canvas-toolbar.mjs',
    },
  },
});
