import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import type { Plugin } from 'vite';
import { readFileSync } from 'node:fs';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

/**
 * Boot splash: the app bundle is big, and evaluating it holds the main thread for a moment, which used
 * to freeze the splash's line drawing half way. In the built app the entry script is preloaded (fetched
 * and compiled in the background) and only run once the splash says the drawing is done
 * (window.__orionBootLoad in index.html; immediately when there is no splash).
 */
function deferEntryUntilSplashDrawn(): Plugin {
  return {
    name: 'hollo-defer-entry',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        return html.replace(/<script type="module" crossorigin src="([^"]+)"><\/script>/, (_m, src: string) =>
          `<link rel="modulepreload" crossorigin href="${src}">\n    <script>(window.__orionBootLoad || function (f) { f(); })(function () {` +
          ` var s = document.createElement('script'); s.type = 'module'; s.crossOrigin = ''; s.src = ${JSON.stringify(src)}; document.head.appendChild(s); });</script>`);
      },
    },
  };
}

/**
 * Installers never carry your private extensions: `vite build --mode dist` replaces src/personal with
 * nothing. Any other build keeps them and leaves a marker, so packaging it fails (scripts/before-pack.cjs).
 */
function personalExtensions(mode: string): Plugin {
  let included = false;
  return {
    name: 'hollo-personal-extensions',
    apply: 'build',
    enforce: 'pre',
    load(id) {
      if (!id.replace(/\\/g, '/').includes('/src/personal/')) return null;
      if (mode === 'dist') return 'export const extensions = [];';
      included = true;
      return null;
    },
    generateBundle() {
      if (included) this.emitFile({ type: 'asset', fileName: 'includes-personal.txt', source: 'This build has private extensions: do not package it.\n' });
    },
  };
}

export default defineConfig(({ mode }) => ({
  define: { __APP_VERSION__: JSON.stringify(version) },
  plugins: [personalExtensions(mode), react(), tailwindcss(), deferEntryUntilSplashDrawn()],
  base: './',
  server: {
    port: 5173,
    strictPort: true,
    // worktrees share the main checkout's node_modules (a symlink): let the dev server read its fonts
    fs: { allow: ['.', '../../node_modules'] },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 900,
  },
}));
