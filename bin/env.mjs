// A project's environment variables outside the board: decrypts <data>/<project>/env.json (data/
// by default; for an unpacked export, its tenant's folder, data/<tenant>, since MI-143) as
// the page encrypts it (web/legacy.js, deriveEnvKey and encryptEnv) and prints one of its
// lists as a .env file, writes one, or runs a command with it. bin/env and bin/env.ps1 run
// this. --list <name> picks the list; it can be left out when the project has only one.
// With MEM_ISLAND_URL set (the cloud board, e.g. https://mem-island.example.com) it reads the
// vault from there instead, with the token made in the page (Account → Tokens) in
// MEM_ISLAND_TOKEN; it is decrypted here all the same.
//   node bin/env.mjs <project> [--list <name>]                   print it as a .env file
//   node bin/env.mjs <project> [--list <name>] -o <file>         write it, readable by you alone
//   node bin/env.mjs <project> [--list <name>] -- <command>...   run <command> with it
//   node bin/env.mjs <project> [--list <name>] --json            print it as JSON in ASCII
// The passphrase comes from MEM_ISLAND_ENV_PASSPHRASE, or else is asked on the terminal.
import { spawn } from 'node:child_process';
import { createDecipheriv, pbkdf2Sync } from 'node:crypto';
import { closeSync, existsSync, fchmodSync, openSync, readFileSync, writeSync } from 'node:fs';
import { constants } from 'node:os';
import path from 'node:path';
import tty from 'node:tty';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PROJECT_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
/** MEM_ISLAND_<name>. */
const setting = (name) => process.env[`MEM_ISLAND_${name}`];
const USAGE = `Usage: bin/env <project> [--list <name>]                   print a list of its variables as a .env file
       bin/env <project> [--list <name>] -o <file>         write it to <file>, readable by you alone
       bin/env <project> [--list <name>] -- <command>...   run <command> with it in its environment
--list can be left out when the project has only one list.
The passphrase comes from MEM_ISLAND_ENV_PASSPHRASE, or else is asked on the terminal.
With MEM_ISLAND_URL and MEM_ISLAND_TOKEN set, the vault comes from the cloud board.
`;

/** A failure to report in one line, without a stack. */
class Failure extends Error {
  constructor(message, exitCode = 1) {
    super(message);
    this.exitCode = exitCode;
  }
}

/** The lists in env (env.json as read), or null when the passphrase is not the one they were saved with. */
export function decryptEnv(env, passphrase) {
  const { salt, iterations } = env.kdf;
  const passphraseKey = pbkdf2Sync(passphrase.normalize('NFC'), Buffer.from(salt, 'base64'), iterations, 32, 'sha256');
  let plain;
  try {
    // Version 2 holds a data key, its IV first, encrypted with the passphrase's key.
    const sealedKey = env.version === 2 ? Buffer.from(env.key, 'base64') : null;
    const key = sealedKey ? aesOpen(passphraseKey, sealedKey.subarray(0, 12), sealedKey.subarray(12)) : passphraseKey;
    plain = aesOpen(key, Buffer.from(env.iv, 'base64'), Buffer.from(env.data, 'base64'));
  } catch {
    return null;
  }
  const { lists } = JSON.parse(plain.toString('utf8'));
  return (Array.isArray(lists) ? lists : []).map((list) => ({
    name: String(list?.name ?? ''),
    vars: (Array.isArray(list?.vars) ? list.vars : []).map((v) => ({ name: String(v?.name ?? ''), value: String(v?.value ?? '') })),
  }));
}

/** AES-256-GCM: the ciphertext ends with its 16-byte tag. */
function aesOpen(key, iv, sealed) {
  const decipher = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: 16 });
  decipher.setAuthTag(sealed.subarray(-16));
  return Buffer.concat([decipher.update(sealed.subarray(0, -16)), decipher.final()]);
}

