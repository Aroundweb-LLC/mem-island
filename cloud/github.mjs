// GitHub's webhooks, for the repositories a project links (app.project_repos): the commits and
// pull requests that name one of the project's cards go on that card (app.card_links), a pull
// request with whether it is a draft and how its checks stand (check_suite, MI-109). A card
// is named by its key: STV-12 in a commit's message or a pull request's title, or stv-12 in
// the branch's name. Nothing moves a card; the links only show where its work is. A repository
// linked through the Mem-Island GitHub App (cloud/github-app.mjs) delivers to the App's one
// webhook (appHook); one linked the old way, to its own (hook).
import { createHmac, timingSafeEqual } from 'node:crypto';
import { HttpError } from '../core/board.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// GitHub sends a push with up to 20 commits: a few hundred kB at most.
export const HOOK_MAX = 2 * 1024 * 1024;
const TITLE_MAX = 300;

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The card numbers `text` names with the project's prefix (in any case when `anyCase`). */
export function cardNumbers(prefix, text, { anyCase = false } = {}) {
  const found = new Set();
  const re = new RegExp(`(?<![A-Za-z0-9])${escapeRe(prefix)}-([1-9]\\d{0,5})(?![0-9])`, anyCase ? 'gi' : 'g');
  for (const m of String(text ?? '').matchAll(re)) found.add(Number(m[1]));
  return found;
}

/** The delivery is GitHub's: its X-Hub-Signature-256 is the body's HMAC with the secret. */
export function signedBy(secret, body, header) {
  const given = /^sha256=([0-9a-f]{64})$/i.exec(header ?? '');
  if (!given || !secret) return false;
  const want = createHmac('sha256', secret).update(body).digest();
  return timingSafeEqual(want, Buffer.from(given[1], 'hex'));
}

const firstLine = (s) => String(s ?? '').split('\n')[0].trim().slice(0, TITLE_MAX);

/** What an event brings: each commit or pull request, with the text that may name cards. */
export function linksFromEvent(event, payload) {
  if (event === 'push') {
    if (payload.deleted || !String(payload.ref ?? '').startsWith('refs/heads/')) return [];
    const branch = payload.ref.slice('refs/heads/'.length);
    // A push to the repository's default branch is the card's work merged (MI-166).
    const merged = Boolean(branch) && branch === payload.repository?.default_branch;
    return (payload.commits ?? []).map((c) => ({
      kind: 'commit',
      ref: String(c.id ?? ''),
      title: firstLine(c.message),
      text: String(c.message ?? ''),
      url: String(c.url ?? ''),
      author: String(c.author?.username || c.author?.name || ''),
      branch,
      state: '',
      merged,
      at: c.timestamp ?? new Date().toISOString(),
    }));
  }
  if (event === 'pull_request' && payload.pull_request) {
    const pr = payload.pull_request;
    return [
      {
        kind: 'pull',
        ref: String(pr.number),
        title: firstLine(pr.title),
        text: String(pr.title ?? ''),
        url: String(pr.html_url ?? ''),
        author: String(pr.user?.login ?? ''),
        branch: String(pr.head?.ref ?? ''),
        state: pr.merged ? 'merged' : String(pr.state ?? ''),
        draft: Boolean(pr.draft),
        merged: Boolean(pr.merged),
        at: pr.merged_at ?? pr.closed_at ?? pr.updated_at ?? pr.created_at ?? new Date().toISOString(),
      },
    ];
  }
  return [];
}

const FAILING = new Set(['failure', 'timed_out', 'cancelled', 'action_required', 'startup_failure']);

/**
 * What a check suite says of the pull requests it ran for (MI-109): pending while it runs, then
 * passing or failing; a neutral or skipped one says nothing. The last suite reported wins.
 */
export function checksFromEvent(event, payload) {
  if (event !== 'check_suite' || !payload.check_suite) return null;
  const suite = payload.check_suite;
  const pulls = (suite.pull_requests ?? []).map((p) => String(p.number ?? '')).filter((n) => /^\d{1,9}$/.test(n));
  if (!pulls.length) return null;
  let checks = null;
  if (payload.action === 'requested' || payload.action === 'rerequested') checks = 'pending';
  else if (payload.action === 'completed') checks = suite.conclusion === 'success' ? 'passing' : FAILING.has(suite.conclusion) ? 'failing' : null;
  return checks ? { pulls, checks } : null;
}

/**
 * Keeps on the project's cards what one delivery brings: each commit or pull request that names a
 * live card of the project (`link`: its repository's row, with the project's prefix).
 */
