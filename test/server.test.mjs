// The board as a server of its own (cloud/server.mjs) and its deploy to the VPS
// (bin/deploy-vps.mjs, vps/): MI-57.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { isApi, startServer } from '../cloud/server.mjs';

describe('the server (cloud/server.mjs)', () => {
  test('passes the API, MCP and the jobs to the app, and nothing else', async () => {
    const seen = [];
    let closed = 0;
    const app = {
      db: { close: async () => (closed += 1) },
      async fetch(request) {
        const { pathname, search } = new URL(request.url);
        seen.push([request.method, pathname + search, request.headers.get('x-mem-island'), request.method === 'POST' ? await request.text() : null]);
        if (pathname === '/api/events') {
          // A stream that never ends, as the live updates.
          return new Response(new ReadableStream({ start: (c) => c.enqueue(new TextEncoder().encode('data: 1\n\n')) }), { headers: { 'Content-Type': 'text/event-stream' } });
        }
        const headers = new Headers({ 'Content-Type': 'application/json' });
        headers.append('Set-Cookie', 'a=1');
        headers.append('Set-Cookie', 'b=2');
        return new Response(JSON.stringify({ ok: true }), { status: 201, headers });
      },
    };
    const lines = [];
    const server = await startServer({ env: {}, port: 0, app, log: (line) => lines.push(line) });
    const at = `http://127.0.0.1:${server.port}`;
    try {
      const res = await fetch(`${at}/api/projects?x=1`, { method: 'POST', headers: { 'X-Mem-Island': '1' }, body: '{"a":1}' });
      assert.deepEqual([res.status, await res.json(), res.headers.getSetCookie()], [201, { ok: true }, ['a=1', 'b=2']]);
      assert.deepEqual(seen.pop(), ['POST', '/api/projects?x=1', '1', '{"a":1}']);
      for (const path of ['/mcp', '/.well-known/oauth-protected-resource/mcp', '/internal/notify/key']) {
        assert.equal((await fetch(at + path)).status, 201, path);
      }
      for (const path of ['/', '/auth/session', '/login', '/apix']) {
        const missing = await fetch(at + path);
        assert.deepEqual([missing.status, await missing.json()], [404, { error: 'not_found' }], path);
      }
      assert.equal(isApi('/internal/backup/k'), true);
      const stream = await fetch(`${at}/api/events`);
      const reader = stream.body.getReader();
      assert.equal(new TextDecoder().decode((await reader.read()).value), 'data: 1\n\n');
      // Closing ends the open stream too, so that systemd's stop does not wait for it.
      const reading = reader.read().catch(() => ({ done: true }));
      await server.close();
      assert.equal((await reading).done, true);
      assert.equal(closed, 1, 'and the pool');
    } finally {
      await server.close().catch(() => {});
    }
    assert.match(lines[0], /^Mem-Island \(server\) on 127\.0\.0\.1:\d+$/);
    await assert.rejects(startServer({ env: {}, port: 0 }), /set DATABASE_URL/);
  });
});

describe('sign-in behind Cloudflare Access (cloud/auth-server.mjs, MI-62)', () => {
  test('Access\u2019s own cookies are taken off what Better Auth sees, the browser\u2019s kept', async (t) => {
    let withoutAccessCookies;
    try {
      ({ withoutAccessCookies } = await import('../cloud/auth-server.mjs'));
    } catch {
      return t.skip('Better Auth\u2019s packages are not installed');
    }
    const ask = (cookie) => new Request('https://app.mem-island.test/auth/oauth2/token', { method: 'POST', body: 'grant_type=x', headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...(cookie ? { Cookie: cookie } : {}) } });
    const only = withoutAccessCookies(ask('CF_Authorization=abc.def'));
    assert.deepEqual([only.headers.has('cookie'), await only.text(), only.method], [false, 'grant_type=x', 'POST'], 'an agent\u2019s call has no cookie left, and its body whole');
    assert.equal(withoutAccessCookies(ask('__Secure-better-auth.session_token=s; CF_Authorization=abc; CF_AppSession=n')).headers.get('cookie'), '__Secure-better-auth.session_token=s');
    const plain = ask('__Secure-better-auth.session_token=s');
    assert.equal(withoutAccessCookies(plain), plain, 'untouched without them');
    assert.equal(withoutAccessCookies(ask()).headers.has('cookie'), false);
  });
});
