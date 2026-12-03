// The board on this machine, for development: the page as bin/build-page.mjs last built it
// (dist/site: npm run build), and the API, MCP and sign-in (cloud/auth-server.mjs) in this
// process, as cloud/server.mjs has them on the VPS behind the Worker.
//   node --env-file=<file> cloud/dev.mjs
// The file sets DATABASE_URL (a Postgres with pgvector of your own: README, Development),
// AUTH_SECRET (32 characters or more) and ADMIN_EMAIL; MEM_ISLAND_DEV_PORT changes the port (4848).
// Without MAIL_FROM no email goes, so a new account's code is in the table neon_auth.verification.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DIAGRAM_CSP } from '../core/csp.mjs';
import { appWithAuth, isApi, isAuth, send, toRequest } from './server.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SITE = path.join(ROOT, 'dist', 'site');
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};
// The pages' headers, as public/_headers gives them to Cloudflare.
export const PAGE_HEADERS = {
  'Content-Security-Policy':
    "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; " +
    "connect-src 'self'; frame-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-cache',
};
// A page's path, and the file it is: /login and /consent are the OAuth pages.
const PAGES = { '/': 'index.html', '/login': 'login.html', '/consent': 'consent.html', '/diagram': 'diagram.html' };

export async function startDev({ env = process.env, port = Number(env.MEM_ISLAND_DEV_PORT ?? 4848), log = console.log } = {}) {
  const origin = `http://localhost:${port}`;
  // With AUTH_SECRET, sign-in is here too (cloud/auth-server.mjs), as on the VPS.
  const { served: app, auth } = await appWithAuth({ ...env, APP_ORIGIN: env.APP_ORIGIN ?? origin }, log);
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, origin);
      if (isApi(url.pathname)) return await send(res, await app.fetch(toRequest(req, origin)));
      if (auth && isAuth(url.pathname)) return await send(res, await auth.handler(toRequest(req, origin)));
      if (isAuth(url.pathname)) return send(res, Response.json({ error: 'auth_not_configured' }, { status: 503 }));
      // The built page and public/'s files: a name, or one under assets/.
      const name = PAGES[url.pathname] ?? url.pathname.slice(1);
      if (req.method === 'GET' && /^(assets\/)?[A-Za-z0-9_.-]+\.[a-z0-9]+$/i.test(name) && !name.includes('..') && TYPES[path.extname(name)]) {
        const body = await readFile(path.join(SITE, name)).catch(() => null);
        if (body) {
          // The hidden page that draws diagrams has a policy of its own (MI-68).
          const own = url.pathname === '/diagram' ? { 'Content-Security-Policy': DIAGRAM_CSP } : {};
          res.writeHead(200, { 'Content-Type': TYPES[path.extname(name)], ...PAGE_HEADERS, ...own });
          return res.end(body);
        }
      }
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found');
    } catch (err) {
      log(`dev: ${err.stack ?? err}`);
      if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'text/plain' });
      res.end('Bad gateway');
    }
  });
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  log(`Mem-Island (cloud) on ${origin}/`);
  return {
    port: server.address().port,
    async close() {
      await new Promise((resolve) => server.close(resolve));
      await auth?.close();
      await app.db.close();
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await startDev();
}
