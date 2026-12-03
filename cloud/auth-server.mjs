// Sign-in inside the app (ADR-5, MI-60): Better Auth, the open-source package Neon Auth runs as
// Managed Better Auth, at /auth on the page's origin and over the same tables, the schema
// neon_auth. What Neon Auth did on Neon, this does on the VPS:
//   email and password, an address verified by a code, a reset by a code, which ends every session
//   GitHub, through the Mem-Island GitHub App's client id and secret (MI-18)
//   the codes as Mem-Island's own emails (cloud/emails.mjs, MI-44), with no webhook between
//   short tokens for the page (GET /auth/token), signed with EdDSA keys kept in neon_auth.jwks
//   the OAuth server agents sign in through for MCP: the login and consent pages (public/), and
//   clients known by their metadata document (CIMD), as on Neon, or that register themselves
//   (RFC 7591, MI-174), as most MCP clients do: openly, rate-limited, and pruned unused
// cloud/server.mjs and cloud/dev.mjs make it where AUTH_SECRET is set.
//   AUTH_SECRET     signs the cookies and encrypts the signing keys: 32 bytes or more, the app's own,
//                   never printed. Changing it ends every session and wants new signing keys
//   GITHUB_APP_CLIENT_ID, GITHUB_APP_CLIENT_SECRET   sign-in with GitHub; without them, none
import { createPublicKey } from 'node:crypto';
import { cimd } from '@better-auth/cimd';
import { fetchClientMetadataResource } from '@better-auth/cimd/node';
import { oauthProvider } from '@better-auth/oauth-provider';
import { betterAuth } from 'better-auth';
import { getMigrations } from 'better-auth/db/migration';
import { emailOTP, jwt } from 'better-auth/plugins';
import pg from 'pg';
import { verifyFull } from './db.mjs';

/** Where Better Auth is served, under the page's origin. */
export const AUTH_PATH = '/auth';
/** The schema its tables are in: Neon Auth's name for it, kept. */
export const AUTH_SCHEMA = 'neon_auth';
// The emails' kinds (core/emails.mjs) for the codes Better Auth asks for.
const CODE_EMAILS = { 'email-verification': 'verify_email', 'forget-password': 'reset_password', 'sign-in': 'sign_in_code' };
// How long a code lasts, in seconds, as on Neon.
const CODE_SECONDS = 300;
// How long a client that registered itself and never got a token is kept (MI-174).
export const UNUSED_CLIENT_DAYS = 7;

/** The paths at the origin's root that are the authorization server's metadata (RFC 8414, OpenID). */
export const isAuthMetadata = (pathname) => /^\/\.well-known\/(oauth-authorization-server|openid-configuration)(\/auth)?$/.test(pathname);

/**
 * The request without Cloudflare Access's own cookies (CF_Authorization and its kin), which Access
 * adds to what it lets through to the origin (MI-59). Better Auth takes any cookie for a browser's
 * and then wants an Origin, which an agent's call for its tokens has none of (MI-62: every agent's
 * sign-in to MCP was refused, MISSING_OR_NULL_ORIGIN). The browser's own cookies stay.
 */
export function withoutAccessCookies(request) {
  const cookie = request.headers.get('cookie');
  if (!cookie || !/(^|;\s*)CF_/.test(cookie)) return request;
  const kept = cookie.split(/;\s*/).filter((pair) => pair && !pair.startsWith('CF_'));
  const headers = new Headers(request.headers);
  if (kept.length) headers.set('cookie', kept.join('; '));
  else headers.delete('cookie');
  return new Request(request, { headers });
}

/**
 * Better Auth for this app: `handler(request)` answers everything under /auth and the metadata at
 * the root, `keys(kid)` gives the public keys its tokens are signed with (for cloud/api.mjs, from
 * the table, with no request to itself), and `close()` ends its pool.
 */
