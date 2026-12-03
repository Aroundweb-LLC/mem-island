// What changed while an agent works (ADR-29, MI-155): what concerns a session of an account on a
// project since the board last told it, in brief lines, each naming the object and what happened,
// never its text. A session's own changes are not told: those its account made under its name
// (`agent.session` in the signature). What the owners keep from agents is never told.
//
// What concerns a session:
// - the cards it holds (its claims under its name): moved, edited, commented, a card one of them
//   waits on done, their work merged on GitHub (MI-166);
// - an ADR accepted, rejected or superseded, or its gist changed;
// - the memory's Current state changed;
// - an entity one of its cards names, changed;
// - another session's claim of a card whose scope or entities overlap one of its own (ADR-24).
//
// The cursor (`app.session_cursors`) is the moment up to which it was told. The first call of a
// session sets it and tells nothing: the session reads the project then.
import { MEMORY_FOLDER, overlapsOf } from '../core/board.mjs';

/** The lines a response carries at most; the rest are counted, and the `changes` tool gives them. */
export const CHANGES_NOTE = 10;
/** The most the `changes` tool gives in one call. */
export const CHANGES_MAX = 100;
const BRIEF_STATE = 'Current state';
// A claim holds this long unless renewed, as cloud/store.mjs keeps it.
const CLAIM_HOURS = "interval '4 hours'";

const who = (r) => {
  const name = r.name || 'someone';
  const session = r.signature?.agent?.session;
  return session ? `${name} (session ${session})` : name;
};

/**
 * The changes that concern `session` on `project` since its cursor, the oldest first, and the
 * cursor moved on to the last one told (`limit` of them; past it, `more` counts the rest).
 * `project` is the row `projectBySlug` gives. `c` runs as the caller.
 */
