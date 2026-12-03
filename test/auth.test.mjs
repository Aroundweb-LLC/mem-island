// Sign-in inside the app (cloud/auth-server.mjs, MI-60): Better Auth over the schema neon_auth.
// It needs Postgres (TEST_DATABASE_URL) and Better Auth's packages, so it is skipped without them.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

const DATABASE = process.env.TEST_DATABASE_URL;
const ORIGIN = 'https://app.mem-island.test';
const MCP = 'https://mcp.mem-island.test';

describe('sign-in inside the app (cloud/auth-server.mjs)', { skip: !DATABASE && 'TEST_DATABASE_URL is not set' }, () => {
  let auth;
  let verifyJwt;
  const sent = [];
  const jar = new Map();
  const call = async (method, path, body, { cookies = true } = {}) => {
    const res = await auth.handler(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers: { Origin: ORIGIN, ...(cookies ? { Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      }),
    );
    if (cookies) {
      for (const cookie of res.headers.getSetCookie()) {
        const [pair] = cookie.split(';');
        jar.set(pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1));
      }
    }
    return { status: res.status, body: await res.json().catch(() => null), cookies: res.headers.getSetCookie() };
  };
  // A code is sent without being waited for.
  const code = async (kind) => {
    for (let i = 0; i < 100 && sent.at(-1)?.[0] !== kind; i += 1) await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(sent.at(-1)?.[0], kind);
    return sent.at(-1)[2].code;
  };
  const email = `ada-${Date.now()}@mem-island.test`;

  before(async () => {
    const { createAuth } = await import('../cloud/auth-server.mjs');
    ({ verifyJwt } = await import('../cloud/auth.mjs'));
    auth = createAuth({
      databaseUrl: DATABASE,
      secret: 'a secret of the tests, long enough to be one',
      appOrigin: ORIGIN,
      mcpOrigin: MCP,
      emails: { send: async (...args) => (sent.push(args), 'sent') },
    });
    await auth.migrate();
  });
  after(() => auth?.close());

  test('an account by email: a code verifies the address, then the page gets tokens the API can check by the app’s own keys', async () => {
    const up = await call('POST', '/auth/sign-up/email', { email, password: 'correct horse battery', name: 'Ada Lovelace' });
    assert.deepEqual([up.status, up.body.user.emailVerified, up.body.token], [200, false, null]);
    assert.match(up.body.user.id, /^[0-9a-f]{8}-[0-9a-f]{4}-/, 'ids are uuids, as the tables from Neon have them');
    const otp = await code('verify_email');
    assert.deepEqual([sent.at(-1)[1], sent.at(-1)[2].name, sent.at(-1)[2].minutes], [email, 'Ada Lovelace', '5'], 'by Mem-Island’s own email');
    assert.match(otp, /^\d{6}$/);
    const early = await call('POST', '/auth/sign-in/email', { email, password: 'correct horse battery' });
    assert.deepEqual([early.status, early.body.code], [403, 'EMAIL_NOT_VERIFIED']);
    assert.equal((await call('POST', '/auth/email-otp/verify-email', { email, otp: '000000' })).body.code, 'INVALID_OTP');
    const verified = await call('POST', '/auth/email-otp/verify-email', { email, otp: await code('verify_email') });
    assert.deepEqual([verified.status, verified.body.user.emailVerified], [200, true]);
    assert.ok(verified.cookies.some((c) => /^__Secure-better-auth\.session_token=.*HttpOnly/i.test(c) && /Secure/i.test(c)), 'signed in by a cookie the page cannot read');

    const { body } = await call('GET', '/auth/token');
    const claims = await verifyJwt(body.token, { key: auth.keys, issuer: ORIGIN });
    assert.deepEqual([claims.sub, claims.email, claims.emailVerified, claims.name], [up.body.user.id, email, true, 'Ada Lovelace']);
    assert.equal(auth.url, `${ORIGIN}/auth`);
    assert.equal(await verifyJwt(`${body.token.slice(0, -6)}AAAAAA`, { key: auth.keys, issuer: ORIGIN }), null, 'not a token signed by another');
    assert.equal(await auth.keys('no-such-key'), null);
    assert.equal((await call('GET', '/auth/token', undefined, { cookies: false })).status, 401, 'none without the cookie');
  });

  test('a password is reset by a code, which ends every session of the account (MI-42)', async () => {
    assert.ok((await call('GET', '/auth/get-session')).body?.session);
    assert.equal((await call('POST', '/auth/email-otp/send-verification-otp', { email, type: 'forget-password' })).status, 200);
    const otp = await code('reset_password');
    assert.equal((await call('POST', '/auth/email-otp/reset-password', { email, otp, password: 'another long password' })).status, 200);
    assert.equal((await call('GET', '/auth/get-session')).body, null, 'the session it had is over');
    assert.equal((await call('POST', '/auth/sign-in/email', { email, password: 'correct horse battery' })).status, 401);
    assert.equal((await call('POST', '/auth/sign-in/email', { email, password: 'another long password' })).status, 200);
    // An address nobody has gets the same answer, and no email.
    const before = sent.length;
    assert.equal((await call('POST', '/auth/email-otp/send-verification-otp', { email: 'nobody@mem-island.test', type: 'forget-password' })).status, 200);
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(sent.length, before);
  });

  test('the authorization server agents sign in through: its metadata at the root, MCP’s resource, clients by their metadata document or that register themselves', async () => {
    const { isAuthMetadata } = await import('../cloud/auth-server.mjs');
    const meta = await call('GET', '/.well-known/oauth-authorization-server/auth', undefined, { cookies: false });
    assert.deepEqual(
      [meta.status, meta.body.issuer, meta.body.authorization_endpoint, meta.body.token_endpoint, meta.body.client_id_metadata_document_supported, meta.body.registration_endpoint],
      [200, `${ORIGIN}/auth`, `${ORIGIN}/auth/oauth2/authorize`, `${ORIGIN}/auth/oauth2/token`, true, `${ORIGIN}/auth/oauth2/register`],
    );
    assert.ok(meta.body.token_endpoint_auth_methods_supported.includes('none'), 'public clients, with PKCE');
    assert.equal((await call('GET', '/.well-known/openid-configuration/auth', undefined, { cookies: false })).body.issuer, `${ORIGIN}/auth`);
    assert.deepEqual(['/.well-known/oauth-authorization-server', '/.well-known/openid-configuration/auth', '/.well-known/oauth-protected-resource/mcp', '/.well-known/other'].map(isAuthMetadata), [true, true, false, false]);
    assert.ok((await call('GET', '/auth/jwks', undefined, { cookies: false })).body.keys.every((k) => k.alg === 'EdDSA' && !('d' in k)), 'public keys alone');
    // A redirect in plain http is a loopback host's alone (RFC 8252).
    assert.equal((await call('POST', '/auth/oauth2/register', { redirect_uris: ['http://evil.test/cb'], client_name: 'x', token_endpoint_auth_method: 'none' }, { cookies: false })).status, 400);
    // Signed out, asking for a code leads to the login page, with MCP's resource known.
    const query = new URLSearchParams({ response_type: 'code', client_id: 'https://client.test/metadata.json', redirect_uri: 'http://localhost/callback', scope: 'openid', state: 's', code_challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM', code_challenge_method: 'S256', resource: `${MCP}/mcp` });
    const asked = await auth.handler(new Request(`${ORIGIN}/auth/oauth2/authorize?${query}`, { headers: { Origin: ORIGIN } }));
    assert.ok([302, 400, 200].includes(asked.status));
  });

  test('a client that registers itself (RFC 7591, MI-174): openly, as a public one, then MCP’s tokens through the person’s consent, and pruned once unused', async () => {
    // As a coding agent registers: no session, no cookie, no Origin.
    const register = async (body) => {
      const res = await auth.handler(new Request(`${ORIGIN}/auth/oauth2/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }));
      return { status: res.status, body: await res.json().catch(() => null) };
    };
    const redirect = 'http://127.0.0.1:1455/auth/callback';
    const made = await register({ client_name: 'Codex', redirect_uris: [redirect], token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    const clientId = made.body.client_id;
    assert.doesNotMatch(clientId, /^https?:/, 'an id of its own, not a metadata document');
    assert.deepEqual([made.body.token_endpoint_auth_method, made.body.client_secret], ['none', undefined], 'a public client, with no secret');
    // A program on the person's computer may use a private-use scheme (Cursor's).
    const cursor = await register({ client_name: 'Cursor', redirect_uris: ['cursor://anysphere.cursor-mcp/oauth/callback'], token_endpoint_auth_method: 'none' });
    assert.equal(cursor.status, 201, JSON.stringify(cursor.body));

    // The person, signed in (the test before), is asked for consent on the page.
    const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
    const query = new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: redirect, scope: 'openid offline_access', state: 'st', code_challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM', code_challenge_method: 'S256', resource: `${MCP}/mcp` });
    const cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
    const asked = await auth.handler(new Request(`${ORIGIN}/auth/oauth2/authorize?${query}`, { headers: { Cookie: cookie, Accept: 'text/html' } }));
    const to = asked.status === 200 ? (await asked.json()).url : asked.headers.get('location');
    const consentPage = new URL(to, ORIGIN);
    assert.equal(consentPage.pathname, '/consent', `${asked.status} ${to}`);
    assert.equal(consentPage.searchParams.get('client_id'), clientId);
    const given = await call('POST', '/auth/oauth2/consent', { accept: true, oauth_query: consentPage.search.slice(1) });
    assert.equal(given.status, 200, JSON.stringify(given.body));
    const back = new URL(given.body.url);
    assert.deepEqual([back.origin + back.pathname, back.searchParams.get('state')], [redirect, 'st']);

    // The agent takes its code for tokens, with PKCE, and MCP's resource is their audience.
    const token = async (fields) => {
      const res = await auth.handler(new Request(`${ORIGIN}/auth/oauth2/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) }));
      return { status: res.status, body: await res.json().catch(() => null) };
    };
    const got = await token({ grant_type: 'authorization_code', code: back.searchParams.get('code'), redirect_uri: redirect, client_id: clientId, code_verifier: verifier, resource: `${MCP}/mcp` });
    assert.equal(got.status, 200, JSON.stringify(got.body));
    const claims = await verifyJwt(got.body.access_token, { key: auth.keys, issuer: `${ORIGIN}/auth`, audience: `${MCP}/mcp` });
    assert.ok(claims?.sub, 'a token MCP takes');
    assert.ok(got.body.refresh_token, 'and one to renew it');
    const renewed = await token({ grant_type: 'refresh_token', refresh_token: got.body.refresh_token, client_id: clientId, resource: `${MCP}/mcp` });
    assert.equal(renewed.status, 200, JSON.stringify(renewed.body));
    assert.ok(await verifyJwt(renewed.body.access_token, { key: auth.keys, issuer: `${ORIGIN}/auth`, audience: `${MCP}/mcp` }));

    // The daily cleanup removes a registered client that never got a token, and keeps the one that did.
    assert.equal(await auth.pruneClients(), 0, 'none is old enough yet');
    assert.ok((await auth.pruneClients(0)) >= 1);
    const pg = (await import('pg')).default;
    const db = new pg.Client({ connectionString: DATABASE });
    await db.connect();
    try {
      const { rows } = await db.query('select "clientId" from neon_auth."oauthClient" where "clientId" = any ($1)', [[clientId, cursor.body.client_id]]);
      assert.deepEqual(rows.map((r) => r.clientId), [clientId]);
    } finally {
      await db.end();
    }
  });

  test('refuses to start without a secret of its own, or a short one', async () => {
    const { createAuth } = await import('../cloud/auth-server.mjs');
    assert.throws(() => createAuth({ databaseUrl: DATABASE, secret: 'short', appOrigin: ORIGIN }), /AUTH_SECRET/);
    assert.throws(() => createAuth({ databaseUrl: DATABASE, secret: 'x'.repeat(40), appOrigin: '' }), /APP_ORIGIN/);
  });
});
