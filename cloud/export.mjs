// The cloud's boards as the local data/ folder holds them: project.json, cards/<KEY>.md,
// deleted/<KEY>.md, docs/<name>.md (docs/<folder>/<name>.md in a folder), adrs/ADR-<n>.md, reviews/CR-<n>.json,
// skills/<name>.md and history/skill-proposals.json, entities/<name>.md, env.json and
// vault/<id>, one folder per project under one per tenant, plus members.json with who may see
// each project, workers.json with who worked on its cards, adr-categories.json with the tree of categories its
// decisions are in and blockers.json with what each card
// waits on; and _templates/<email>/<name>.md, the accounts' skill templates. It is what a project
// takes when it leaves, and bin/import.mjs reads it back.
import { LANGUAGE, agentAccessForFile, entityFileName, memoryForFile, normalizeProject, memoryAssistForFile, relatedForFile, releaseNotesForFile, reviewLinksForFile, serializeAdr, serializeCard, serializeEntity, statusesOf, STATUSES } from '../core/board.mjs';

/** project.json of a project's row; `names` are its live documents' names by id. */
function projectFile(row, names = new Map()) {
  const raw = {
    name: row.name,
    prefix: row.prefix,
    description: row.description,
    tags: row.tags,
    agentAccess: row.agent_access,
    releaseNotes: row.release_notes,
    related: row.related,
    reviewLinks: row.review_links,
    memoryAssist: row.memory_assist,
    language: row.language,
    memory: row.memory,
  };
  if (row.columns) raw.columns = row.columns;
  const project = normalizeProject(row.slug, raw);
  const file = { name: project.name, prefix: project.prefix, description: project.description, tags: project.tags };
  if (statusesOf(project).join() !== STATUSES.join()) {
    file.columns = project.columns.map((c) => (c.standard ? { id: c.id } : { id: c.id, label: c.label, ...(c.note ? { note: c.note } : {}) }));
  }
  // Only the parts kept from agents: {"reviews": false}.
  const kept = agentAccessForFile(project.agentAccess);
  if (Object.keys(kept).length) file.agentAccess = kept;
  // How its release notes go, but the defaults.
  const notes = releaseNotesForFile(project.releaseNotes);
  if (Object.keys(notes).length) file.releaseNotes = notes;
  // Related, when its owners turned it on or changed its threshold.
  const related = relatedForFile(project.related);
  if (Object.keys(related).length) file.related = related;
  // Links of the same findings, likewise.
  const reviewLinks = reviewLinksForFile(project.reviewLinks);
  if (Object.keys(reviewLinks).length) file.reviewLinks = reviewLinks;
  // The memory's assistant, the pieces its owners turned on or tuned.
  const memoryAssist = memoryAssistForFile(project.memoryAssist);
  if (Object.keys(memoryAssist).length) file.memoryAssist = memoryAssist;
  // The language agents write its board in, but the default.
  if (project.language !== LANGUAGE) file.language = project.language;
  // The memory's order and budget, but the defaults: a document by its name, as the backup keeps it.
  const order = project.memory.order.map((ref) => (names.has(ref) ? names.get(ref) : /^ADR-\d+$/.test(ref) ? ref : null)).filter(Boolean);
  const memory = memoryForFile({ ...project.memory, order });
  if (Object.keys(memory).length) file.memory = memory;
  return `${JSON.stringify(file, null, 2)}\n`;
}

function cardFile(row, prefix) {
  return serializeCard({
    title: row.title,
    status: row.status,
    tag: row.tag,
    group: row.card_group,
    order: row.ord,
    created: row.created,
    started: row.started ?? '',
    updated: row.updated,
    done: row.done,
    due: row.due ?? '',
    repeat: row.repeat ?? null,
    follows: row.follows ? `${prefix}-${row.follows}` : '',
    criteria: row.criteria ?? [],
    scope: row.scope ?? [],
    // Whom it waits on (MI-72), by email.
    ...(row.waiting_email ? { waitingOn: { email: row.waiting_email } } : {}),
    body: row.body,
    extra: row.extra ?? {},
  });
}

