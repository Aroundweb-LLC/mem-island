#!/usr/bin/env node
// Makes the board's VAPID key pair for web push (cloud/webpush.mjs) and writes it to a file only
// its owner reads, as { "publicKey", "privateKey" } in base64url; it prints the public key alone.
// The app takes them as VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY. A new pair makes every
// device turn notifications on again, so keep the file.
//   node bin/vapid-keys.mjs ~/mem-island-vapid.json
import { existsSync, writeFileSync } from 'node:fs';
import { vapidKeys } from '../cloud/webpush.mjs';

const file = process.argv[2];
if (!file) {
  console.error('usage: node bin/vapid-keys.mjs <file>');
  process.exit(2);
}
if (existsSync(file)) {
  console.error(`${file} exists: the board's devices know its key. Remove it first to make a new pair.`);
  process.exit(1);
}
const keys = vapidKeys();
writeFileSync(file, `${JSON.stringify(keys, null, 2)}\n`, { mode: 0o600 });
console.log(`VAPID public key: ${keys.publicKey}\n(the private key is in ${file} alone)`);
