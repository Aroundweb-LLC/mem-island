// The connection to Postgres. Every request's work is one transaction: as the role
// mem_island_app, with its user and tenant set for row-level security, or as the owner for the
// few things no single user may do (signing in, approvals, imports, backups).
import pg from 'pg';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Where a request came from, which the database's triggers check: page, mcp or cli.
const VIA = ['page', 'mcp', 'cli'];

// Always TLS, with the server's certificate checked: pg reads sslmode=require as verify-full
// already and warns that it will not. A local address without sslmode, or sslmode=disable (the
// VPS's socket), is left without.
export function verifyFull(connectionString) {
  let url;
  try {
    url = new URL(connectionString);
  } catch {
    return connectionString;
  }
  url.searchParams.delete('channel_binding');
  const mode = url.searchParams.get('sslmode');
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (mode === 'disable' || (local && !mode)) return url.toString();
  url.searchParams.set('sslmode', 'verify-full');
  return url.toString();
}

// int8 (counts, identities) as numbers: the board's counts and ids stay far below 2^53.
pg.types.setTypeParser(20, (value) => Number(value));

export function createDb(connectionString, { max = 5 } = {}) {
  const pool = new pg.Pool({ connectionString: verifyFull(connectionString), max, idleTimeoutMillis: 10_000 });
  // A dropped idle connection must not end the process; the next query opens another.
  pool.on('error', () => {});

  /**
   * Runs work(client) in a transaction. With `as` ({ userId, tenantId, via, projects?,
   * readOnly?, signature? }) it runs as mem_island_app for that user, in only the projects named
   * (their ids; null for all of the user's), changes nothing when readOnly or when its workspace
   * is read only (MI-28, migration 042; `account` for what is the person's own, not the
   * workspace's: their notifications), and signs what it changes with `signature` (migration
   * 011); without, as the owner.
   */
  async function tx(work, as = null, begin = null) {
    if (as && (!UUID.test(as.userId ?? '') || (as.tenantId && !UUID.test(as.tenantId)))) {
      throw new Error('tx: the user and tenant must be ids');
    }
    if (as?.projects != null && !(Array.isArray(as.projects) && as.projects.length && as.projects.every((p) => UUID.test(p)))) {
      throw new Error('tx: the projects must be ids');
    }
    const via = as && VIA.includes(as.via) ? as.via : '';
    const projects = as?.projects ? as.projects.join(',') : '';
    // Base64 keeps the signature's text, whatever an agent put in it, out of the SQL's quotes.
    const signature = as?.signature ? Buffer.from(JSON.stringify(as.signature), 'utf8').toString('base64') : '';
    const client = await pool.connect();
    try {
      // One round trip: the ids and `via` are checked above, so they can go in the text.
      await client.query(
        begin ??
          (as
            ? `begin${as.readOnly ? ' read only' : ''}; select set_config('app.user_id', '${as.userId}', true), set_config('app.tenant_id', '${as.tenantId ?? ''}', true), set_config('app.via', '${via}', true), set_config('app.projects', '${projects}', true), set_config('app.signature', '${signature}', true); set local role mem_island_app${as.account ? '' : "; select set_config('transaction_read_only', 'on', true) where app.workspace_read_only()"}`
            : 'begin'),
      );
      const result = await work(client);
      await client.query('commit');
      return result;
    } catch (err) {
      await client.query('rollback').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  return {
    tx,
    asUser: (as, work) => tx(work, as),
    asOwner: (work) => tx(work, null),
    // The operator's console (MI-33, migration 045): the accounts' tables and counts, no content.
    asOperator: (work) => tx(work, null, 'begin; set local role mem_island_operator'),
    close: () => pool.end(),
  };
}