export async function sessionChanges(c, project, session, { limit = CHANGES_NOTE } = {}) {
  const p = project.uuid;
  const { rows: cursor } = await c.query('select told_at from app.session_cursors where project_id = $1 and user_id = app.uid() and session = $2', [p, session]);
  if (!cursor.length) {
    await c.query(
      `insert into app.session_cursors (tenant_id, project_id, user_id, session)
       select p.tenant_id, p.id, app.uid(), $2 from app.projects p where p.id = $1
       on conflict (project_id, user_id, session) do nothing`,
      [p, session],
    );
    return { changes: [], more: 0, first: true };
  }
  const since = cursor[0].told_at;
  const access = project.agentAccess ?? {};
  // Not the session's own: its account under its name.
  const notMine = (actor, signature) => `not (${actor} is not distinct from app.uid() and coalesce(${signature} #>> '{agent,session}', '') = $3)`;
  const args = [p, since, session];
  const found = [];

  if (access.tasks !== false) {
    const { rows: held } = await c.query(
      `select k.number, k.title, k.scope, k.status,
         coalesce((select json_agg(json_build_object('id', e.id, 'name', e.name)) from app.card_entities ce
                     join app.entities e on e.project_id = ce.project_id and e.id = ce.entity and e.deleted_at is null
                   where ce.project_id = k.project_id and ce.card = k.number), '[]') as entities
       from app.card_claims q join app.cards k on k.project_id = q.project_id and k.number = q.number
       where q.project_id = $1 and q.claimed_by = app.uid() and q.holder = $2 and k.deleted_at is null
         and q.at > now() - ${CLAIM_HOURS}`,
      [p, session],
    );
    const numbers = held.map((k) => k.number);
    const key = (n) => `${project.prefix}-${n}`;
    if (numbers.length) {
      // Each version of a held card since, against the one before it.
      const { rows: versions } = await c.query(
        `select v.number, v.at, v.card, v.signature, coalesce(nullif(u.name, ''), u.email) as name,
           (select w.card from app.card_revisions w where w.project_id = v.project_id and w.number = v.number and w.id < v.id order by w.id desc limit 1) as before
         from app.card_revisions v left join app.users u on u.id = v.actor
         where v.project_id = $1 and v.at > $2 and ${notMine('v.actor', 'v.signature')} and v.number = any($4)
         order by v.at`,
        [...args, numbers],
      );
      for (const v of versions) {
        const moved = v.before && v.before.status !== v.card.status;
        const what = v.card.deleted ? 'deleted' : moved ? `moved to ${v.card.status}` : 'edited';
        found.push({ at: v.at, key: key(v.number), line: `${key(v.number)} ${what} by ${who(v)}` });
      }
      const { rows: comments } = await c.query(
        `select k.number, k.created as at, k.signature, coalesce(nullif(u.name, ''), u.email) as name from app.card_comments k left join app.users u on u.id = k.author
         where k.project_id = $1 and k.created > $2 and k.deleted_at is null and ${notMine('k.author', 'k.signature')} and k.number = any($4)
         order by k.created`,
        [...args, numbers],
      );
      for (const k of comments) found.push({ at: k.at, key: key(k.number), line: `${key(k.number)}: a comment by ${who(k)}` });
      // A card one of them waits on, done since.
      const { rows: blockers } = await c.query(
        `select b.card, b.blocker, v.at, v.signature, coalesce(nullif(u.name, ''), u.email) as name from app.card_blockers b
           join app.card_revisions v on v.project_id = b.project_id and v.number = b.blocker
           left join app.users u on u.id = v.actor
         where b.project_id = $1 and v.at > $2 and ${notMine('v.actor', 'v.signature')} and b.card = any($4)
           and v.card ->> 'status' = 'done'
           and coalesce((select w.card ->> 'status' from app.card_revisions w where w.project_id = v.project_id and w.number = v.number and w.id < v.id order by w.id desc limit 1), '') <> 'done'
         order by v.at`,
        [...args, numbers],
      );
      for (const b of blockers) found.push({ at: b.at, key: key(b.blocker), line: `${key(b.blocker)}, which ${key(b.card)} waits on, is done (${who(b)})` });
      // Its work merged since (MI-166): a commit naming it on the default branch, or a pull request merged.
      // GitHub's, not a session's, so told even when the session pushed it: move the card on when it is done.
      const { rows: merged } = await c.query(
        `select number, kind, ref, title, merged_at as at from app.card_links
         where project_id = $1 and merged_at > $2 and number = any($3) order by merged_at`,
        [p, since, numbers],
      );
      for (const m of merged) {
        const what = m.kind === 'pull' ? `pull request #${m.ref} merged` : `commit ${m.ref.slice(0, 7)} reached the default branch`;
        found.push({ at: m.at, key: key(m.number), line: `${key(m.number)}: ${what} ("${m.title}"); move it to done once its work is finished` });
      }
      // Another session's claim since, of a card whose scope or entities overlap one it holds.
      const { rows: claims } = await c.query(
        `select q.number, q.holder, q.at, k.title, k.status, k.scope,
           coalesce((select json_agg(json_build_object('id', e.id, 'name', e.name)) from app.card_entities ce
                       join app.entities e on e.project_id = ce.project_id and e.id = ce.entity and e.deleted_at is null
                     where ce.project_id = k.project_id and ce.card = k.number), '[]') as entities
         from app.card_claims q join app.cards k on k.project_id = q.project_id and k.number = q.number
         where q.project_id = $1 and q.at > $2 and not (q.claimed_by = app.uid() and q.holder = $3) and k.deleted_at is null
           and q.at > now() - ${CLAIM_HOURS}
         order by q.at`,
        args,
      );
      for (const q of claims) {
        const other = { key: key(q.number), title: q.title, status: q.status, scope: q.scope, entities: q.entities, claim: { holder: q.holder } };
        for (const mine of held) {
          const overlap = overlapsOf({ key: key(mine.number), scope: mine.scope, entities: mine.entities }, [other])[0];
          if (!overlap) continue;
          const on = [...(overlap.paths ?? []), ...(overlap.entities ?? []).map((e) => `entity ${e}`)].join(', ');
          found.push({ at: q.at, key: other.key, line: `${other.key} claimed by session ${q.holder}: it overlaps ${key(mine.number)} (${on})` });
          break;
        }
      }
      // An entity one of them names, changed since.
      if (access.entities !== false) {
        const ids = [...new Set(held.flatMap((k) => k.entities.map((e) => e.id)))];
        if (ids.length) {
          const { rows } = await c.query(
            `select r.at, r.state ->> 'name' as entity, r.signature, coalesce(nullif(u.name, ''), u.email) as name from app.entity_revisions r left join app.users u on u.id = r.actor
             where r.project_id = $1 and r.at > $2 and ${notMine('r.actor', 'r.signature')} and r.entity = any($4::uuid[])
             order by r.at`,
            [...args, ids],
          );
          for (const r of rows) found.push({ at: r.at, key: `entity:${r.entity}`, line: `Entity ${r.entity} changed by ${who(r)}` });
        }
      }
    }
  }

  if (access.decisions !== false) {
    const { rows } = await c.query(
      `select v.number, v.at, v.adr ->> 'status' as status, v.adr ->> 'gist' as gist, v.signature, coalesce(nullif(u.name, ''), u.email) as name,
         (select w.adr from app.adr_revisions w where w.project_id = v.project_id and w.number = v.number and w.id < v.id order by w.id desc limit 1) as before
       from app.adr_revisions v left join app.users u on u.id = v.actor
       where v.project_id = $1 and v.at > $2 and ${notMine('v.actor', 'v.signature')}
       order by v.at`,
      args,
    );
    for (const v of rows) {
      const decided = ['accepted', 'rejected', 'superseded'].includes(v.status) && v.before?.status !== v.status;
      const gist = v.before && (v.before.gist ?? '') !== (v.gist ?? '');
      if (decided) found.push({ at: v.at, key: `ADR-${v.number}`, line: `ADR-${v.number} ${v.status} by ${who(v)}` });
      else if (gist) found.push({ at: v.at, key: `ADR-${v.number}`, line: `ADR-${v.number}: its gist changed by ${who(v)}` });
    }
  }

  if (access.memory !== false) {
    const { rows } = await c.query(
      `select r.at, r.signature, coalesce(nullif(u.name, ''), u.email) as name from app.document_revisions r
         join app.documents d on d.project_id = r.project_id and d.id = r.document
         join app.document_folders f on f.project_id = d.project_id and f.id = d.folder
         left join app.users u on u.id = r.actor
       where r.project_id = $1 and r.at > $2 and ${notMine('r.actor', 'r.signature')}
         and lower(f.name) = lower($4) and d.name = $5 and d.deleted_at is null
       order by r.at`,
      [...args, MEMORY_FOLDER, BRIEF_STATE],
    );
    for (const r of rows) found.push({ at: r.at, key: 'Current state', line: `Current state changed by ${who(r)}` });
  }

  found.sort((a, b) => new Date(a.at) - new Date(b.at));
  // Those of the same moment as the last told go with it, so that the cursor skips none of them.
  let end = Math.min(limit, found.length);
  while (end > 0 && end < found.length && +new Date(found[end].at) === +new Date(found[end - 1].at)) end += 1;
  const told = found.slice(0, end);
  const more = found.length - told.length;
  // Up to the last told when some wait, else up to now: nothing is told twice or skipped.
  if (more) {
    await c.query('update app.session_cursors set told_at = $3, updated = now() where project_id = $1 and user_id = app.uid() and session = $2', [p, session, told[told.length - 1].at]);
  } else {
    await c.query('update app.session_cursors set told_at = greatest(told_at, now()), updated = now() where project_id = $1 and user_id = app.uid() and session = $2', [p, session]);
  }
  return { changes: told.map((x) => ({ at: new Date(x.at).toISOString(), key: x.key, line: x.line })), more };
}
