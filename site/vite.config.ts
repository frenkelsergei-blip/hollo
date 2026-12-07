import { defineConfig } from 'vite';
import path from 'path';

// npm run build:site → docs/assets/companion.js (the website's live companion)
export default defineConfig({
  publicDir: false,
  build: {
    outDir: path.resolve(__dirname, '../docs/assets'),
    emptyOutDir: false,
    lib: { entry: path.resolve(__dirname, 'companion-entry.ts'), name: 'HolloCompanion', formats: ['iife'], fileName: () => 'companion.js' },
    minify: true,
  },
});