export function createAuth({ databaseUrl, secret, appOrigin, mcpOrigin = '', github = null, emails = null, log = () => {} }) {
  if (!secret || secret.length < 32) throw new Error('auth: AUTH_SECRET must be 32 characters or more');
  const origin = String(appOrigin ?? '').replace(/\/+$/, '');
  if (!origin) throw new Error('auth: set APP_ORIGIN');
  const mcpResource = `${String(mcpOrigin || origin).replace(/\/+$/, '')}/mcp`;
  // Its own few connections, with its tables' schema first on their path.
  const pool = new pg.Pool({ connectionString: verifyFull(databaseUrl), max: 4, idleTimeoutMillis: 10_000, options: `-c search_path=${AUTH_SCHEMA}` });
  pool.on('error', () => {});

  /** A code by email, from Mem-Island's own template. Never throws: Better Auth must not learn from it whether the address exists. */
  async function sendCode({ email, otp, type }) {
    const kind = CODE_EMAILS[type];
    if (!kind || !emails) return log(`auth: a code of type ${type} was not sent`);
    // At a sign-up the code is asked for before the account's row is there: look again, briefly.
    let rows = [];
    for (let tries = 0; tries < (type === 'email-verification' ? 4 : 1) && !rows.length; tries += 1) {
      if (tries) await new Promise((resolve) => setTimeout(resolve, 150));
      ({ rows } = await pool.query('select name from "user" where email = $1', [email]).catch(() => ({ rows: [] })));
    }
    const name = String(rows[0]?.name ?? '').trim() || email.split('@')[0];
    const status = await emails.send(kind, email, { name, code: otp, minutes: String(CODE_SECONDS / 60) });
    if (status !== 'sent') log(`auth: the ${kind} code was not sent: ${status}`);
  }

  const auth = betterAuth({
    appName: 'Mem-Island',
    baseURL: origin,
    basePath: AUTH_PATH,
    secret,
    database: pool,
    trustedOrigins: [origin],
    // The tables have uuid ids, as Neon Auth made them.
    advanced: {
      database: { generateId: 'uuid' },
      // The client's address as the Worker says it (cloud/proxy.mjs), never the browser's.
      ipAddress: { ipAddressHeaders: ['x-mem-island-address'] },
    },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      revokeSessionsOnPasswordReset: true,
    },
    emailVerification: { sendOnSignUp: true, sendOnSignIn: true, autoSignInAfterVerification: true },
    socialProviders: github?.clientId && github?.clientSecret ? { github: { clientId: github.clientId, clientSecret: github.clientSecret } } : {},
    plugins: [
      emailOTP({ overrideDefaultEmailVerification: true, sendVerificationOnSignUp: true, expiresIn: CODE_SECONDS, sendVerificationOTP: (data) => void sendCode(data).catch((err) => log(`auth: ${err.message}`)) }),
      jwt({ jwks: { keyPairConfig: { alg: 'EdDSA', crv: 'Ed25519' } } }),
      oauthProvider({
        loginPage: `${origin}/login`,
        consentPage: `${origin}/consent`,
        resources: [mcpResource],
        // A client first seen by its metadata document, or that registers itself, may ask for MCP's tokens.
        clientRegistrationDefaultResources: [mcpResource],
        // Most MCP clients register themselves before anyone signs in (RFC 7591, MI-174), beside those
        // known by their metadata document. Such a client's name is its own claim: the consent page says so.
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
        // A program on the person's computer is told by its redirect URIs (RFC 8252): http on a loopback
        // host alone, https elsewhere, or a private-use scheme (Cursor's cursor://…).
        clientRegistrationDefaultApplicationType: 'infer',
        // An open endpoint: a few registrations an hour from one address (where Better Auth limits, in
        // production), and the daily cleanup removes the clients that never got a token (pruneClients).
        rateLimit: { register: { window: 3600, max: 10 } },
      }),
      cimd({ fetchClientMetadataResource }),
    ],
    logger: { level: 'warn', log: (level, message, ...rest) => log(`auth: ${level}: ${message}${rest.length ? ` ${rest.map((r) => (r instanceof Error ? r.message : JSON.stringify(r))).join(' ')}` : ''}`) },
    telemetry: { enabled: false },
  });

  // The public keys, by id, read again at most once a minute for an id not seen yet.
  let known = new Map();
  let readAt = 0;
  async function keys(kid = '') {
    if (!known.has(kid) && Date.now() - readAt > 60_000) {
      readAt = Date.now();
      const { rows } = await pool.query('select id, "publicKey" from jwks');
      const next = new Map();
      for (const row of rows) {
        try {
          next.set(row.id, createPublicKey({ key: JSON.parse(row.publicKey), format: 'jwk' }));
        } catch {
          // A key Node cannot use is left out.
        }
      }
      known = next;
    }
    return known.get(kid) ?? null;
  }

  /**
   * What sign-in refused, in the log: the path and the error's code, as Better Auth names it, or the
   * error a redirect carries to an OAuth client. Never a body, an address or a query: only names.
   */
  async function refusal(method, pathname, response) {
    try {
      if (response.status >= 400) {
        const said = await response.clone().json().catch(() => null);
        const code = [said?.code, said?.error, said?.error_description].filter((v) => typeof v === 'string').join(' | ');
        log(`auth: ${method} ${pathname} answered ${response.status}${code ? `: ${code.slice(0, 200)}` : ''}`);
      } else if (response.status >= 300 && response.headers.has('location')) {
        const to = new URL(response.headers.get('location'), origin);
        const error = to.searchParams.get('error');
        if (error) log(`auth: ${method} ${pathname} sent on with the error ${error}: ${String(to.searchParams.get('error_description') ?? '').slice(0, 200)}`);
      }
    } catch {
      // Saying so must never be what fails.
    }
  }

  return {
    /** The URL the API knows the authorization server by: its tokens' issuer. */
    url: `${origin}${AUTH_PATH}`,
    keys,
    /** A request under /auth, or for the metadata at the root, which is Better Auth's under /auth. */
    async handler(request) {
      const url = new URL(request.url);
      const [, , name] = url.pathname.split('/');
      const asked = withoutAccessCookies(request);
      const response = await auth.handler(isAuthMetadata(url.pathname) ? new Request(new URL(`${AUTH_PATH}/.well-known/${name}${url.search}`, url), asked) : asked);
      await refusal(request.method, url.pathname, response);
      return response;
    },
    /**
     * Makes the tables where there are none yet (a new database: the tests', a development one).
     * A database that came from Neon has them already, and nothing changes there.
     */
    async migrate() {
      await pool.query(`create schema if not exists ${AUTH_SCHEMA}`);
      const { runMigrations } = await getMigrations(auth.options);
      await runMigrations();
    },
    /**
     * Removes the clients that registered themselves (MI-174) more than `days` ago and never got a
     * token or a consent: what an open registration leaves. One known by its metadata document (its id
     * a URL) or made for an account stays. Returns how many went.
     */
    async pruneClients(days = UNUSED_CLIENT_DAYS) {
      const { rowCount } = await pool.query(
        `delete from "oauthClient" c
         where c."clientDiscoveryId" is null and c."clientId" !~ '^https?://' and c."userId" is null and c."referenceId" is null
           and c."createdAt" < now() - make_interval(days => $1::int)
           and not exists (select 1 from "oauthAccessToken" t where t."clientId" = c."clientId")
           and not exists (select 1 from "oauthRefreshToken" t where t."clientId" = c."clientId")
           and not exists (select 1 from "oauthConsent" t where t."clientId" = c."clientId")`,
        [days],
      );
      return rowCount ?? 0;
    },
    close: () => pool.end(),
  };
}