function adrFile(row, prefix) {
  return serializeAdr({
    title: row.title,
    status: row.status,
    gist: row.gist,
    supersedes: row.supersedes,
    cards: row.card_numbers.map((n) => `${prefix}-${n}`),
    noCards: row.no_cards,
    inMemory: row.in_memory,
    reason: row.reason,
    decided: row.decided_at ? row.decided_at.toISOString() : '',
    decidedBy: row.decided_by_email ?? '',
    created: row.created,
    updated: row.updated,
    deleted: row.deleted_at ? row.deleted_at.toISOString() : '',
    body: row.body,
  });
}

/** A review as reviews/CR-<n>.json keeps it: structured, so that it reads back as it was. */
function reviewFile(row, findings, prefix) {
  const key = (n) => (n ? `${prefix}-${n}` : null);
  const review = {
    title: row.title,
    summary: row.summary,
    repo: row.repo,
    pr: row.pr,
    branch: row.branch,
    commit: row.commit_sha,
    harness: row.harness,
    model: row.model,
    createdBy: row.created_by_email ?? '',
    via: row.via,
    created: row.created.toISOString(),
    ...(row.deleted_at ? { deleted: row.deleted_at.toISOString() } : {}),
    // Who recorded it, as the board signed it (migration 011).
    ...(row.signature ? { signature: row.signature } : {}),
    cards: row.card_numbers.map(key),
    findings: findings.map((f) => ({
      number: f.number,
      severity: f.severity,
      category: f.category,
      file: f.file,
      line: f.line,
      endLine: f.end_line,
      title: f.title,
      body: f.body,
      scenario: f.scenario,
      state: f.state,
      reason: f.reason,
      card: key(f.card),
      triagedBy: f.triaged_by_email ?? '',
      triaged: f.triaged_at ? f.triaged_at.toISOString() : '',
      ...(f.advice ? { advice: f.advice } : {}),
    })),
  };
  return `${JSON.stringify(review, null, 2)}\n`;
}

/**
 * A skill, or a template, as Markdown with its name, when to take it, job and whether it is off on
 * top, and a line `file:` for each document it carries, by its path under docs/ (`paths`: by id).
 */
function skillFile(b, paths = new Map()) {
  const head = [
    `name: ${b.name}`,
    ...(b.description ? [`description: ${b.description}`] : []),
    ...(b.extends ? [`extends: ${b.extends}`] : []),
    ...(b.enabled === false ? ['enabled: false'] : []),
    ...(b.files ?? []).filter((id) => paths.has(id)).map((id) => `file: ${paths.get(id)}`),
  ];
  return `---\n${head.join('\n')}\n---\n\n${b.body}`;
}

/**
 * A project's files, under `dir`: what the page shows of it, its vault as ciphertext, and since
 * MI-9 the cards' threads, the versions of its cards and documents, and where each summary in
 * its memory came from.
 */
