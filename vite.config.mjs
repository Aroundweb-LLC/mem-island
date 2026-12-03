// The board's page: web/, built by bin/build-page.mjs into dist/site/, beside a copy of public/
// (the OAuth pages, the icon and _headers). The Worker serves dist/site.
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const web = (file) => fileURLToPath(new URL(`web/${file}`, import.meta.url));

// This build's id (MI-161): in the page as __BUILD__, and in /version.json beside it, which a page
// opened before the next deploy reads to learn that a newer version is out (web/version.js).
const BUILD = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const version = {
  name: 'mem-island-version',
  apply: 'build',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'version.json', source: `${JSON.stringify({ build: BUILD })}\n` });
  },
};

export default defineConfig(({ command }) => ({
  root: 'web',
  base: '/',
  publicDir: 'static',
  logLevel: 'warn',
  plugins: [version],
  // Only where Vite builds the page: its dev server and the tests have no build to compare.
  define: command === 'build' ? { __BUILD__: JSON.stringify(BUILD) } : {},
  build: {
    outDir: '../dist/site',
    emptyOutDir: true,
    // A file the page's Content-Security-Policy allows: never inlined into the HTML.
    assetsInlineLimit: 0,
    // React and Mantine in one file, some 190 kB compressed; the schedule and the document
    // editor load on their own when first opened.
    chunkSizeWarningLimit: 800,
    rolldownOptions: {
      // The page, and the hidden page it draws its diagrams in (MI-68), Mermaid's alone.
      input: { index: web('index.html'), diagram: web('diagram.html') },
      // Mantine marks its modules "use client" for React Server Components, which a page in the
      // browser has no use for: nothing to warn about. @mantine/schedule reads rrule's exports
      // both ways, CommonJS and ESM: one of them is undefined, as it expects.
      onLog(level, log, handler) {
        if (log.code === 'MODULE_LEVEL_DIRECTIVE') return;
        if (log.code === 'IMPORT_IS_UNDEFINED' && String(log.id ?? log.message).includes('@mantine/schedule')) return;
        handler(level, log);
      },
    },
  },
}));
