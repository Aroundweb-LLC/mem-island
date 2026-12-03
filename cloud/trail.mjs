// What agents' sessions did, from the changes they signed (MI-100, MI-103): nothing is recorded for
// it, it is read from the versions Postgres keeps already (cards, comments, documents, entities,
// ADRs, reviews), each with its signature (011_signatures.sql), which names the agent's harness,
// model and session. Reads are not changes, and none of MCP's calls is here.
//
// A card's trail: the sessions that changed the card (a version or a comment), and what each
// changed elsewhere in the project while the card was the last one it touched, and within
// TRAIL_HOURS of that touch (a claim's hours). Making a card is not touching it: an agent that
// proposes cards while it works keeps its work on the card it holds.

/** How long after a session last touched a card its other changes still count for it. */
export const TRAIL_HOURS = 4;
/** The most changes one read gives. */
export const TRAIL_LIMIT = 2000;

/** A session's name, as the Agents page groups them. */
export const sessionKey = (agent = {}) => [agent.harness ?? '', agent.model ?? '', agent.session ?? ''].join('|');

/**
 * Every change agents signed through MCP in these projects since `since` (oldest first, at most
 * TRAIL_LIMIT): its kind, project, what it changed (a card's or an ADR's or a review's number, a
 * document's or an entity's id) and its name, when, whether it made it or deleted it, whether a
 * document was in the memory, and the agent's signature.
 */
export async function signedChanges(c, projectIds, { since = null, session = null } = {}) {
  // A session's own changes alone, when one is named: the signature's agent, as it signed.
  const own = session
    ? `and s.signature #>> '{agent,harness}' = $3 and s.signature #>> '{agent,model}' = $4 and s.signature #>> '{agent,session}' = $5`
    : '';
  const args = [projectIds, since, ...(session ? [session.harness, session.model, session.session] : [])];
  const { rows } = await c.query(
    `select * from (
       select 'card' as kind, v.project_id, v.number::text as ref, v.card->>'title' as name, v.at, v.signature,
              not exists (select 1 from app.card_revisions w where w.project_id = v.project_id and w.number = v.number and w.id < v.id) as created,
              coalesce((v.card->>'deleted')::boolean, false) as deleted, false as memory, v.card->>'status' as status
         from app.card_revisions v where v.project_id = any($1) and v.via = 'mcp'
       union all
       select 'comment', k.project_id, k.number::text, c.title, k.created, k.signature, true, false, false, null
         from app.card_comments k join app.cards c on c.project_id = k.project_id and c.number = k.number
         where k.project_id = any($1) and k.via = 'mcp'
       union all
       select 'document', r.project_id, r.document::text, r.became->>'name', r.at, r.signature, r.was is null,
              coalesce((r.became->>'deleted')::boolean, false), r.became_in or coalesce(r.was_in, false), null
         from app.document_revisions r where r.project_id = any($1) and r.via = 'mcp'
       union all
       select 'entity', e.project_id, e.entity::text, e.state->>'name', e.at, e.signature,
              not exists (select 1 from app.entity_revisions w where w.project_id = e.project_id and w.entity = e.entity and w.id < e.id),
              coalesce((e.state->>'deleted')::boolean, false), false, null
         from app.entity_revisions e where e.project_id = any($1) and e.via = 'mcp'
       union all
       select 'adr', a.project_id, a.number::text, a.adr->>'title', a.at, a.signature,
              not exists (select 1 from app.adr_revisions w where w.project_id = a.project_id and w.number = a.number and w.id < a.id),
              false, false, a.adr->>'status'
         from app.adr_revisions a where a.project_id = any($1) and a.via = 'mcp'
       union all
       select 'review', r.project_id, r.number::text, r.title, r.created, r.signature, true, r.deleted_at is not null, false, null
         from app.reviews r where r.project_id = any($1) and r.via = 'mcp'
     ) s
     where s.signature ? 'agent' and ($2::timestamptz is null or s.at >= $2) ${own}
     order by s.at, s.kind limit ${TRAIL_LIMIT}`,
    args,
  );
  return rows;
}

/** A change as the page reads it. */
export function changeOut(ch, keyOf) {
  return {
    kind: ch.kind,
    ...(ch.kind === 'card' || ch.kind === 'comment' ? { key: keyOf(ch.project_id, Number(ch.ref)) } : {}),
    ...(ch.kind === 'adr' || ch.kind === 'review' ? { number: Number(ch.ref) } : {}),
    ...(ch.kind === 'document' || ch.kind === 'entity' ? { id: ch.ref } : {}),
    name: ch.name ?? '',
    at: ch.at.toISOString(),
    ...(ch.created ? { created: true } : {}),
    ...(ch.deleted ? { deleted: true } : {}),
    ...(ch.memory ? { memory: true } : {}),
    ...(ch.status ? { status: ch.status } : {}),
  };
}

/** What a session says of itself, as it said it last. */
function sessionOf(changes) {
  const one = {};
  for (const ch of changes) {
    const agent = ch.signature.agent ?? {};
    for (const field of ['harness', 'model', 'session', 'version', 'sessionUrl', 'repo', 'branch', 'runsOn']) if (agent[field]) one[field] = agent[field];
  }
  return one;
}

/**
 * A card's trail, from the project's signed changes (`signedChanges`, oldest first): for each
 * session that changed the card, its first and last touch of it and what it changed elsewhere
 * while the card was the last it touched. The latest session first.
 */
export function cardTrail(changes, projectId, number, keyOf) {
  const ref = String(number);
  const onCard = (ch) => ch.project_id === projectId && ch.ref === ref && (ch.kind === 'comment' || (ch.kind === 'card' && !ch.created));
  const bySession = new Map();
  for (const ch of changes) {
    const id = sessionKey(ch.signature.agent);
    if (!bySession.has(id)) bySession.set(id, []);
    bySession.get(id).push(ch);
  }
  const window = TRAIL_HOURS * 3600 * 1000;
  const sessions = [];
  for (const list of bySession.values()) {
    if (!list.some(onCard)) continue;
    let last = null; // The card this session touched last, and when.
    const elsewhere = [];
    const touches = [];
    for (const ch of list) {
      if (ch.project_id !== projectId) continue;
      const touch = ch.kind === 'comment' || (ch.kind === 'card' && !ch.created);
      if (touch) {
        last = { ref: ch.ref, at: ch.at };
        if (ch.ref === ref) touches.push(ch);
        continue;
      }
      // Its own making is not something done elsewhere.
      if (ch.kind === 'card' && ch.ref === ref) continue;
      if (last?.ref === ref && ch.at - last.at <= window) elsewhere.push(ch);
    }
    sessions.push({
      ...sessionOf(list),
      first: touches[0].at.toISOString(),
      last: touches[touches.length - 1].at.toISOString(),
      changes: elsewhere.map((ch) => changeOut(ch, keyOf)),
    });
  }
  return sessions.sort((a, b) => (a.last < b.last ? 1 : -1));
}