async function projectFiles(c, project, dir, files) {
  const { rows: docs } = await c.query(
    `select d.id, d.name, d.description, d.body, d.updated, d.summary_of, f.name as folder from app.documents d left join app.document_folders f on f.project_id = d.project_id and f.id = d.folder
     where d.project_id = $1 and d.deleted_at is null order by lower(d.name)`,
    [project.id],
  );
  files.set(`${dir}/project.json`, projectFile(project, new Map(docs.map((d) => [d.id, d.name]))));
  const { rows: members } = await c.query(
    `select u.email, m.role from app.project_members m join app.users u on u.id = m.user_id
     where m.project_id = $1 order by (m.role = 'owner') desc, lower(u.email)`,
    [project.id],
  );
  files.set(`${dir}/members.json`, `${JSON.stringify(members, null, 2)}\n`);
  const { rows: cards } = await c.query(
    'select c.*, u.email as waiting_email from app.cards c left join app.users u on u.id = c.waiting_on where c.project_id = $1 order by c.number',
    [project.id],
  );
  for (const card of cards) {
    files.set(`${dir}/${card.deleted_at ? 'deleted' : 'cards'}/${project.prefix}-${card.number}.md`, cardFile(card, project.prefix));
  }
  for (const doc of docs) files.set(`${dir}/docs/${doc.folder ? `${doc.folder}/` : ''}${doc.name}.md`, doc.body);
  // A folder with no document still comes back.
  const { rows: folders } = await c.query('select name from app.document_folders where project_id = $1 order by lower(name)', [project.id]);
  for (const folder of folders) if (!docs.some((d) => d.folder === folder.name)) files.set(`${dir}/docs/${folder.name}/.keep`, '');
  const { rows: adrs } = await c.query(
    `select a.*, u.email as decided_by_email,
       array(select x.card from app.adr_cards x where x.project_id = a.project_id and x.adr = a.number order by x.card) as card_numbers
     from app.adrs a left join app.users u on u.id = a.decided_by where a.project_id = $1 order by a.number`,
    [project.id],
  );
  for (const adr of adrs) files.set(`${dir}/adrs/ADR-${adr.number}.md`, adrFile(adr, project.prefix));
  const { rows: reviews } = await c.query(
    `select r.*, u.email as created_by_email,
       array(select x.card from app.review_cards x where x.project_id = r.project_id and x.review = r.number order by x.card) as card_numbers
     from app.reviews r left join app.users u on u.id = r.created_by where r.project_id = $1 order by r.number`,
    [project.id],
  );
  const { rows: findings } = await c.query(
    `select f.*, u.email as triaged_by_email from app.review_findings f left join app.users u on u.id = f.triaged_by
     where f.project_id = $1 order by f.review, f.number`,
    [project.id],
  );
  for (const review of reviews) {
    files.set(`${dir}/reviews/CR-${review.number}.json`, reviewFile(review, findings.filter((f) => f.review === review.number), project.prefix));
  }
  const { rows: workers } = await c.query(
    `select w.*, u.email from app.card_workers w left join app.users u on u.id = w.worked_by
     where w.project_id = $1 order by w.card, w.first_at, w.harness, w.model`,
    [project.id],
  );
  if (workers.length) {
    const list = workers.map((w) => ({
      card: `${project.prefix}-${w.card}`,
      harness: w.harness,
      model: w.model,
      holder: w.holder,
      workedBy: w.email ?? '',
      first: w.first_at.toISOString(),
      last: w.last_at.toISOString(),
    }));
    files.set(`${dir}/workers.json`, `${JSON.stringify(list, null, 2)}\n`);
  }
  const { rows: blockers } = await c.query('select card, blocker from app.card_blockers where project_id = $1 order by card, blocker', [project.id]);
  if (blockers.length) {
    const waits = new Map();
    for (const b of blockers) waits.set(b.card, [...(waits.get(b.card) ?? []), `${project.prefix}-${b.blocker}`]);
    const list = [...waits].map(([card, blockedBy]) => ({ card: `${project.prefix}-${card}`, blockedBy }));
    files.set(`${dir}/blockers.json`, `${JSON.stringify(list, null, 2)}\n`);
  }
  const { rows: vault } = await c.query('select env, updated from app.vaults where project_id = $1', [project.id]);
  // The skills the owner keeps, as Markdown with their name, when, job and documents on top (ADR-9).
  const { rows: skills } = await c.query(
    'select id, name, description, extends, body, enabled, files from app.skills where project_id = $1 and deleted_at is null order by name',
    [project.id],
  );
  const paths = new Map(docs.map((d) => [d.id, docPath(d.name, d.folder)]));
  for (const b of skills) files.set(`${dir}/skills/${b.name}.md`, skillFile(b, paths));
  // What was proposed of them, waiting or decided, whole: the skill by its name, the documents by their paths.
  const { rows: proposals } = await c.query(
    `select x.*, s.name as skill_name, pu.email as proposed_by_email, du.email as decided_by_email
       from app.skill_proposals x left join app.skills s on s.project_id = x.project_id and s.id = x.skill
       left join app.users pu on pu.id = x.proposed_by left join app.users du on du.id = x.decided_by
      where x.project_id = $1 order by x.created`,
    [project.id],
  );
  if (proposals.length) {
    const list = proposals.map((x) => ({
      skill: x.skill_name ?? null,
      name: x.name,
      description: x.description,
      extends: x.extends,
      body: x.body,
      files: (x.files ?? []).filter((id) => paths.has(id)).map((id) => paths.get(id)),
      note: x.note,
      base: x.base,
      status: x.status,
      reason: x.reason,
      proposedBy: x.proposed_by_email ?? '',
      via: x.via,
      created: x.created,
      decidedBy: x.decided_by_email ?? '',
      decided: x.decided,
      signature: x.signature,
      decidedSignature: x.decided_signature,
    }));
    files.set(`${dir}/history/skill-proposals.json`, `${JSON.stringify(list, null, 2)}\n`);
  }
  // Its entities (ADR-7, MI-84), each with its fields in their order and the links that go from it
  // to the others that are there: a link names its entity by id, and by name for whoever reads it.
  const { rows: entities } = await c.query(
    `select e.id, e.name, e.kind, e.line, e.body, e.created, e.updated,
       coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name, 'text', f.body) order by f.position, f.created_at, f.id)
                 from app.entity_fields f where f.project_id = e.project_id and f.entity = e.id), '[]'::jsonb) as fields,
       coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'to', l.to_entity, 'toName', o.name, 'label', l.label, 'note', l.note) order by l.position, l.created_at, l.id)
                 from app.entity_links l join app.entities o on o.project_id = l.project_id and o.id = l.to_entity and o.deleted_at is null
                 where l.project_id = e.project_id and l.from_entity = e.id), '[]'::jsonb) as links
     from app.entities e where e.project_id = $1 and e.deleted_at is null order by lower(e.name), e.id`,
    [project.id],
  );
  const entityFiles = new Set();
  for (const e of entities) files.set(`${dir}/entities/${entityFileName(e.name, entityFiles)}.md`, serializeEntity(e));
  // Which of them each card and each ADR names (MI-87): an entity by its id, and by its name for whoever reads it.
  const { rows: cardRefs } = await c.query(
    `select x.card as number, e.id, e.name from app.card_entities x
     join app.entities e on e.project_id = x.project_id and e.id = x.entity and e.deleted_at is null
     where x.project_id = $1 order by x.card, lower(e.name), e.id`,
    [project.id],
  );
  const { rows: adrRefs } = await c.query(
    `select x.adr as number, e.id, e.name from app.adr_entities x
     join app.entities e on e.project_id = x.project_id and e.id = x.entity and e.deleted_at is null
     where x.project_id = $1 order by x.adr, lower(e.name), e.id`,
    [project.id],
  );
  // And which of their fields each card carries out (MI-89): a field by its id, with its name and its entity's id.
  const { rows: cardFields } = await c.query(
    `select x.card as number, f.id, f.name, x.entity from app.card_fields x
     join app.entities e on e.project_id = x.project_id and e.id = x.entity and e.deleted_at is null
     join app.entity_fields f on f.project_id = x.project_id and f.id = x.field
     where x.project_id = $1 order by x.card, lower(e.name), e.id, f.position, f.created_at, f.id`,
    [project.id],
  );
  if (cardRefs.length || adrRefs.length) {
    const named = (rows, as) => {
      const by = new Map();
      for (const r of rows) by.set(r.number, [...(by.get(r.number) ?? []), { id: r.id, name: r.name }]);
      return [...by].map(([number, about]) => as(number, about));
    };
    const carried = (number) => cardFields.filter((f) => f.number === number).map((f) => ({ id: f.id, name: f.name, entity: f.entity }));
    const refs = {
      cards: named(cardRefs, (number, about) => ({ card: `${project.prefix}-${number}`, entities: about, ...(carried(number).length ? { fields: carried(number) } : {}) })),
      adrs: named(adrRefs, (number, about) => ({ adr: `ADR-${number}`, entities: about })),
    };
    files.set(`${dir}/entity-refs.json`, `${JSON.stringify(refs, null, 2)}\n`);
  }
  // The tree of categories its decisions are in (MI-93), by name, each with its ADRs and what is under it.
  const { rows: categories } = await c.query('select id, name, parent from app.adr_categories where project_id = $1 order by lower(name), id', [project.id]);
  if (categories.length) {
    const { rows: placed } = await c.query('select adr, category from app.adr_category where project_id = $1 order by adr', [project.id]);
    const under = (parent) =>
      categories
        .filter((k) => k.parent === parent)
        .map((k) => ({ name: k.name, adrs: placed.filter((x) => x.category === k.id).map((x) => `ADR-${x.adr}`), categories: under(k.id) }));
    files.set(`${dir}/adr-categories.json`, `${JSON.stringify(under(null), null, 2)}\n`);
  }
  if (vault.length) files.set(`${dir}/env.json`, `${JSON.stringify({ ...vault[0].env, updated: vault[0].updated }, null, 2)}\n`);
  const { rows: blobs } = await c.query('select id, data from app.vault_blobs where project_id = $1 order by id', [project.id]);
  for (const blob of blobs) files.set(`${dir}/vault/${blob.id}`, blob.data);
  await historyFiles(c, project, dir, docs, files);
}

