#!/usr/bin/env node
// Builds what the Worker serves into dist/site: the page in web/ (React and Mantine, by Vite),
// then public/ as it is beside it (the OAuth pages, the brand's icons and lockup, and _headers).
//   node bin/build-page.mjs        (npm run build; wrangler deploy runs it first)
import { cpSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const site = path.join(root, 'dist', 'site');

// public/ must not hold a file the build makes.
for (const name of ['index.html', 'assets', 'scheme.js']) {
  if (existsSync(path.join(root, 'public', name))) throw new Error(`public/${name} would replace the page's own`);
}
await build({ configFile: path.join(root, 'vite.config.mjs') });
cpSync(path.join(root, 'public'), site, { recursive: true });
console.log('dist/site/ (the page, and public/)');
