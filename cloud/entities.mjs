// Entities on Postgres (ADR-7, MI-84, 053_entities.sql): a project's concepts, each with its fields
// (a name and a text, in an order) and its links to other entities, as the page reads and writes
// them. The store takes these in (cloud/store.mjs), with its own transaction and checks. Postgres
// keeps each version of an entity whole, as its transaction ends, and signs it; here they are read,
// and one is brought back.
import { randomUUID } from 'node:crypto';
import {
  ENTITY_FIELDS_MAX,
  ENTITY_LINKS_MAX,
  HttpError,
  entityBody,
  entityFieldsInput,
  entityKind,
  entityLine,
  entityLinksInput,
  entityName,
  fieldName,
  fieldText,
  linkLabel,
  linkNote,
  now,
} from '../core/board.mjs';
import { diffCount } from '../core/diff.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// How many versions a page of them holds.
const VERSIONS_PAGE = 50;
// What a version may change, as it names them.
const PARTS = ['name', 'kind', 'line', 'body', 'fields', 'links'];
// How many entities a card or an ADR names.
const ENTITY_REFS_MAX = 50;

// A version as the queries read it, of app.entity_revisions v with its author u: whether the entity
// is still as it left it, whether it is the reader's own on the page, and whether it was undone.
const VERSION_COLUMNS = `v.id, v.entity, v.first_at, v.at, v.via, v.state, v.signature, v.undoes,
           v.state = app.entity_state(v.project_id, v.entity) as current,
           v.actor = app.uid() and v.via = 'page' as yours,
           exists (select 1 from app.entity_revisions z where z.undoes = v.id) as undone,
           u.name as by_name, u.email`;

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
/** What the memory's assistant says, open, of an entity (MI-90), the latest first: as the store gives a document's. */
const adviceOf = (rows) => (rows ?? []).map((a) => ({ id: Number(a.id), kind: a.kind, source: a.source, score: Number(a.score), model: a.model, at: new Date(a.at).toISOString() }));
// Its open advice, as a column of a query over app.entities e.
const ADVICE = `(select json_agg(json_build_object('id', a.id, 'kind', a.kind, 'source', a.source, 'score', a.score, 'model', a.model, 'at', a.at) order by a.at desc, a.id desc)
                from app.memory_advice a where a.project_id = e.project_id and a.entity = e.id and a.closed_at is null) as advice`;

/**
 * Where a field stands (ADR-7 point 5, MI-89), from the live cards that carry it out: no card yet,
 * open while one of them is not done, done once every one is. Worked out as it is read.
 */
export const standingOf = (cards) => (!cards.length ? 'no card' : cards.some((k) => k.status !== 'done') ? 'open' : 'done');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * The store's part for entities: `methods`, which the store gives as its own,
 * `deletedEntities`, for its list of what was deleted, `entityNews`, for the Dashboard, and what its
 * cards and ADRs name them with (`setCardEntities`, `setAdrEntities`, `entityNames`, and for the
 * fields a card carries out `setCardFields`, `carriedOut` and `cardEntities`). `run(as, work)` is the store's transaction
 * as the user, `projectBySlug` its read of a project with the caller's role, `needWrite` its check
 * of that role, and `signedFrom` how it shows a signature.
 */