/** A document's path in the export, under docs/: its folder's, then its name. */
const docPath = (name, folder) => `${folder ? `${folder}/` : ''}${name}.md`;

/**
 * What MI-9 adds to a project's files: each card's thread (comments/<KEY>.json), each card's,
 * document's and entity's versions (history/), and where each summary in its memory came from
 * (summaries.json), a document by its path, so that an import gives them back.
 */
async function historyFiles(c, project, dir, docs, files) {
  const key = (n) => `${project.prefix}-${n}`;
  const signed = (s) => (s ? { signature: s } : {});
  const byCard = (rows) => {
    const cards = new Map();
    for (const r of rows) cards.set(r.number, [...(cards.get(r.number) ?? []), r]);
    return cards;
  };
  const { rows: comments } = await c.query(
    `select k.number, k.body, k.via, k.created, k.deleted_at, k.signature, u.email from app.card_comments k left join app.users u on u.id = k.author
     where k.project_id = $1 order by k.number, k.created`,
    [project.id],
  );
  for (const [n, thread] of byCard(comments)) {
    const list = thread.map((k) => ({ by: k.email ?? '', via: k.via, at: k.created.toISOString(), body: k.body, ...(k.deleted_at ? { deleted: k.deleted_at.toISOString() } : {}), ...signed(k.signature) }));
    files.set(`${dir}/comments/${key(n)}.json`, `${JSON.stringify(list, null, 2)}\n`);
  }
  const { rows: cardVersions } = await c.query(
    `select v.number, v.at, v.via, v.card, v.signature, u.email from app.card_revisions v left join app.users u on u.id = v.actor
     where v.project_id = $1 order by v.number, v.id`,
    [project.id],
  );
  for (const [n, versions] of byCard(cardVersions)) {
    const list = versions.map((v) => ({ at: v.at.toISOString(), via: v.via, by: v.email ?? '', card: v.card, ...signed(v.signature) }));
    files.set(`${dir}/history/cards/${key(n)}.json`, `${JSON.stringify(list, null, 2)}\n`);
  }
  // A document's versions, under its path now; a folder by its name.
  const { rows: folders } = await c.query('select id, name from app.document_folders where project_id = $1', [project.id]);
  const folderName = new Map(folders.map((f) => [f.id, f.name]));
  const state = (s) => s && { name: s.name, ...('description' in s ? { description: s.description } : {}), folder: s.folder ? (folderName.get(s.folder) ?? null) : null, body: s.body, deleted: Boolean(s.deleted), ...(s.summaryOf ? { summaryOf: s.summaryOf } : {}) };
  const { rows: docVersions } = await c.query(
    `select m.document, m.first_at, m.at, m.via, m.was, m.became, m.signature, u.email from app.document_revisions m left join app.users u on u.id = m.actor
     where m.project_id = $1 order by m.document, m.id`,
    [project.id],
  );
  const live = new Map(docs.map((d) => [d.id, docPath(d.name, d.folder)]));
  const history = [];
  for (const d of docs) {
    const versions = docVersions.filter((v) => v.document === d.id);
    if (!versions.length) continue;
    history.push({
      document: live.get(d.id),
      versions: versions.map((v) => ({ firstAt: v.first_at.toISOString(), at: v.at.toISOString(), via: v.via, by: v.email ?? '', was: state(v.was), became: state(v.became), ...signed(v.signature) })),
    });
  }
  if (history.length) files.set(`${dir}/history/documents.json`, `${JSON.stringify(history, null, 2)}\n`);
  // An entity's versions, by its id: each the entity whole as it became (053_entities.sql).
  const { rows: entityVersions } = await c.query(
    `select v.entity, v.first_at, v.at, v.via, v.state, v.signature, u.email from app.entity_revisions v
     join app.entities e on e.project_id = v.project_id and e.id = v.entity and e.deleted_at is null
     left join app.users u on u.id = v.actor where v.project_id = $1 order by v.entity, v.id`,
    [project.id],
  );
  const entityHistory = new Map();
  for (const v of entityVersions) {
    entityHistory.set(v.entity, [
      ...(entityHistory.get(v.entity) ?? []),
      { firstAt: v.first_at.toISOString(), at: v.at.toISOString(), via: v.via, by: v.email ?? '', state: v.state, ...signed(v.signature) },
    ]);
  }
  if (entityHistory.size) {
    files.set(`${dir}/history/entities.json`, `${JSON.stringify([...entityHistory].map(([entity, versions]) => ({ entity, versions })), null, 2)}\n`);
  }
  // Where each summary came from: an ADR by its number, a document by its path; and whether it was behind it.
  const { rows: adrs } = await c.query('select number, updated from app.adrs where project_id = $1 and deleted_at is null', [project.id]);
  const summaries = [];
  for (const d of docs.filter((x) => x.summary_of)) {
    const of = d.summary_of;
    const source = of.kind === 'adr' ? adrs.find((a) => String(a.number) === of.id) : docs.find((x) => x.id === of.id);
    if (!source) continue;
    summaries.push({
      document: live.get(d.id),
      of: of.kind === 'adr' ? { kind: 'adr', id: of.id } : { kind: 'document', document: live.get(source.id) },
      behind: String(source.updated) !== String(of.updated),
      updated: of.updated,
      model: of.model,
      at: of.at,
    });
  }
  if (summaries.length) files.set(`${dir}/summaries.json`, `${JSON.stringify(summaries, null, 2)}\n`);
  // What each document holds, in a line (MI-151), by its path.
  const described = docs.filter((x) => x.description).map((x) => ({ document: live.get(x.id), description: x.description }));
  if (described.length) files.set(`${dir}/descriptions.json`, `${JSON.stringify(described, null, 2)}\n`);
}

