// Sends files to a project's vault on the cloud board, sealed to the vault's inbox key: the
// server keeps them as ciphertext, and only someone who opens the vault in the page (with its
// passphrase) can read them and move them in. It needs no passphrase, so the command line
// and agents can hand files over without seeing the vault. bin/vault-put and
// bin/vault-put.ps1 run this.
//   node bin/vault-put.mjs <project> <file>...
// MEM_ISLAND_URL is the board (https://mem-island.example.com) and MEM_ISLAND_TOKEN a token made
// in the page (Account → Tokens) that may change the project.
//
// A sealed file is a version byte (1), the one-time public key of the sender (P-256, 65
// bytes), a 12-byte IV, then the file encrypted with AES-256-GCM and its 16-byte tag, under
// the key HKDF-SHA-256 derives from their ECDH secret (salt: that public key, info:
// "kanban inbox v1", the label the vault was made with: another would lock out the files sealed
// before), with the file's name as additional data. The page opens it in
// openSealed (web/legacy.js).
import { createCipheriv, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const PROJECT_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const FILE_MAX = 5 * 1024 * 1024;
const USAGE = `Usage: bin/vault-put <project> <file>...   send files to the project's vault, sealed to its key
MEM_ISLAND_URL is the board's address and MEM_ISLAND_TOKEN a token made in the page (Account → Tokens).
`;

class Failure extends Error {
  constructor(message, exitCode = 1) {
    super(message);
    this.exitCode = exitCode;
  }
}

/** The file sealed to the inbox key (the base64 SPKI of a P-256 public key). */
export function sealFile(inboxKey, name, bytes) {
  const recipient = createPublicKey({ key: Buffer.from(inboxKey, 'base64'), format: 'der', type: 'spki' });
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const { x, y } = publicKey.export({ format: 'jwk' });
  const sender = Buffer.concat([Buffer.from([4]), Buffer.from(x, 'base64url'), Buffer.from(y, 'base64url')]);
  const secret = diffieHellman({ privateKey, publicKey: recipient });
  const key = Buffer.from(hkdfSync('sha256', secret, sender, 'kanban inbox v1', 32));
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: 16 });
  cipher.setAAD(Buffer.from(name, 'utf8'));
  const sealed = Buffer.concat([cipher.update(bytes), cipher.final(), cipher.getAuthTag()]);
  return Buffer.concat([Buffer.from([1]), sender, iv, sealed]);
}

async function call(base, token, method, pathname, body) {
  let res;
  try {
    res = await fetch(`${base}${pathname}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        'X-Mem-Island': '1',
        ...(body ? { 'Content-Type': 'application/octet-stream' } : {}),
      },
      body,
    });
  } catch (err) {
    throw new Failure(`${base} does not answer: ${err.cause?.message ?? err.message}`);
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) throw new Failure('MEM_ISLAND_TOKEN is not a token of this board, or no longer: make another in the page.');
  if (!res.ok) {
    const reasons = {
      project_not_found: 'There is no such project that you can see.',
      read_only: 'You can only read this project.',
      read_only_token: 'This token can only read: make one that may change things.',
      no_inbox_key: 'The vault has no inbox key yet: open it in the page once and save it.',
    };
    throw new Failure(reasons[data.error] ?? `${base} refused: ${data.error ?? res.status}.`);
  }
  return data;
}

async function main([project, ...files]) {
  if (project === '-h' || project === '--help') {
    process.stdout.write(USAGE);
    return 0;
  }
  if (!project || !files.length || !PROJECT_ID.test(project)) {
    process.stderr.write(USAGE);
    return 2;
  }
  const url = process.env.MEM_ISLAND_URL;
  const token = process.env.MEM_ISLAND_TOKEN;
  if (!url || !token) throw new Failure('Set MEM_ISLAND_URL to the board and MEM_ISLAND_TOKEN to a token made in the page.');
  const base = url.replace(/\/+$/, '');
  const read = files.map((file) => {
    let info;
    try {
      info = statSync(file);
    } catch {
      throw new Failure(`${file} cannot be read.`);
    }
    if (!info.isFile()) throw new Failure(`${file} is not a file.`);
    if (info.size > FILE_MAX) throw new Failure(`${file} is larger than 5 MB, the vault's limit.`);
    return { name: path.basename(file), bytes: readFileSync(file) };
  });
  const { key } = await call(base, token, 'GET', `/api/projects/${project}/inbox-key`);
  if (!key) throw new Failure('The vault has no inbox key yet: open it in the page once and save it.');
  for (const { name, bytes } of read) {
    await call(base, token, 'POST', `/api/projects/${project}/files?name=${encodeURIComponent(name)}`, sealFile(key, name, bytes));
    process.stdout.write(`${name}: sent to the vault of ${project}, sealed.\n`);
  }
  process.stdout.write('Open the vault in the page and move them in.\n');
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = await main(process.argv.slice(2));
  } catch (err) {
    if (!(err instanceof Failure)) throw err;
    process.stderr.write(`mem-island vault-put: ${err.message}\n`);
    process.exitCode = err.exitCode;
  }
}