async function keep(c, link, event, payload) {
  let linked = 0;
  // A check suite changes the pull requests the board has already, and makes none.
  const ran = checksFromEvent(event, payload);
  if (ran) {
    const { rowCount } = await c.query(
      `update app.card_links set checks = $4 where project_id = $1 and repo = $2 and kind = 'pull' and ref = any($3) and checks <> $4`,
      [link.project_id, link.repo, ran.pulls, ran.checks],
    );
    linked += rowCount;
  }
  const items = linksFromEvent(event, payload).filter((item) => item.ref && item.url);
  const wanted = new Map();
  for (const item of items) {
    const numbers = new Set([...cardNumbers(link.prefix, item.text), ...cardNumbers(link.prefix, item.branch, { anyCase: true })]);
    for (const n of numbers) wanted.set(`${n}:${item.kind}:${item.ref}`, { ...item, number: n });
  }
  if (wanted.size) {
    const numbers = [...new Set([...wanted.values()].map((w) => w.number))];
    const { rows: live } = await c.query('select number from app.cards where project_id = $1 and deleted_at is null and number = any($2)', [
      link.project_id,
      numbers,
    ]);
    const alive = new Set(live.map((r) => r.number));
    for (const w of wanted.values()) {
      if (!alive.has(w.number)) continue;
      await c.query(
        `insert into app.card_links (tenant_id, project_id, number, repo, kind, ref, title, url, author, branch, state, at, draft, merged_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, case when $14 then now() end)
         on conflict (project_id, number, repo, kind, ref) do update set
           title = excluded.title, url = excluded.url, state = excluded.state, draft = excluded.draft,
           at = case when excluded.kind = 'pull' then excluded.at else app.card_links.at end,
           -- Merged once is merged (MI-166): a later push of the same commit elsewhere changes nothing.
           merged_at = coalesce(app.card_links.merged_at, excluded.merged_at)`,
        [link.tenant_id, link.project_id, w.number, link.repo, w.kind, w.ref, w.title, w.url, w.author, w.branch, w.state, w.at, Boolean(w.draft), Boolean(w.merged)],
      );
      linked += 1;
    }
  }
  await c.query('update app.project_repos set last_delivery = now(), last_event = $2 where id = $1', [link.id, String(event ?? '').slice(0, 40)]);
  return linked;
}

function parse(body) {
  try {
    return JSON.parse(body.toString('utf8'));
  } catch {
    throw new HttpError(400, 'invalid_json');
  }
}

export function createGithub(db) {
  return {
    /**
     * A delivery to /api/github/<id>: checked against that link's secret, then each commit or
     * pull request that names a live card of the project is kept on it. A repository linked
     * through the App since takes the App's deliveries instead: this one is answered, and dropped.
     */
    async hook(id, { event, signature, body }) {
      if (!UUID.test(id ?? '')) throw new HttpError(404, 'not_found');
      return db.asOwner(async (c) => {
        const { rows } = await c.query(
          `select r.id, r.tenant_id, r.project_id, r.repo, r.installation_id, s.secret, p.prefix
           from app.project_repos r join app.repo_secrets s on s.repo_id = r.id join app.projects p on p.id = r.project_id
           where r.id = $1`,
          [id],
        );
        if (!rows.length) throw new HttpError(404, 'not_found');
        const link = rows[0];
        if (!signedBy(link.secret, body, signature)) throw new HttpError(401, 'bad_signature');
        const payload = parse(body);
        const repo = String(payload.repository?.full_name ?? '').toLowerCase();
        if (repo && repo !== link.repo) throw new HttpError(409, 'other_repository');
        if (link.installation_id) return { ok: true, linked: 0, via: 'app' };
        return { ok: true, linked: await keep(c, link, event, payload) };
      });
    },

    /**
     * A delivery to the App's webhook, /api/github/app, signed with its secret (`secret`): what a
     * repository linked through one of its installations brings, to each project that links it.
     * An installation deleted on GitHub goes from the board too; its links stay, delivering nothing.
     */
    async appHook({ secret, event, signature, body }) {
      if (!signedBy(secret, body, signature)) throw new HttpError(401, 'bad_signature');
      const payload = parse(body);
      const installation = Number(payload.installation?.id);
      return db.asOwner(async (c) => {
        if (event === 'installation' && payload.action === 'deleted' && Number.isSafeInteger(installation)) {
          await c.query('delete from app.github_installations where id = $1', [installation]);
          return { ok: true, linked: 0 };
        }
        const repo = String(payload.repository?.full_name ?? '').toLowerCase();
        if (!repo || !Number.isSafeInteger(installation)) return { ok: true, linked: 0 };
        const { rows } = await c.query(
          `select r.id, r.tenant_id, r.project_id, r.repo, p.prefix
           from app.project_repos r join app.projects p on p.id = r.project_id
           where r.repo = $1 and r.installation_id = $2`,
          [repo, installation],
        );
        let linked = 0;
        for (const link of rows) linked += await keep(c, link, event, payload);
        return { ok: true, linked, projects: rows.length };
      });
    },
  };
}
