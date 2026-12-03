// Brings the cloud database up to date: applies each cloud/migrations/NNN_*.sql that it has
// not applied yet, in order, each in its own transaction.
//   DATABASE_URL=postgresql://… node bin/migrate.mjs
// DATABASE_URL is the database's owner's connection string. On the VPS, bin/deploy-vps.sh runs it
// at each deploy (vps/release.sh).
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const MIGRATIONS = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), 'cloud', 'migrations');

/**
 * The migrations of `dir`, in order, each with its version (its first three digits). Two with the
 * same number are refused: the one applied second would be taken as done and never run (MI-167).
 */
export async function migrationFiles(dir = MIGRATIONS) {
  const files = (await readdir(dir)).filter((f) => /^\d{3}_.+\.sql$/.test(f)).sort();
  const seen = new Map();
  for (const file of files) {
    const version = Number(file.slice(0, 3));
    if (seen.has(version)) throw new Error(`two migrations are numbered ${file.slice(0, 3)}: ${seen.get(version)} and ${file}; give the newer the next free number`);
    seen.set(version, file);
  }
  return files.map((file) => ({ file, version: Number(file.slice(0, 3)) }));
}

/** Applies the pending migrations with `client` (a connected pg client); returns their versions. */
export async function migrate(client, dir = MIGRATIONS) {
  await client.query(`
    create schema if not exists app;
    create table if not exists app.schema_migrations (
      version integer primary key,
      applied_at timestamptz not null default now()
    );`);
  const files = await migrationFiles(dir);
  const { rows } = await client.query('select coalesce(max(version), 0) as v from app.schema_migrations');
  const current = Number(rows[0].v);
  const applied = [];
  for (const { file, version } of files) {
    if (version <= current) continue;
    const sql = await readFile(path.join(dir, file), 'utf8');
    await client.query('begin');
    try {
      await client.query(sql);
      await client.query('insert into app.schema_migrations (version) values ($1)', [version]);
      await client.query('commit');
    } catch (err) {
      await client.query('rollback');
      throw new Error(`${file}: ${err.message}`);
    }
    applied.push(version);
  }
  return applied;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.env.DATABASE_URL) {
    process.stderr.write('migrate: set DATABASE_URL to the owner connection string of the branch\n');
    process.exit(2);
  }
  const { default: pg } = await import('pg');
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    const applied = await migrate(client);
    process.stdout.write(applied.length ? `Applied ${applied.join(', ')}.\n` : 'Up to date.\n');
  } catch (err) {
    process.stderr.write(`migrate: ${err.message}\n`);
    process.exitCode = 1;
  } finally {
    await client.end();
  }
}
