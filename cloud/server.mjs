// The board as a server of its own (ADR-5, MI-57): the API, MCP, the live updates and the jobs
// (/internal/*) in one process, on a port of this machine alone. Nothing else is here: the
// Cloudflare Worker serves the page and passes /api, /mcp and /auth on, through the tunnel.
//   node cloud/server.mjs
// It is configured from its environment, as cloud/function.mjs says name by name; systemd gives
// it from a file only root reads (vps/mem-island.service, vps/env.example). Its own names:
//   DATABASE_URL        Postgres on this machine, as the database's owner
//   MEM_ISLAND_PORT     the port it listens on (8484)
//   MEM_ISLAND_BIND     the address it listens on (127.0.0.1): keep it this machine's alone
//   BACKUP_MARKER       the file the nightly backup touches when it is done (vps/backups/backup.sh):
//                       with it, the app watches the backups too (cloud/backups.mjs) and tells ALERT_EMAIL
//   AUTH_SECRET         sign-in inside the app, at /auth (cloud/auth-server.mjs, MI-60); without it
//                       /auth is not here and nobody signs in
//   ALERT_EMAIL         who hears that the disk is filling (cloud/disk.mjs): ADMIN_EMAIL unless set;
//                       DISK_ALERT_PERCENT how full that is (80), DISK_ALERT_PATH of which filesystem (/)
import http from 'node:http';
import { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';

/** The paths that are the app's: the API, MCP with its metadata, and the jobs. */
/** The paths that are sign-in's, where it is inside the app: /auth, and the authorization server's metadata. */
export const isAuth = (pathname) => pathname === '/auth' || pathname.startsWith('/auth/') || /^\/\.well-known\/(oauth-authorization-server|openid-configuration)(\/auth)?$/.test(pathname);

/**
 * Sign-in inside the app, where `env` has AUTH_SECRET, with the emails the app sends its codes by;
 * null without it. Loaded here, so that nothing else needs Better Auth's packages.
 */
export async function authFromEnv(env, { emails = null, log = console.log } = {}) {
  if (!env.AUTH_SECRET) return null;
  const { createAuth } = await import('./auth-server.mjs');
  return createAuth({
    databaseUrl: env.DATABASE_URL,
    secret: env.AUTH_SECRET,
    appOrigin: env.APP_ORIGIN,
    mcpOrigin: env.MCP_ORIGIN,
    github: { clientId: env.GITHUB_APP_CLIENT_ID, clientSecret: env.GITHUB_APP_CLIENT_SECRET },
    emails,
    log,
  });
}

export const isApi = (pathname) =>
  pathname.startsWith('/api/') || pathname === '/mcp' || pathname.startsWith('/.well-known/oauth-protected-resource') || pathname.startsWith('/internal/');

/** Node's request as a web Request, at `origin`. */
export function toRequest(req, origin) {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (Array.isArray(value)) for (const v of value) headers.append(name, v);
    else if (value !== undefined) headers.set(name, value);
  }
  const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : Readable.toWeb(req);
  return new Request(new URL(req.url, origin), { method: req.method, headers, body, ...(body ? { duplex: 'half' } : {}) });
}

/** A web Response into Node's: a stream (the live updates) ends when its reader goes. */
export async function send(res, response) {
  const headers = {};
  for (const [name, value] of response.headers) if (name !== 'set-cookie') headers[name] = value;
  const cookies = response.headers.getSetCookie();
  if (cookies.length) headers['set-cookie'] = cookies;
  res.writeHead(response.status, headers);
  if (!response.body) return res.end();
  const body = Readable.fromWeb(response.body);
  res.on('close', () => body.destroy());
  body.pipe(res);
}

/**
 * The app `env` names, with sign-in inside it where AUTH_SECRET is set: the two need each other
 * (the app verifies sign-in's tokens, sign-in sends its codes by the app's emails), so the emails
 * are handed over once the app is made.
 */
export async function appWithAuth(env, log = console.log) {
  const { appFromEnv } = await import('./function.mjs');
  const mail = { send: async () => 'skipped' };
  const auth = await authFromEnv(env, { emails: { send: (...args) => mail.send(...args) }, log });
  const served = appFromEnv(env, log, { auth });
  mail.send = served.emails.send;
  return { served, auth };
}

/**
 * Starts the server. `app` is for the tests; else it is made from `env`. Returns its port and
 * close(), which ends the open streams too.
 */
export async function startServer({ env = process.env, port = Number(env.MEM_ISLAND_PORT ?? 8484), bind = env.MEM_ISLAND_BIND || '127.0.0.1', log = console.log, app = null, auth: signIn = null } = {}) {
  if (!app && !env.DATABASE_URL) throw new Error('server: set DATABASE_URL');
  // Asked for here, so that what only needs toRequest and send (and the tests) loads without pg.
  const { served, auth } = app ? { served: app, auth: signIn } : await appWithAuth(env, log);
  // The machine's watches, where they are here (cloud/parts.mjs: the deploy's, ADR-27, MI-144).
  const { PARTS } = await import('./parts.mjs');
  const watches = PARTS.deploy;
  // The machine's disk (MI-56): an email to the operator when it is filling.
  const alertTo = env.ALERT_EMAIL || env.ADMIN_EMAIL;
  const unwatch =
    watches && !app && served.emails && alertTo
      ? watches.createDiskWatch({ emails: served.emails, to: alertTo, path: env.DISK_ALERT_PATH || '/', limit: Number(env.DISK_ALERT_PERCENT) || 80, log }).start()
      : null;
  // The backups (MI-61): an email to the operator when archiving stops or the nightly backup is late.
  const unwatchBackups =
    watches && !app && served.emails && alertTo && env.BACKUP_MARKER ? watches.createBackupWatch({ db: served.db, emails: served.emails, to: alertTo, marker: env.BACKUP_MARKER, log }).start() : null;
  const server = http.createServer(async (req, res) => {
    const origin = `http://${bind === '127.0.0.1' ? 'localhost' : bind}:${server.address().port}`;
    try {
      const { pathname } = new URL(req.url, origin);
      if (isApi(pathname)) return await send(res, await served.fetch(toRequest(req, origin)));
      if (auth && isAuth(pathname)) return await send(res, await auth.handler(toRequest(req, origin)));
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end('{"error":"not_found"}');
    } catch (err) {
      log(`server: ${err.stack ?? err}`);
      if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end('{"error":"bad_gateway"}');
    }
  });
  // What passes requests on (cloudflared) keeps its connections open between them, longer than
  // Node's five seconds: a connection closed under it would be a 502 now and then.
  server.keepAliveTimeout = 120_000;
  server.headersTimeout = 125_000;
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, bind, resolve);
  });
  log(`Mem-Island (server) on ${bind}:${server.address().port}`);
  return {
    port: server.address().port,
    async close() {
      unwatch?.();
      unwatchBackups?.();
      const closed = new Promise((resolve) => server.close(resolve));
      // The live updates never end by themselves.
      server.closeAllConnections();
      await closed;
      await auth?.close();
      await served.db?.close();
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const running = await startServer();
  // systemd stops it with SIGTERM: end the streams and the pool, then go.
  for (const signal of ['SIGTERM', 'SIGINT']) {
    process.once(signal, () => {
      running.close().then(
        () => process.exit(0),
        () => process.exit(1),
      );
    });
  }
}
