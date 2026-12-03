// Web push without a library: a message for a browser's push service, encrypted for the
// subscription (RFC 8291, aes128gcm) and signed with the board's VAPID key (RFC 8292). The
// keys are P-256: VAPID_PUBLIC_KEY is the raw public key (65 bytes), VAPID_PRIVATE_KEY its
// private scalar (32 bytes), both base64url; bin/vapid-keys.mjs makes a pair.
import { createCipheriv, createDecipheriv, createECDH, createPrivateKey, hkdfSync, randomBytes, sign } from 'node:crypto';

const b64u = (buf) => Buffer.from(buf).toString('base64url');
const unb64u = (text) => Buffer.from(String(text ?? ''), 'base64url');

/** A new VAPID key pair, base64url: { publicKey, privateKey }. */
export function vapidKeys() {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  return { publicKey: b64u(ecdh.getPublicKey()), privateKey: b64u(ecdh.getPrivateKey()) };
}

/** The private key as Node's KeyObject, from the raw scalar and the public key. */
function privateKeyObject({ publicKey, privateKey }) {
  const pub = unb64u(publicKey);
  return createPrivateKey({
    key: { kty: 'EC', crv: 'P-256', d: b64u(unb64u(privateKey)), x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)) },
    format: 'jwk',
  });
}

/** The Authorization header for a push service: a VAPID JWT for its origin, and the key. */
export function vapidAuthorization(endpoint, vapid, now = Date.now()) {
  const header = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const claims = b64u(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: vapid.subject }));
  const signature = sign('sha256', Buffer.from(`${header}.${claims}`), { key: privateKeyObject(vapid), dsaEncoding: 'ieee-p1363' });
  return `vapid t=${header}.${claims}.${b64u(signature)}, k=${vapid.publicKey}`;
}

/**
 * The body of a push message for a subscription ({ p256dh, auth }): one aes128gcm record of
 * `payload` (RFC 8291 §3.4, RFC 8188). `salt` and `ephemeral` (an ECDH) are for tests.
 */
export function encryptPayload(payload, { p256dh, auth }, { salt = randomBytes(16), ephemeral } = {}) {
  const uaPublic = unb64u(p256dh);
  const authSecret = unb64u(auth);
  if (uaPublic.length !== 65 || authSecret.length !== 16) throw new Error('webpush: not a subscription key');
  const ecdh = ephemeral ?? createECDH('prime256v1');
  if (!ephemeral) ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey();
  const shared = ecdh.computeSecret(uaPublic);
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]);
  const ikm = Buffer.from(hkdfSync('sha256', shared, authSecret, keyInfo, 32));
  const cek = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const cipher = createCipheriv('aes-128-gcm', cek, nonce);
  // The last (and only) record ends with the delimiter 2.
  const sealed = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(payload, 'utf8'), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const header = Buffer.alloc(21);
  salt.copy(header, 0);
  header.writeUInt32BE(4096, 16);
  header.writeUInt8(asPublic.length, 20);
  return Buffer.concat([header, asPublic, sealed]);
}

/** Opens a body made by encryptPayload with the subscription's private key (for tests). */
export function decryptPayload(body, { privateKey, auth }) {
  const salt = body.subarray(0, 16);
  const idLength = body.readUInt8(20);
  const asPublic = body.subarray(21, 21 + idLength);
  const sealed = body.subarray(21 + idLength);
  const ua = createECDH('prime256v1');
  ua.setPrivateKey(unb64u(privateKey));
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), ua.getPublicKey(), asPublic]);
  const ikm = Buffer.from(hkdfSync('sha256', ua.computeSecret(asPublic), unb64u(auth), keyInfo, 32));
  const cek = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const decipher = createDecipheriv('aes-128-gcm', cek, nonce);
  decipher.setAuthTag(sealed.subarray(-16));
  const plain = Buffer.concat([decipher.update(sealed.subarray(0, -16)), decipher.final()]);
  return plain.subarray(0, plain.lastIndexOf(2)).toString('utf8');
}

/**
 * Sends `payload` (text, usually JSON) to a subscription ({ endpoint, p256dh, auth }). Answers
 * { ok, status, gone }: gone when the push service no longer knows it (404, 410), so that it is
 * forgotten. It follows no redirect and waits `timeout` milliseconds at most (MI-165).
 */
export async function sendPush(subscription, payload, vapid, { fetch: send = fetch, ttl = 86_400, timeout = 10_000 } = {}) {
  const res = await send(subscription.endpoint, {
    method: 'POST',
    redirect: 'manual',
    signal: AbortSignal.timeout(timeout),
    headers: {
      Authorization: vapidAuthorization(subscription.endpoint, vapid),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: String(ttl),
      Urgency: 'normal',
    },
    body: encryptPayload(payload, subscription),
  });
  return { ok: res.ok, status: res.status, gone: res.status === 404 || res.status === 410 };
}
