// Brings boards from a data/ folder (the local layout, or a backup of the cloud) into the cloud
// database: each project with its cards, deleted cards, documents, ADRs, reviews, who worked on
// its cards, vault and members. The owner's account must have signed in to the board once, so
// that it exists there.
//   DATABASE_URL=postgresql://… node bin/import.mjs --owner <email> [--tenant <slug>] [--dry-run] [<data folder>] [<project>...]
// The folder is data/ by default; a backup holds one folder per tenant (data/main). Projects
// already in the tenant are left as they are. Files waiting unencrypted in files/ are not
// taken: put them in the vault from the page first. What it reads and writes is cloud/import.mjs's,
// which the page's import of an export uses too (MI-41).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PROJECT_ID } from '../core/board.mjs';
import { importProject, readProject as readFrom } from '../cloud/import.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const USAGE = `Usage: DATABASE_URL=… node bin/import.mjs --owner <email> [--tenant <slug>] [--dry-run] [<data folder>] [<project>...]
`;

class Failure extends Error {}

const isDir = (p) => {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};

/** A project folder as the cloud keeps it: what cloud/import.mjs reads, from a folder on this machine. */
export function folderSource(dir) {
  return {
    isDir: (p) => isDir(path.join(dir, p)),
    list: (p) => readdirSync(path.join(dir, p)),
    read: (p) => {
      try {
        return readFileSync(path.join(dir, p));
      } catch (err) {
        if (err.code === 'ENOENT') return null;
        throw err;
      }
    },
  };
}

/** A project folder, read and checked as the page's import reads an export (cloud/import.mjs). */
export const readProject = (dir, id) => readFrom(folderSource(dir), id);

/** Imports the projects of `dataDir` (only those named, when any); returns a line per project. */
export async function importData(db, { dataDir, owner, tenant, only = [], dryRun = false }) {
  const ids = readdirSync(dataDir).filter((id) => PROJECT_ID.test(id) && isDir(path.join(dataDir, id)) && (!only.length || only.includes(id)));
  const report = [];
  await db.asOwner(async (c) => {
    const { rows: users } = await c.query('select id from app.users where lower(email) = lower($1)', [owner]);
    if (!users.length) throw new Failure(`There is no account ${owner}: sign in to the board with it once first.`);
    const ownerId = users[0].id;
    const { rows: tenants } = await c.query(
      `select t.id, t.slug from app.tenants t join app.tenant_members m on m.tenant_id = t.id and m.user_id = $1
       where ($2::text is null or t.slug = $2) order by m.created_at limit 1`,
      [ownerId, tenant ?? null],
    );
    if (!tenants.length) throw new Failure(`${owner} is not a member of ${tenant ? `the tenant ${tenant}` : 'any tenant'} yet: the admin approves the account first.`);
    for (const id of ids) {
      const dir = path.join(dataDir, id);
      let data;
      try {
        data = readProject(dir, id);
      } catch (err) {
        report.push(`${id}: not a project (${err.message}).`);
        continue;
      }
      const { rows: taken } = await c.query('select 1 from app.projects where tenant_id = $1 and slug = $2', [tenants[0].id, id]);
      if (taken.length) {
        report.push(`${id}: already in ${tenants[0].slug}, left as it is.`);
        continue;
      }
      if (!dryRun) await importProject(c, tenants[0].id, ownerId, data);
      const live = data.cards.filter((card) => !card.deleted).length;
      report.push(
        `${id}: ${dryRun ? 'would import' : 'imported'} ${live} card(s), ${data.cards.length - live} deleted, ` +
          `${data.docs.length} document(s), ${data.adrs.length ? `${data.adrs.length} ADR(s), ` : ''}` +
          `${data.reviews.length ? `${data.reviews.length} review(s), ` : ''}` +
          `${data.entities.length ? `${data.entities.length} entit${data.entities.length === 1 ? 'y' : 'ies'}, ` : ''}` +
          `${data.env ? 'a vault' : 'no vault'} with ${data.blobs.length} file(s).` +
          (data.notes.length ? `\n  ${data.notes.join('\n  ')}` : ''),
      );
    }
  });
  return report;
}

function parseArgs(argv) {
  const args = { only: [], dryRun: false };
  const rest = [];
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--owner') args.owner = argv[++i];
    else if (argv[i] === '--tenant') args.tenant = argv[++i];
    else if (argv[i] === '--dry-run') args.dryRun = true;
    else rest.push(argv[i]);
  }
  if (rest[0] && isDir(rest[0]) && !PROJECT_ID.test(rest[0])) args.dataDir = path.resolve(rest.shift());
  else if (rest[0] && isDir(rest[0]) && !isDir(path.join(ROOT, 'data', rest[0]))) args.dataDir = path.resolve(rest.shift());
  args.dataDir ??= path.join(ROOT, 'data');
  args.only = rest;
  return args;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = parseArgs(process.argv.slice(2));
  if (!args.owner || !process.env.DATABASE_URL) {
    process.stderr.write(USAGE);
    process.exit(2);
  }
  const { createDb } = await import('../cloud/db.mjs');
  const db = createDb(process.env.DATABASE_URL);
  try {
    for (const line of await importData(db, args)) process.stdout.write(`${line}\n`);
  } catch (err) {
    if (!(err instanceof Failure)) throw err;
    process.stderr.write(`import: ${err.message}\n`);
    process.exitCode = 1;
  } finally {
    await db.close();
  }
}
