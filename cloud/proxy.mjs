// Passes a request on to another origin and its answer back, as if that origin were this one:
// the Cloudflare Worker sends /auth/*, /api/* and /mcp to the app on the VPS this way, through
// its tunnel. Because the page then talks to a single origin, the session cookie is first-party
// (Safari keeps it), the API needs no CORS, and the Content-Security-Policy stays connect-src 'self'.

// Hop-by-hop headers, and the ones the upstream must set for itself: no forwarded host is sent.
// X-Mem-Island-Address is this proxy's to say (`address`), never the browser's.
const DROPPED_REQUEST = ['host', 'connection', 'keep-alive', 'transfer-encoding', 'upgrade', 'content-length', 'cf-connecting-ip', 'cf-ipcountry', 'cf-ray', 'cf-visitor', 'x-forwarded-host', 'x-forwarded-proto', 'x-forwarded-for', 'x-real-ip', 'x-mem-island-address'];
const DROPPED_RESPONSE = ['connection', 'keep-alive', 'transfer-encoding', 'content-length', 'content-encoding'];

/** A Set-Cookie for this origin: without the upstream's Domain, so the browser keeps it here. */
export const localCookie = (cookie) => cookie.replace(/;\s*domain=[^;]*/gi, '');

/**
 * Sends `request` to `target` (an absolute URL that the path after `prefix` is added to),
 * and returns the answer for this origin: cookies without their Domain, and redirects to the
 * upstream turned into redirects to this origin. `address`, the client's IP address, goes as
 * X-Mem-Island-Address (the console's audit, MI-42). `headers` are this proxy's own to add, over
 * whatever the request had by those names: the origin's service token (MI-59).
 */
export async function proxy(request, target, { prefix = '', address = null, headers: own = null, fetch = globalThis.fetch } = {}) {
  const url = new URL(request.url);
  const base = new URL(target);
  const rest = url.pathname.slice(prefix.length);
  const upstream = new URL(base.pathname.replace(/\/+$/, '') + (rest.startsWith('/') || !rest ? rest : `/${rest}`) + url.search, base.origin);

  const headers = new Headers();
  for (const [name, value] of request.headers) {
    const lower = name.toLowerCase();
    if (DROPPED_REQUEST.includes(lower)) continue;
    headers.set(name, value);
    // Cloudflare Access's token for the console (MI-42) goes on under our name too: an origin behind
    // Access of its own (the VPS's tunnel, MI-59) gets that application's token in its place.
    if (lower === 'cf-access-jwt-assertion') headers.set('x-mem-island-access-jwt', value);
  }
  for (const [name, value] of Object.entries(own ?? {})) headers.set(name, value);
  if (address) headers.set('x-mem-island-address', address);
  const method = request.method ?? 'GET';
  const hasBody = method !== 'GET' && method !== 'HEAD';
  const answer = await fetch(upstream, {
    method,
    headers,
    body: hasBody ? request.body : undefined,
    redirect: 'manual',
    ...(hasBody ? { duplex: 'half' } : {}),
  });

  const out = new Headers();
  for (const [name, value] of answer.headers) {
    const lower = name.toLowerCase();
    if (lower === 'set-cookie' || DROPPED_RESPONSE.includes(lower)) continue;
    out.set(name, value);
  }
  const cookies = typeof answer.headers.getSetCookie === 'function' ? answer.headers.getSetCookie() : [];
  for (const cookie of cookies) out.append('set-cookie', localCookie(cookie));
  const location = out.get('location');
  if (location) {
    const to = new URL(location, upstream);
    const basePath = base.pathname.replace(/\/+$/, '');
    if (to.origin === base.origin && to.pathname.startsWith(basePath)) {
      out.set('location', `${url.origin}${prefix}${to.pathname.slice(basePath.length)}${to.search}${to.hash}`);
    }
  }
  return new Response(method === 'HEAD' ? null : answer.body, { status: answer.status, statusText: answer.statusText, headers: out });
}