export function entityStore({ run, projectBySlug, needWrite, signedFrom }) {
  /** An entity without its text: the page's list. */
  const entityOut = ({ signature, ...entity }) => ({
    ...entity,
    ...(signature ? { signed: signedFrom({ at: entity.updated, via: signature.via, signature }) } : {}),
  });

  async function entityRow(c, project, entityId, lock = false) {
    if (!UUID.test(entityId ?? '')) throw new HttpError(404, 'entity_not_found');
    const { rows } = await c.query(
      `select id, name, kind, line, body, created, updated, signature from app.entities
       where project_id = $1 and id = $2 and deleted_at is null${lock ? ' for update' : ''}`,
      [project.uuid, entityId],
    );
    if (!rows.length) throw new HttpError(404, 'entity_not_found');
    return rows[0];
  }

  /** What the memory's assistant says of the entity, open (MI-90): that it may be out of date, or contradicts or repeats another place. */
  async function entityAdvice(c, project, entityId) {
    const { rows } = await c.query(`select ${ADVICE} from app.entities e where e.project_id = $1 and e.id = $2`, [project.uuid, entityId]);
    return adviceOf(rows[0]?.advice);
  }

  /** An entity in full: its text, its fields in their order, the links that go from it and those that come to it. */
  async function entityFull(c, project, entityId) {
    const row = await entityRow(c, project, entityId);
    // Each field with the live cards that carry it out (MI-89): where it stands comes from them.
    const { rows: fields } = await c.query(
      `select f.id, f.name, f.body,
         (select coalesce(json_agg(json_build_object('number', k.number, 'title', k.title, 'status', k.status) order by k.number), '[]')
            from app.card_fields x join app.cards k on k.project_id = x.project_id and k.number = x.card and k.deleted_at is null
            where x.project_id = f.project_id and x.field = f.id) as cards
       from app.entity_fields f where f.project_id = $1 and f.entity = $2 order by f.position, f.created_at, f.id`,
      [project.uuid, row.id],
    );
    // A link to or from a deleted entity waits for it to come back.
    const { rows: links } = await c.query(
      `select l.id, l.from_entity, l.label, l.note, o.id as other, o.name, o.kind, o.line
       from app.entity_links l
       join app.entities o on o.project_id = l.project_id and o.id = case when l.from_entity = $2 then l.to_entity else l.from_entity end
       where l.project_id = $1 and (l.from_entity = $2 or l.to_entity = $2) and o.deleted_at is null
       order by lower(l.label), lower(o.name), l.id`,
      [project.uuid, row.id],
    );
    const other = (l) => ({ id: l.other, name: l.name, kind: l.kind, line: l.line });
    // The work and the calls that shaped it (MI-87): the live cards and decisions that name it.
    const { rows: cards } = await c.query(
      `select k.number, k.title, k.status from app.card_entities x join app.cards k on k.project_id = x.project_id and k.number = x.card
       where x.project_id = $1 and x.entity = $2 and k.deleted_at is null order by k.number`,
      [project.uuid, row.id],
    );
    const { rows: adrs } = await c.query(
      `select a.number, a.title, a.status from app.adr_entities x join app.adrs a on a.project_id = x.project_id and a.number = x.adr
       where x.project_id = $1 and x.entity = $2 and a.deleted_at is null order by a.number`,
      [project.uuid, row.id],
    );
    return {
      ...entityOut(row),
      fields: fields.map((f) => ({
        id: f.id,
        name: f.name,
        text: f.body,
        standing: standingOf(f.cards),
        cards: f.cards.map((k) => ({ key: `${project.prefix}-${k.number}`, title: k.title, status: k.status })),
      })),
      links: links.filter((l) => l.from_entity === row.id).map((l) => ({ id: l.id, label: l.label, note: l.note, to: other(l) })),
      linkedFrom: links.filter((l) => l.from_entity !== row.id).map((l) => ({ id: l.id, label: l.label, note: l.note, from: other(l) })),
      cards: cards.map((k) => ({ key: `${project.prefix}-${k.number}`, title: k.title, status: k.status })),
      adrs: adrs.map((a) => ({ key: `ADR-${a.number}`, number: a.number, title: a.title, status: a.status })),
      advice: await entityAdvice(c, project, row.id),
    };
  }

  /**
   * The project's live entities that `refs` name (MI-87), each by its id or by its name whatever
   * its case, once each: 404 naming those it has none of.
   */
  async function entitiesNamed(c, as, project, refs) {
    if (!Array.isArray(refs) || refs.length > ENTITY_REFS_MAX || refs.some((r) => typeof r !== 'string' || !r.trim())) throw new HttpError(400, 'invalid_entities');
    const wanted = refs.map((r) => r.replace(/\s+/g, ' ').trim());
    if (!wanted.length) return [];
    const { rows } = await c.query(
      `select r.n::int as n, e.id, e.name, e.kind, e.line
       from unnest($2::text[]) with ordinality as r(ref, n)
       left join app.entities e on e.project_id = $1 and e.deleted_at is null and (e.id::text = lower(r.ref) or lower(e.name) = lower(r.ref))
       order by r.n, e.id`,
      [project.uuid, wanted],
    );
    const missing = rows.filter((r) => !r.id).map((r) => wanted[r.n - 1]);
    if (missing.length) throw new HttpError(404, 'entity_not_found', { entities: missing, ...(as.via === 'mcp' ? { hint: 'list_entities gives their names.' } : {}) });
    const seen = new Set();
    return rows
      .filter((r) => !seen.has(r.id) && seen.add(r.id))
      .map(({ id, name, kind, line }) => ({ id, name, kind, line }))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  }

  /**
   * The entities a card or an ADR names become `refs`, the whole list: those not named go, when
   * `mayRemove` lets them (it throws otherwise). One named that was deleted from the page is left
   * as it is, to be back with its entity. Answers the list, by name.
   */
  async function setRefs(c, as, project, { table, column, number }, refs, mayRemove = () => {}) {
    const wanted = await entitiesNamed(c, as, project, refs);
    const ids = wanted.map((e) => e.id);
    const { rows: gone } = await c.query(
      `select x.entity from app.${table} x join app.entities e on e.project_id = x.project_id and e.id = x.entity
       where x.project_id = $1 and x.${column} = $2 and e.deleted_at is null and x.entity <> all ($3::uuid[])`,
      [project.uuid, number, ids],
    );
    if (gone.length) {
      mayRemove();
      await c.query(`delete from app.${table} where project_id = $1 and ${column} = $2 and entity = any ($3::uuid[])`, [project.uuid, number, gone.map((g) => g.entity)]);
    }
    if (ids.length) {
      await c.query(
        `insert into app.${table} (tenant_id, project_id, ${column}, entity, linked_by, via)
         select app.tid(), $1, $2, e, app.uid(), app.via() from unnest($3::uuid[]) as e on conflict do nothing`,
        [project.uuid, number, ids],
      );
    }
    return wanted;
  }
  /** The fields a card carries out (MI-89), by entity in name order, each entity's in their own order: [{ entity, name, fields: [{ id, name }] }]. */
  async function carriedOut(c, project, number) {
    const { rows } = await c.query(
      `select e.id as entity, e.name, f.id as field, f.name as field_name
       from app.card_fields x
       join app.entities e on e.project_id = x.project_id and e.id = x.entity and e.deleted_at is null
       join app.entity_fields f on f.project_id = x.project_id and f.id = x.field
       where x.project_id = $1 and x.card = $2 order by lower(e.name), e.id, f.position, f.created_at, f.id`,
      [project.uuid, number],
    );
    return groupCarried(rows);
  }

  /**
   * The fields a card carries out become `list`, the whole of it: [{ entity, fields }], an entity
   * by its id or name and each field by its id or name, whatever their case. An entity it names
   * here and not yet as one it is about is named so too (the card is about what it carries out).
   * 404 naming the fields the entity has none of. Answers what it now carries out.
   */
  async function setCardFields(c, as, project, number, list) {
    const valid =
      Array.isArray(list) &&
      list.length <= ENTITY_REFS_MAX &&
      list.every((x) => isObject(x) && typeof x.entity === 'string' && Array.isArray(x.fields) && x.fields.length <= ENTITY_FIELDS_MAX && x.fields.every((f) => typeof f === 'string' && f.trim()));
    if (!valid) throw new HttpError(400, 'invalid_carries_out');
    // Each entity by itself, so that the answer names the one a field is missing from.
    const wanted = [];
    for (const entry of list) {
      const [entity] = await entitiesNamed(c, as, project, [entry.entity]);
      if (!entry.fields.length) continue;
      const refs = entry.fields.map((f) => f.replace(/\s+/g, ' ').trim());
      const { rows } = await c.query(
        `select r.n::int as n, f.id from unnest($3::text[]) with ordinality as r(ref, n)
         left join app.entity_fields f on f.project_id = $1 and f.entity = $2 and (f.id::text = lower(r.ref) or lower(f.name) = lower(r.ref))
         order by r.n`,
        [project.uuid, entity.id, refs],
      );
      const missing = rows.filter((r) => !r.id).map((r) => refs[r.n - 1]);
      if (missing.length) throw new HttpError(404, 'field_not_found', { entity: entity.name, fields: missing, ...(as.via === 'mcp' ? { hint: 'get_entity gives its fields.' } : {}) });
      for (const r of rows) wanted.push({ entity: entity.id, field: r.id });
    }
    const entities = [...new Set(wanted.map((w) => w.entity))];
    const fields = [...new Set(wanted.map((w) => w.field))];
    await c.query('delete from app.card_fields where project_id = $1 and card = $2 and field <> all ($3::uuid[])', [project.uuid, number, fields]);
    if (fields.length) {
      await c.query(
        `insert into app.card_entities (tenant_id, project_id, card, entity, linked_by, via)
         select app.tid(), $1, $2, e, app.uid(), app.via() from unnest($3::uuid[]) as e on conflict do nothing`,
        [project.uuid, number, entities],
      );
      await c.query(
        `insert into app.card_fields (tenant_id, project_id, card, entity, field, linked_by, via)
         select app.tid(), $1, $2, f.entity, f.id, app.uid(), app.via() from app.entity_fields f
         where f.project_id = $1 and f.id = any ($3::uuid[]) on conflict do nothing`,
        [project.uuid, number, fields],
      );
    }
    return carriedOut(c, project, number);
  }

  /** The live entities a card is about, by name: as the board's cards give them. */
  async function cardEntities(c, project, number) {
    const { rows } = await c.query(
      `select e.id, e.name, e.kind, e.line from app.card_entities x join app.entities e on e.project_id = x.project_id and e.id = x.entity
       where x.project_id = $1 and x.card = $2 and e.deleted_at is null order by lower(e.name), e.id`,
      [project.uuid, number],
    );
    return rows;
  }

  /** A card's entities, the whole list (app.card_entities): a version of the card (055_entity_refs.sql). */
  const setCardEntities = (c, as, project, number, refs) => setRefs(c, as, project, { table: 'card_entities', column: 'card', number }, refs);
  /** An ADR's entities, the whole list (app.adr_entities): off a decided one, when `mayRemove` lets. */
  const setAdrEntities = (c, as, project, number, refs, mayRemove) => setRefs(c, as, project, { table: 'adr_entities', column: 'adr', number }, refs, mayRemove);

  /** Whether a live entity of the project has that name already, whatever its case. */
  async function nameTaken(c, project, name, except = null) {
    const { rows } = await c.query('select 1 from app.entities where project_id = $1 and lower(name) = lower($2) and deleted_at is null and id is distinct from $3', [
      project.uuid,
      name,
      except,
    ]);
    return rows.length > 0;
  }

  /** The entity changed through one of its fields or links: its last change is now, and whose it is (app.sign). */
  const touch = (c, project, entityId) => c.query('update app.entities set updated = $3 where project_id = $1 and id = $2', [project.uuid, entityId, now()]);

  /**
   * The entity's fields become `fields`, in that order: one with an id is kept and changed, one
   * without is new, and those not named go. `exact` (a version brought back) puts back a field
   * that is gone under the id it had.
   */
  async function setFields(c, project, entityId, fields, { exact = false } = {}) {
    const { rows: current } = await c.query('select id from app.entity_fields where project_id = $1 and entity = $2', [project.uuid, entityId]);
    const have = new Set(current.map((f) => f.id));
    const placed = fields.map((f, i) => ({ ...f, position: i + 1 }));
    const kept = placed.filter((f) => f.id && have.has(f.id));
    const added = placed.filter((f) => !f.id || !have.has(f.id));
    if (!exact && added.some((f) => f.id)) throw new HttpError(404, 'field_not_found');
    const keep = kept.map((f) => f.id);
    await c.query('delete from app.entity_fields where project_id = $1 and entity = $2 and id <> all ($3::uuid[])', [project.uuid, entityId, keep]);
    if (kept.length) {
      // One statement: two fields may swap their names (entity_fields_name is checked as it ends).
      await c.query(
        `update app.entity_fields f set name = v.name, body = v.body, position = v.position
         from unnest($3::uuid[], $4::text[], $5::text[], $6::int[]) as v(id, name, body, position)
         where f.project_id = $1 and f.entity = $2 and f.id = v.id`,
        [project.uuid, entityId, keep, kept.map((f) => f.name), kept.map((f) => f.text), kept.map((f) => f.position)],
      );
    }
    for (const f of added) {
      await c.query('insert into app.entity_fields (tenant_id, project_id, id, entity, name, body, position) values (app.tid(), $1, $2, $3, $4, $5, $6)', [
        project.uuid,
        f.id ?? randomUUID(),
        entityId,
        f.name,
        f.text,
        f.position,
      ]);
    }
  }

  /** A link from the entity to another live one of the project, after its others: not to itself, and the same pair with the same label once. */
  async function addLink(c, project, entityId, link) {
    if (link.to === entityId) throw new HttpError(400, 'link_to_itself');
    const { rows: target } = await c.query('select 1 from app.entities where project_id = $1 and id = $2 and deleted_at is null', [project.uuid, link.to]);
    if (!target.length) throw new HttpError(404, 'entity_not_found', { entity: link.to });
    const { rows: there } = await c.query(
      'select 1 from app.entity_links where project_id = $1 and from_entity = $2 and to_entity = $3 and lower(label) = lower($4)',
      [project.uuid, entityId, link.to, link.label],
    );
    if (there.length) throw new HttpError(409, 'link_exists');
    await c.query(
      `insert into app.entity_links (tenant_id, project_id, id, from_entity, to_entity, label, note, position)
       values (app.tid(), $1, $2, $3, $4, $5, $6, (select coalesce(max(position), 0) + 1 from app.entity_links where project_id = $1 and from_entity = $3))`,
      [project.uuid, randomUUID(), entityId, link.to, link.label, link.note],
    );
  }

  /** A version's id from the API: a positive whole number, else not found (`code`). */
  function versionNumber(n, code = 'version_not_found') {
    const number = Number(n);
    if (!Number.isSafeInteger(number) || number < 1) throw new HttpError(404, code);
    return number;
  }

  /**
   * An entity's versions, the latest first, each with the one before it (`was`) and whether the
   * entity is still as it left it: all of them, those before `before`, or the one `id`.
   */
  async function versionRows(c, project, entityId, { before = null, id = null, limit = VERSIONS_PAGE } = {}) {
    const { rows } = await c.query(
      `select * from (
         select ${VERSION_COLUMNS}, lag(v.state) over (order by v.id) as was
         from app.entity_revisions v left join app.users u on u.id = v.actor
         where v.project_id = $1 and v.entity = $2) r
       where ($3::bigint is null or r.id < $3) and ($4::bigint is null or r.id = $4) order by r.id desc limit $5`,
      [project.uuid, entityId, before, id, limit + 1],
    );
    return rows;
  }

  /** What `now` adds to `was`, takes from it and changes in it: fields or links, each by its id. */
  function delta(was = [], now_ = []) {
    const before = new Map(was.map((x) => [x.id, x]));
    const after = new Set(now_.map((x) => x.id));
    return {
      added: now_.filter((x) => !before.has(x.id)).length,
      removed: was.filter((x) => !after.has(x.id)).length,
      changed: now_.filter((x) => before.has(x.id) && !same(before.get(x.id), x)).length,
    };
  }

  /**
   * A version of an entity: what it did (created, changed, renamed, deleted or restored it), which
   * of its parts it changed, how many lines of its text and how many of its fields and links it
   * added, removed and changed, who made it, whether the entity is as it left it, the change it
   * undid and whether it was undone. With `names` (the project's entities by id), the entity as it
   * was and became, whole, each link naming the entity it goes to.
   */
  function versionOut(r, names = null) {
    const { was, state } = r;
    const changed = was ? PARTS.filter((part) => !same(was[part], state[part])) : [];
    const kind = !was
      ? 'created'
      : state.deleted && !was.deleted
        ? 'deleted'
        : was.deleted && !state.deleted
          ? 'restored'
          : changed.length === 1 && changed[0] === 'name'
            ? 'renamed'
            : 'changed';
    const whole = (s) =>
      s && {
        name: s.name,
        kind: s.kind,
        line: s.line,
        body: s.body,
        ...(s.deleted ? { deleted: true } : {}),
        fields: s.fields ?? [],
        links: (s.links ?? []).map((l) => ({ ...l, toName: names.get(l.to) ?? null })),
      };
    return {
      id: Number(r.id),
      entity: r.entity,
      kind,
      name: state.name,
      firstAt: r.first_at.toISOString(),
      at: r.at.toISOString(),
      changed,
      lines: diffCount(was?.body ?? '', state.body ?? ''),
      fields: delta(was?.fields, state.fields),
      links: delta(was?.links, state.links),
      current: r.current === true,
      ...(r.undoes ? { undoes: Number(r.undoes) } : {}),
      ...(r.undone ? { undone: true } : {}),
      ...(r.yours ? { yours: true } : {}),
      signed: signedFrom({ at: r.at, via: r.via, signature: r.signature, name: r.by_name, email: r.email }),
      ...(names ? { was: whole(was), became: whole(state) } : {}),
    };
  }

  /** The entity is in the project, deleted or not: its versions outlive its deletion. */
  async function needEntity(c, project, entityId) {
    if (!UUID.test(entityId ?? '')) throw new HttpError(404, 'entity_not_found');
    const { rows } = await c.query('select 1 from app.entities where project_id = $1 and id = $2', [project.uuid, entityId]);
    if (!rows.length) throw new HttpError(404, 'entity_not_found');
  }

  /**
   * Makes the entity as a version had it (`target`, not a deleted one): its name, kind, line and
   * text, its fields under the ids they had, and its links to the entities still in the project.
   */
  async function applyState(c, project, entityId, target) {
    // A version an import brought may hold what the rules no longer take.
    let next;
    try {
      next = {
        name: entityName(target.name),
        kind: entityKind(target.kind ?? ''),
        line: entityLine(target.line ?? ''),
        body: entityBody(target.body ?? ''),
        fields: entityFieldsInput(target.fields ?? []),
        links: (target.links ?? []).map((l) => ({ id: UUID.test(l?.id ?? '') ? l.id : randomUUID(), ...entityLinksInput([l])[0] })),
      };
    } catch {
      throw new HttpError(409, 'version_unreadable');
    }
    if (await nameTaken(c, project, next.name, entityId)) throw new HttpError(409, 'entity_exists');
    await c.query('update app.entities set name = $3, kind = $4, line = $5, body = $6, deleted_at = null, updated = $7 where project_id = $1 and id = $2', [
      project.uuid,
      entityId,
      next.name,
      next.kind,
      next.line,
      next.body,
      now(),
    ]);
    await setFields(c, project, entityId, next.fields, { exact: true });
    await c.query('delete from app.entity_links where project_id = $1 and from_entity = $2', [project.uuid, entityId]);
    const { rows: there } = await c.query('select id from app.entities where project_id = $1 and id = any ($2::uuid[])', [project.uuid, next.links.map((l) => l.to)]);
    const known = new Set(there.map((e) => e.id));
    const links = next.links.filter((l) => known.has(l.to) && l.to !== entityId);
    for (const [i, link] of links.entries()) {
      await c.query(
        'insert into app.entity_links (tenant_id, project_id, id, from_entity, to_entity, label, note, position) values (app.tid(), $1, $2, $3, $4, $5, $6, $7)',
        [project.uuid, link.id, entityId, link.to, link.label, link.note, i + 1],
      );
    }
  }

  /**
   * What changed in the entities of the projects `ids` since the user last looked (in the last two
   * weeks, if they never did), a line a project, for the Dashboard: how many changes, the latest
   * entity's name, when, and whether an agent made any. Their own changes on the page are not news.
   */
  async function entityNews(c, ids) {
    const { rows } = await c.query(
      `select v.project_id, count(*)::int as changes, max(v.at) as at, bool_or(v.via = 'mcp') as agents,
         (array_agg(v.state ->> 'name' order by v.at desc))[1] as name
       from app.entity_revisions v left join app.entity_seen s on s.project_id = v.project_id and s.user_id = app.uid()
       -- To the millisecond, as the page reads a change's time and says what it has seen.
       where v.project_id = any($1) and (date_trunc('milliseconds', v.at) > s.at or (s.at is null and v.at > now() - interval '14 days'))
         and not (v.actor is not distinct from app.uid() and v.via = 'page')
       group by v.project_id order by max(v.at) desc`,
      [ids],
    );
    return rows.map((r) => ({ project: r.project_id, changes: r.changes, latest: r.name, ...(r.agents ? { agents: true } : {}), at: r.at.toISOString() }));
  }

  /** The deleted entities of a project, the latest first, for the page to bring one back. */
  async function deletedEntities(c, project) {
    const { rows } = await c.query('select id, name, kind, deleted_at from app.entities where project_id = $1 and deleted_at is not null order by deleted_at desc', [
      project.uuid,
    ]);
    return rows.map((r) => ({ id: r.id, name: r.name, kind: r.kind, deleted: r.deleted_at.toISOString() }));
  }

  const methods = {
    /** The project's entities, without their text: each with how many fields and links it has. */
    async listEntities(as, id) {
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        const { rows } = await c.query(
          `select e.id, e.name, e.kind, e.line, e.created, e.updated, e.signature, octet_length(e.body) as size,
             (select count(*)::int from app.entity_fields f where f.project_id = e.project_id and f.entity = e.id) as field_count,
             (select count(*)::int from app.entity_fields f where f.project_id = e.project_id and f.entity = e.id
                and not exists (select 1 from app.card_fields x join app.cards k on k.project_id = x.project_id and k.number = x.card and k.deleted_at is null
                                where x.project_id = f.project_id and x.field = f.id)) as no_card,
             ${ADVICE},
             (select count(*)::int from app.entity_links l
                join app.entities o on o.project_id = l.project_id and o.id = case when l.from_entity = e.id then l.to_entity else l.from_entity end
              where l.project_id = e.project_id and (l.from_entity = e.id or l.to_entity = e.id) and o.deleted_at is null) as link_count
           from app.entities e where e.project_id = $1 and e.deleted_at is null order by lower(e.name)`,
          [project.uuid],
        );
        // `noCard`: its fields that no live card carries out yet (MI-89).
        // `advice`: what the memory's assistant says of it, open (MI-90), when it says anything.
        return rows.map(({ field_count: fieldCount, link_count: linkCount, no_card: noCard, advice, ...r }) => ({
          ...entityOut(r),
          fieldCount,
          linkCount,
          noCard,
          ...(advice ? { advice: adviceOf(advice) } : {}),
        }));
      });
    },

    /** The links between the project's live entities, each by the ids of its ends, for the page's graph (MI-142). */
    async listEntityLinks(as, id) {
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        const { rows } = await c.query(
          `select l.id, l.from_entity, l.to_entity, l.label, l.note
           from app.entity_links l
           join app.entities a on a.project_id = l.project_id and a.id = l.from_entity and a.deleted_at is null
           join app.entities b on b.project_id = l.project_id and b.id = l.to_entity and b.deleted_at is null
           where l.project_id = $1 order by l.from_entity, l.position, l.id`,
          [project.uuid],
        );
        return rows.map((l) => ({ id: l.id, from: l.from_entity, to: l.to_entity, label: l.label, note: l.note }));
      });
    },

    async getEntity(as, id, entityId) {
      return run(as, async (c) => entityFull(c, await projectBySlug(c, id), entityId));
    },

    /** A new entity: its name, and its kind, line, text, fields and links to other entities, if given. */
    async createEntity(as, id, input) {
      if (!isObject(input)) throw new HttpError(400, 'invalid_body');
      const name = entityName(input.name);
      const kind = entityKind(input.kind ?? '');
      const line = entityLine(input.line ?? '');
      const body = entityBody(input.body ?? '');
      // A new entity's fields are new: an id they bring is not kept.
      const fields = entityFieldsInput(input.fields ?? []).map(({ name: fname, text }) => ({ name: fname, text }));
      const links = entityLinksInput(input.links ?? []);
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        if (await nameTaken(c, project, name)) throw new HttpError(409, 'entity_exists');
        const entity = { id: randomUUID(), at: now() };
        await c.query(
          `insert into app.entities (tenant_id, project_id, id, name, kind, line, body, created, updated)
           values (app.tid(), $1, $2, $3, $4, $5, $6, $7, $7)`,
          [project.uuid, entity.id, name, kind, line, body, entity.at],
        );
        await setFields(c, project, entity.id, fields);
        for (const link of links) await addLink(c, project, entity.id, link);
        return entityFull(c, project, entity.id);
      });
    },

    /**
     * Changes an entity's name, kind, line or text, and with `fields` its fields: the whole list in
     * its order, a field that stays under its id. With `base` (the `updated` the page read), an
     * entity changed meanwhile, in another window or by an agent, is not overwritten.
     */
    async updateEntity(as, id, entityId, input) {
      if (!isObject(input)) throw new HttpError(400, 'invalid_body');
      const name = 'name' in input ? entityName(input.name) : null;
      const kind = 'kind' in input ? entityKind(input.kind) : null;
      const line = 'line' in input ? entityLine(input.line) : null;
      const body = 'body' in input ? entityBody(input.body) : null;
      const fields = 'fields' in input ? entityFieldsInput(input.fields) : null;
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        const entity = await entityRow(c, project, entityId, true);
        if (typeof input.base === 'string' && input.base !== entity.updated) throw new HttpError(409, 'entity_changed');
        if (name !== null && name !== entity.name && (await nameTaken(c, project, name, entity.id))) throw new HttpError(409, 'entity_exists');
        if (fields) await setFields(c, project, entity.id, fields);
        await c.query('update app.entities set name = $3, kind = $4, line = $5, body = $6, updated = $7 where project_id = $1 and id = $2', [
          project.uuid,
          entity.id,
          name ?? entity.name,
          kind ?? entity.kind,
          line ?? entity.line,
          body ?? entity.body,
          now(),
        ]);
        return entityFull(c, project, entity.id);
      });
    },

    /** Keeps the entity, marked deleted, as a document is kept: its fields, links and versions with it. */
    async deleteEntity(as, id, entityId) {
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        const entity = await entityRow(c, project, entityId, true);
        await c.query('update app.entities set deleted_at = now() where project_id = $1 and id = $2', [project.uuid, entity.id]);
      });
    },

    /** A deleted entity back among the others; under "(restored)" when its name was taken since. */
    async restoreEntity(as, id, entityId) {
      if (!UUID.test(entityId ?? '')) throw new HttpError(404, 'entity_not_found');
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        const { rows } = await c.query('select id, name from app.entities where project_id = $1 and id = $2 and deleted_at is not null for update', [
          project.uuid,
          entityId,
        ]);
        if (!rows.length) throw new HttpError(404, 'entity_not_found');
        let name = rows[0].name;
        for (let n = 1; await nameTaken(c, project, name, entityId); n += 1) name = `${rows[0].name.slice(0, 100)} (restored${n > 1 ? ` ${n}` : ''})`;
        await c.query('update app.entities set deleted_at = null, name = $3, updated = $4 where project_id = $1 and id = $2', [project.uuid, entityId, name, now()]);
        return entityFull(c, project, entityId);
      });
    },

    // Fields, one at a time: a change stays small, and its version says what changed.

    /** A new field at the end of the entity's: { name, text }. */
    async addEntityField(as, id, entityId, input) {
      if (!isObject(input)) throw new HttpError(400, 'invalid_body');
      const name = fieldName(input.name);
      const text = fieldText(input.text ?? '');
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        const entity = await entityRow(c, project, entityId, true);
        const { rows } = await c.query(
          `select count(*)::int as n, coalesce(max(position), 0) as last, bool_or(lower(name) = lower($3)) as taken
           from app.entity_fields where project_id = $1 and entity = $2`,
          [project.uuid, entity.id, name],
        );
        if (rows[0].taken) throw new HttpError(409, 'field_exists', { name });
        if (rows[0].n >= ENTITY_FIELDS_MAX) throw new HttpError(409, 'too_many_fields', { most: ENTITY_FIELDS_MAX });
        await c.query('insert into app.entity_fields (tenant_id, project_id, id, entity, name, body, position) values (app.tid(), $1, $2, $3, $4, $5, $6)', [
          project.uuid,
          randomUUID(),
          entity.id,
          name,
          text,
          rows[0].last + 1,
        ]);
        await touch(c, project, entity.id);
        return entityFull(c, project, entity.id);
      });
    },

    /** Changes a field's name or text; it keeps its place and its id. */
    async updateEntityField(as, id, entityId, fieldId, input) {
      if (!isObject(input)) throw new HttpError(400, 'invalid_body');
      if (!UUID.test(fieldId ?? '')) throw new HttpError(404, 'field_not_found');
      const name = 'name' in input ? fieldName(input.name) : null;
      const text = 'text' in input ? fieldText(input.text) : null;
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        const entity = await entityRow(c, project, entityId, true);
        const { rows: fields } = await c.query('select id, name, body from app.entity_fields where project_id = $1 and entity = $2', [project.uuid, entity.id]);
        const field = fields.find((f) => f.id === fieldId.toLowerCase());
        if (!field) throw new HttpError(404, 'field_not_found');
        if (name !== null && fields.some((f) => f.id !== field.id && f.name.toLowerCase() === name.toLowerCase())) throw new HttpError(409, 'field_exists', { name });
        await c.query('update app.entity_fields set name = $3, body = $4 where project_id = $1 and id = $2', [project.uuid, field.id, name ?? field.name, text ?? field.body]);
        await touch(c, project, entity.id);
        return entityFull(c, project, entity.id);
      });
    },

    async deleteEntityField(as, id, entityId, fieldId) {
      if (!UUID.test(fieldId ?? '')) throw new HttpError(404, 'field_not_found');
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        const entity = await entityRow(c, project, entityId, true);
        const { rowCount } = await c.query('delete from app.entity_fields where project_id = $1 and entity = $2 and id = $3', [project.uuid, entity.id, fieldId]);
        if (!rowCount) throw new HttpError(404, 'field_not_found');
        await touch(c, project, entity.id);
        return entityFull(c, project, entity.id);
      });
    },

    // Links: each goes from this entity to another of the project, and shows from both sides.

    /** A new link from the entity: { to, label, note }, `to` another entity's id. */
    async addEntityLink(as, id, entityId, input) {
      if (!isObject(input)) throw new HttpError(400, 'invalid_body');
      const [link] = entityLinksInput([input]);
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        const entity = await entityRow(c, project, entityId, true);
        const { rows } = await c.query('select count(*)::int as n from app.entity_links where project_id = $1 and from_entity = $2', [project.uuid, entity.id]);
        if (rows[0].n >= ENTITY_LINKS_MAX) throw new HttpError(409, 'too_many_links', { most: ENTITY_LINKS_MAX });
        await addLink(c, project, entity.id, link);
        await touch(c, project, entity.id);
        return entityFull(c, project, entity.id);
      });
    },

    /** Changes the label or the line of a link that goes from the entity. */
    async updateEntityLink(as, id, entityId, linkId, input) {
      if (!isObject(input)) throw new HttpError(400, 'invalid_body');
      if (!UUID.test(linkId ?? '')) throw new HttpError(404, 'link_not_found');
      const label = 'label' in input ? linkLabel(input.label) : null;
      const note = 'note' in input ? linkNote(input.note) : null;
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        const entity = await entityRow(c, project, entityId, true);
        const { rows } = await c.query('select id, to_entity, label, note from app.entity_links where project_id = $1 and from_entity = $2 and id = $3', [
          project.uuid,
          entity.id,
          linkId,
        ]);
        if (!rows.length) throw new HttpError(404, 'link_not_found');
        const link = rows[0];
        if (label !== null && label.toLowerCase() !== link.label.toLowerCase()) {
          const { rows: there } = await c.query(
            'select 1 from app.entity_links where project_id = $1 and from_entity = $2 and to_entity = $3 and lower(label) = lower($4) and id <> $5',
            [project.uuid, entity.id, link.to_entity, label, link.id],
          );
          if (there.length) throw new HttpError(409, 'link_exists');
        }
        await c.query('update app.entity_links set label = $3, note = $4 where project_id = $1 and id = $2', [project.uuid, link.id, label ?? link.label, note ?? link.note]);
        await touch(c, project, entity.id);
        return entityFull(c, project, entity.id);
      });
    },

    async deleteEntityLink(as, id, entityId, linkId) {
      if (!UUID.test(linkId ?? '')) throw new HttpError(404, 'link_not_found');
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        const entity = await entityRow(c, project, entityId, true);
        const { rowCount } = await c.query('delete from app.entity_links where project_id = $1 and from_entity = $2 and id = $3', [project.uuid, entity.id, linkId]);
        if (!rowCount) throw new HttpError(404, 'link_not_found');
        await touch(c, project, entity.id);
        return entityFull(c, project, entity.id);
      });
    },

    // Versions, kept by Postgres (053_entities.sql): read here, and one brought back.

    /**
     * An entity's versions, the latest first, without its text: a page of them (after the version
     * `before`, when given) and whether there are more. A deleted entity keeps them.
     */
    async entityVersions(as, id, entityId, { before = null } = {}) {
      const after = before === null || before === '' ? null : versionNumber(before);
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        await needEntity(c, project, entityId);
        const rows = await versionRows(c, project, entityId, { before: after });
        return { versions: rows.slice(0, VERSIONS_PAGE).map((r) => versionOut(r)), more: rows.length > VERSIONS_PAGE };
      });
    },

    /** One version of an entity, with the entity as it was and became, whole. */
    async entityVersion(as, id, entityId, n) {
      const number = versionNumber(n);
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        await needEntity(c, project, entityId);
        const [row] = await versionRows(c, project, entityId, { id: number, limit: 1 });
        if (!row) throw new HttpError(404, 'version_not_found');
        const { rows: all } = await c.query('select id, name from app.entities where project_id = $1', [project.uuid]);
        return versionOut(row, new Map(all.map((e) => [e.id, e.name])));
      });
    },

    /**
     * Brings an entity back as a version left it (`side` "became", the default), or as it was before
     * that version ("was"): its name, kind, line and text, its fields under the ids they had, and
     * its links to the entities that are still there. A version that deleted it, or one the entity
     * is as already, is not brought back. The restore is a version of its own.
     */
    async restoreEntityVersion(as, id, entityId, n, input) {
      const number = versionNumber(n);
      const side = input?.side ?? 'became';
      if (side !== 'became' && side !== 'was') throw new HttpError(400, 'invalid_side');
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        await needEntity(c, project, entityId);
        await c.query('select 1 from app.entities where project_id = $1 and id = $2 for update', [project.uuid, entityId]);
        const [row] = await versionRows(c, project, entityId, { id: number, limit: 1 });
        if (!row) throw new HttpError(404, 'version_not_found');
        const target = side === 'was' ? row.was : row.state;
        if (!target || target.deleted) throw new HttpError(409, 'version_deleted');
        const { rows: current } = await c.query('select app.entity_state($1, $2) = $3::jsonb as same', [project.uuid, entityId, JSON.stringify(target)]);
        if (current[0].same) throw new HttpError(409, 'version_current');
        await applyState(c, project, entityId, target);
        return entityFull(c, project, entityId);
      });
    },

    // The changes of a project's entities (054_entity_changes.sql): every version of every one, for
    // the page's Changes, up to when the user saw them, and an undo.

    /**
     * The project's changes of its entities, the latest first, without their text: a page of them
     * (after the change `before`, when given), whether there are more, and up to when the user saw
     * them.
     */
    async entityChanges(as, id, { before = null } = {}) {
      const after = before === null || before === '' ? null : versionNumber(before, 'entity_change_not_found');
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        const { rows } = await c.query(
          `select * from (
             select ${VERSION_COLUMNS}, lag(v.state) over (partition by v.entity order by v.id) as was
             from app.entity_revisions v left join app.users u on u.id = v.actor
             where v.project_id = $1) r
           where $2::bigint is null or (r.at, r.id) < (select b.at, b.id from app.entity_revisions b where b.project_id = $1 and b.id = $2)
           order by r.at desc, r.id desc limit $3`,
          [project.uuid, after, VERSIONS_PAGE + 1],
        );
        const { rows: seen } = await c.query('select at from app.entity_seen where project_id = $1 and user_id = app.uid()', [project.uuid]);
        return { changes: rows.slice(0, VERSIONS_PAGE).map((r) => versionOut(r)), seen: seen[0]?.at.toISOString() ?? null, more: rows.length > VERSIONS_PAGE };
      });
    },

    /** The user has seen the project's changes of its entities up to `at` (never past now). */
    async markEntitiesSeen(as, id, input) {
      const at = new Date(input?.at ?? '');
      if (typeof input?.at !== 'string' || Number.isNaN(at.getTime())) throw new HttpError(400, 'invalid_seen');
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        const { rows } = await c.query(
          `insert into app.entity_seen (tenant_id, project_id, user_id, at) values (app.tid(), $1, app.uid(), least($2::timestamptz, now()))
           on conflict (project_id, user_id) do update set at = greatest(app.entity_seen.at, excluded.at) returning at`,
          [project.uuid, at.toISOString()],
        );
        return { seen: rows[0].at.toISOString() };
      });
    },

    /**
     * Undoes a change of an entity: it goes back as it was before it (a new one goes, kept as a
     * deleted entity is), while it is still as the change left it. The undo is a change of its own,
     * which names the one it undid.
     */
    async undoEntityChange(as, id, n) {
      const number = versionNumber(n, 'entity_change_not_found');
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        const { rows } = await c.query(
          `select * from (
             select v.id, v.entity, v.state, lag(v.state) over (partition by v.entity order by v.id) as was,
               exists (select 1 from app.entity_revisions z where z.undoes = v.id) as undone
             from app.entity_revisions v where v.project_id = $1) r
           where r.id = $2`,
          [project.uuid, number],
        );
        if (!rows.length) throw new HttpError(404, 'entity_change_not_found');
        const { entity, state, was, undone } = rows[0];
        if (undone) throw new HttpError(409, 'entity_undone_already');
        await c.query('select 1 from app.entities where project_id = $1 and id = $2 for update', [project.uuid, entity]);
        const { rows: current } = await c.query('select app.entity_state($1, $2) = $3::jsonb as same', [project.uuid, entity, JSON.stringify(state)]);
        if (!current[0].same) throw new HttpError(409, 'entity_changed_since');
        // Until the transaction ends: its version is written then, and says what it undid.
        await c.query("select set_config('app.undoing', $1, true)", [String(number)]);
        if (!was || was.deleted) {
          await c.query('update app.entities set deleted_at = now() where project_id = $1 and id = $2', [project.uuid, entity]);
        } else {
          await applyState(c, project, entity, was);
        }
        return { undone: number, entity };
      });
    },
  };

  /** The names of the project's entities of those ids, deleted or not: what a card's version names (its state keeps their ids). */
  async function entityNames(c, project, ids) {
    const wanted = [...new Set(ids)].filter((id) => UUID.test(id ?? ''));
    if (!wanted.length) return new Map();
    const { rows } = await c.query('select id, name from app.entities where project_id = $1 and id = any ($2::uuid[])', [project.uuid, wanted]);
    return new Map(rows.map((r) => [r.id, r.name]));
  }

  return { methods, deletedEntities, entityNews, setCardEntities, setAdrEntities, entityNames, setCardFields, carriedOut, cardEntities };
}

/** Rows of (entity, name, field, field_name), in order, as what a card carries out: [{ entity, name, fields: [{ id, name }] }]. */
export function groupCarried(rows) {
  const out = [];
  for (const r of rows ?? []) {
    let last = out.at(-1);
    if (last?.entity !== r.entity) out.push((last = { entity: r.entity, name: r.name, fields: [] }));
    last.fields.push({ id: r.field, name: r.field_name });
  }
  return out;
}
