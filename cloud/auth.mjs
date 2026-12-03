// Checks the tokens sign-in signs (Better Auth inside the app, cloud/auth-server.mjs: EdDSA by
// default) against its published keys,
// with Node's own crypto: the signature, the issuer, the audience when one is expected, and
// the time.
import { createPublicKey, verify } from 'node:crypto';

const ALGORITHMS = {
  EdDSA: (data, key, sig) => verify(null, data, key, sig),
  ES256: (data, key, sig) => verify('sha256', data, { key, dsaEncoding: 'ieee-p1363' }, sig),
  RS256: (data, key, sig) => verify('sha256', data, key, sig),
};
const LEEWAY_SECONDS = 60;

const decodePart = (part) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));

/** The key set at `url`, fetched again after `maxAge` or when a token names a key it lacks. */
export function remoteKeys(url, { fetch = globalThis.fetch, maxAge = 10 * 60_000 } = {}) {
  let keys = new Map();
  let fetchedAt = 0;
  let pending = null;

  async function load() {
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`keys: ${res.status}`);
    const { keys: list } = await res.json();
    const next = new Map();
    for (const jwk of Array.isArray(list) ? list : []) {
      try {
        next.set(jwk.kid ?? '', createPublicKey({ key: jwk, format: 'jwk' }));
      } catch {
        // A key Node cannot use is left out.
      }
    }
    keys = next;
    fetchedAt = Date.now();
  }

  return async function key(kid = '') {
    const stale = Date.now() - fetchedAt > maxAge;
    if (stale || !keys.has(kid)) {
      // Unknown kids are fetched for at most once a minute, so bad tokens cannot flood it.
      if (stale || Date.now() - fetchedAt > 60_000) {
        pending ??= load().finally(() => (pending = null));
        await pending;
      }
    }
    return keys.get(kid) ?? null;
  };
}

/**
 * The claims of `token` when it is valid for `issuer` (and `audience`, when given), else null.
 * `key(kid)` returns the public key (remoteKeys).
 */
export async function verifyJwt(token, { key, issuer, audience, now = Date.now() }) {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  let header;
  let claims;
  try {
    header = decodePart(parts[0]);
    claims = decodePart(parts[1]);
  } catch {
    return null;
  }
  const check = ALGORITHMS[header?.alg];
  if (!check || !claims || typeof claims !== 'object') return null;
  const publicKey = await key(header.kid ?? '');
  if (!publicKey) return null;
  let valid = false;
  try {
    valid = check(Buffer.from(`${parts[0]}.${parts[1]}`), publicKey, Buffer.from(parts[2], 'base64url'));
  } catch {
    valid = false;
  }
  if (!valid) return null;
  const seconds = now / 1000;
  if (typeof claims.exp !== 'number' || claims.exp + LEEWAY_SECONDS < seconds) return null;
  if (typeof claims.nbf === 'number' && claims.nbf - LEEWAY_SECONDS > seconds) return null;
  if (issuer !== undefined && claims.iss !== issuer) return null;
  if (audience !== undefined) {
    const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!aud.includes(audience)) return null;
  }
  return claims;
}

/** The bearer token of a request, if it carries one. */
export function bearer(request) {
  const header = request.headers.get('authorization') ?? '';
  return /^bearer\s+/i.test(header) ? header.replace(/^bearer\s+/i, '').trim() : null;
}