/** The list called name (in any case), or the only one when no name is given. */
export function pickList(lists, name, project) {
  const names = lists.map((list) => list.name).join(', ');
  if (!lists.length) throw new Failure(`${project} has no lists of variables yet: add them from the board.`);
  if (name === null) {
    if (lists.length === 1) return lists[0];
    throw new Failure(`${project} has ${lists.length} lists: ${names}. Choose one with --list <name>.`, 2);
  }
  const found = lists.find((list) => list.name === name) ?? lists.find((list) => list.name.toLowerCase() === name.toLowerCase());
  if (!found) throw new Failure(`${project} has no list called "${name}". Its lists: ${names}.`);
  return found;
}

// As the page's "Copy as .env" writes them, so its "Paste .env" reads them back.
function dotenvValue(value) {
  if (/^[\w@%+=:,./~-]*$/.test(value)) return value;
  if (!/['\n\r]/.test(value)) return `'${value}'`;
  return `"${value.replace(/[\\"]/g, '\\$&').replace(/\n/g, '\\n').replace(/\r/g, '\\r')}"`;
}

export const dotenv = (vars) => vars.map((v) => `${v.name}=${dotenvValue(v.value)}\n`).join('');

/** The project's env.json, checked enough to decrypt it. */
function readEnvFile(dataDir, project) {
  if (!PROJECT_ID.test(project) || !existsSync(path.join(dataDir, project))) {
    throw new Failure(`There is no project "${project}" in ${dataDir}.`);
  }
  const file = path.join(dataDir, project, 'env.json');
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') throw new Failure(`${project} has no environment variables yet: add them from the board.`);
    throw new Failure(`${file} cannot be read: ${err.message}`);
  }
  let env;
  try {
    env = JSON.parse(text);
  } catch {
    throw new Failure(`${file} is not valid JSON.`);
  }
  return checkEnv(env, file);
}

/** The project's vault from the cloud board at `url`, read with `token`. */
async function fetchEnv(url, token, project) {
  if (!PROJECT_ID.test(project)) throw new Failure(`"${project}" is not a project id.`);
  if (!token) throw new Failure('Set MEM_ISLAND_TOKEN to a token made in the page (Account → Tokens).');
  const base = url.replace(/\/+$/, '');
  let res;
  try {
    res = await fetch(`${base}/api/projects/${project}/env`, { headers: { Authorization: `Bearer ${token}` } });
  } catch (err) {
    throw new Failure(`${base} does not answer: ${err.cause?.message ?? err.message}`);
  }
  const body = await res.json().catch(() => ({}));
  if (res.status === 401) throw new Failure('MEM_ISLAND_TOKEN is not a token of this board, or no longer: make another in the page.');
  if (res.status === 404) throw new Failure(`There is no project "${project}" on ${base} that you can see.`);
  if (!res.ok) throw new Failure(`${base} refused: ${body.error ?? res.status}.`);
  if (!body.env) throw new Failure(`${project} has no environment variables yet: add them from the board.`);
  return checkEnv(body.env, `The vault of ${project}`);
}

/** env.json as read, checked enough to decrypt it; `where` names it in the error. */
function checkEnv(env, where) {
  const kdf = env?.kdf;
  const valid =
    (env?.version === 1 || (env?.version === 2 && typeof env.key === 'string' && Buffer.from(env.key, 'base64').length === 60)) &&
    env.cipher === 'AES-256-GCM' &&
    kdf?.name === 'PBKDF2' &&
    kdf.hash === 'SHA-256' &&
    Number.isInteger(kdf.iterations) &&
    kdf.iterations > 0 &&
    typeof kdf.salt === 'string' &&
    typeof env.iv === 'string' &&
    typeof env.data === 'string' &&
    Buffer.from(env.data, 'base64').length >= 16;
  if (!valid) throw new Failure(`${where} is not an environment file this version can read.`);
  return env;
}

/**
 * Asks for the passphrase without showing it. On Linux and macOS it uses the terminal itself,
 * so stdout can go to a file and stdin to the command.
 */
function askPassphrase(prompt) {
  let fd = null;
  let input = process.stdin;
  let write = (text) => process.stderr.write(text);
  if (process.platform !== 'win32') {
    try {
      fd = openSync('/dev/tty', 'r+');
      input = new tty.ReadStream(fd);
      write = (text) => writeSync(fd, text);
    } catch {
      input = null;
    }
  }
  if (!input?.isTTY) throw new Failure('There is no terminal to ask for the passphrase on: set MEM_ISLAND_ENV_PASSPHRASE.');
  write(prompt);
  input.setRawMode(true);
  input.setEncoding('utf8');
  return new Promise((resolve, reject) => {
    let chars = [];
    const finish = (error) => {
      input.off('data', onData);
      input.setRawMode(false);
      input.pause();
      write('\n');
      if (fd !== null) input.destroy();
      if (error) reject(error);
      else resolve(chars.join(''));
    };
    const onData = (chunk) => {
      for (const c of chunk) {
        if (c === '\r' || c === '\n') return finish();
        if (c === '\u0003' || (c === '\u0004' && !chars.length)) return finish(new Failure('', 130));
        if (c === '\u007f' || c === '\b') chars.pop();
        else if (c === '\u0015') chars = [];
        else if (c === '\u001b') break; // the rest is an arrow or function key
        else if (c >= ' ') chars.push(c);
      }
    };
    input.on('data', onData);
  });
}

/** Writes the .env file, readable by its owner alone also when it was there before. */
function writeDotenv(file, text) {
  const fd = openSync(file, 'w', 0o600);
  try {
    fchmodSync(fd, 0o600);
    writeSync(fd, text);
  } finally {
    closeSync(fd);
  }
}

/** Runs the command with the variables and resolves to its exit code. */
function run([command, ...args], vars) {
  const env = { ...process.env, ...Object.fromEntries(vars.map((v) => [v.name, v.value])) };
  for (const name of ['ENV_PASSPHRASE', 'TOKEN']) {
    delete env[`MEM_ISLAND_${name}`];
  }
  const child = spawn(command, args, { stdio: 'inherit', env });
  // Ctrl-C and a closing terminal reach the command by themselves; a TERM sent here is passed on.
  process.on('SIGINT', () => {});
  process.on('SIGHUP', () => {});
  process.on('SIGTERM', () => child.kill('SIGTERM'));
  return new Promise((resolve, reject) => {
    child.on('error', (err) => reject(new Failure(`${command} cannot be run: ${err.message}`, 127)));
    child.on('exit', (code, signal) => resolve(code ?? 128 + (constants.signals[signal] ?? 0)));
  });
}

async function main([project, ...rest]) {
  if (project === '-h' || project === '--help') {
    process.stdout.write(USAGE);
    return 0;
  }
  let listName = null;
  if (rest[0] === '--list' || rest[0] === '-l') {
    if (rest.length < 2) {
      process.stderr.write(USAGE);
      return 2;
    }
    listName = rest[1];
    rest = rest.slice(2);
  }
  const command = rest[0] === '--' ? rest.slice(1) : null;
  const output = (rest[0] === '-o' || rest[0] === '--output') && rest.length === 2 ? rest[1] : null;
  const json = rest[0] === '--json' && rest.length === 1;
  if (!project || project.startsWith('-') || (rest.length && !command?.length && !output && !json)) {
    process.stderr.write(USAGE);
    return 2;
  }

  const env = setting('URL')
    ? await fetchEnv(setting('URL'), setting('TOKEN'), project)
    : readEnvFile(path.resolve(setting('DATA') ?? path.join(ROOT, 'data')), project);
  const given = setting('ENV_PASSPHRASE');
  const lists = decryptEnv(env, given || (await askPassphrase(`Passphrase for ${project}: `)));
  if (!lists) {
    throw new Failure(`That is not the passphrase these variables were saved with${given ? ' (from MEM_ISLAND_ENV_PASSPHRASE)' : ''}.`);
  }
  const { vars } = pickList(lists, listName, project);

  if (command) return run(command, vars);
  if (output) writeDotenv(output, dotenv(vars));
  else if (json) {
    // ASCII only, so that it reaches PowerShell intact whatever the console's code page.
    const text = JSON.stringify(Object.fromEntries(vars.map((v) => [v.name, v.value])));
    process.stdout.write(`${text.replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)}\n`);
  } else process.stdout.write(dotenv(vars));
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = await main(process.argv.slice(2));
  } catch (err) {
    if (!(err instanceof Failure)) throw err;
    if (err.message) process.stderr.write(`mem-island env: ${err.message}\n`);
    process.exitCode = err.exitCode;
  }
}