/** One project's export, for its owner (MI-9): its files under <project>/, as bin/import.mjs reads a folder of projects. */
export async function exportProject(db, uuid) {
  return db.asOwner(async (c) => {
    const files = new Map();
    const { rows } = await c.query('select * from app.projects where id = $1', [uuid]);
    if (!rows.length) return files;
    await projectFiles(c, rows[0], rows[0].slug, files);
    return files;
  });
}

/** Every file of the export, by its path: text as strings, the vault's files as Buffers. */
export async function exportAll(db) {
  return db.asOwner(async (c) => {
    const files = new Map();
    const { rows: tenants } = await c.query('select id, slug from app.tenants order by slug');
    for (const tenant of tenants) {
      const { rows: projects } = await c.query('select * from app.projects where tenant_id = $1 order by slug', [tenant.id]);
      for (const project of projects) {
        await projectFiles(c, project, `${tenant.slug}/${project.slug}`, files);
      }
    }
    // The accounts' own skill templates, by email: _templates/<email>/<name>.md.
    const { rows: templates } = await c.query(
      'select u.email, t.name, t.description, t.extends, t.body from app.skill_templates t join app.users u on u.id = t.user_id order by lower(u.email), t.name',
    );
    for (const t of templates) files.set(`_templates/${t.email.toLowerCase()}/${t.name}.md`, skillFile(t));
    return files;
  });
}
