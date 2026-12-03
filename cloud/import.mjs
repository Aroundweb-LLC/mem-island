// Bringing a project in from its files (MI-41): what an export of the page holds (MI-9), or a folder of
// the data/ layout, read and checked file by file (readProject), and written into the cloud database
// as a new project of a workspace (importProject), with its cards and their keys, threads and
// versions, documents and Memory, ADRs and reviews with their numbers, skills and what was proposed of them, entities with
// their fields, links and versions, and its vault as ciphertext. bin/import.mjs brings folders from the command line; the page brings an export's
// .zip (importExport, POST /api/projects/import), read with limits (cloud/zip.mjs, unzip).
import { randomUUID } from 'node:crypto';
import path from 'node:path/posix';
import { BLOB_ID, ADR_CATEGORY_DEPTH, HttpError, KEY, MEMORY_FOLDER, PROJECT_ID, agentAccessForFile, documentBody, documentName, envInput, categoryName, folderName, memoryForFile, normalizeProject, relatedForFile, releaseNotesForFile, reviewLinksForFile, memoryAssistForFile, parseAdr, parseCard, parseEntity, parseReview, statusesOf, STATUSES } from '../core/board.mjs';
import { dbError } from './store.mjs';
import { unzip } from './zip.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const MEMBER_ROLES = ['owner', 'editor', 'viewer'];
const EMAIL = /^[^\s@]+@[^\s@]+$/;

/**
 * The members an export names (members.json), those alone that a project can have: an address
 * and one of a project's roles (MI-165, CR-6 #5). What is not is left out, never an invitation.
 */
export function membersOf(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((m) => m && typeof m === 'object' && MEMBER_ROLES.includes(m.role))
    .map((m) => ({ email: typeof m.email === 'string' ? m.email.trim() : '', role: m.role }))
    .filter((m) => (m.email ? m.email.length <= 320 && EMAIL.test(m.email) : m.role === 'owner'));
}

/**
 * A project's files as the cloud keeps it: its row, cards, documents, vault and members. `source`
 * reads them by their path in the project's folder: a folder (bin/import.mjs) or an export's .zip
 * (zipSource, MI-41); `{ isDir, list, read }`, read giving a Buffer.
 */
export function readProject(source, id) {
  const isDir = (p) => source.isDir(p);
  const readdirSync = (p) => source.list(p);
  const readFileSync = (p, encoding) => {
    const data = source.read(p);
    if (!data) throw Object.assign(new Error(`${p}: no such file`), { code: 'ENOENT' });
    return encoding ? data.toString(encoding) : data;
  };
  const dir = '';
  const project = normalizeProject(id, JSON.parse(readFileSync(path.join(dir, 'project.json'), 'utf8')));
  const statuses = statusesOf(project);
  const cards = [];
  const notes = [...project.problems.map((p) => `project.json: ${p}`)];
  for (const [folder, deleted] of [['cards', false], ['deleted', true]]) {
    const where = path.join(dir, folder);
    if (!isDir(where)) continue;
    for (const name of readdirSync(where)) {
      const key = name.replace(/\.md$/, '');
      if (!name.endsWith('.md') || !KEY.test(key)) continue;
      if (!key.startsWith(`${project.prefix}-`)) {
        notes.push(`${folder}/${name}: another project's key, left out.`);
        continue;
      }
      const card = parseCard(key, readFileSync(path.join(where, name), 'utf8'), statuses);
      if (card.problems.length) notes.push(`${folder}/${name}: ${card.problems.join(' ')}`);
      cards.push({ ...card, number: Number(key.slice(project.prefix.length + 1)), deleted });
    }
  }
  // The documents: docs/<name>.md, and docs/<folder>/<name>.md in a folder (one level).
  const docs = [];
  const folders = [];
  const readDocs = (where, folder) => {
    for (const file of readdirSync(where).filter((n) => n.endsWith('.md')).sort()) {
      const shown = `docs/${folder ? `${folder}/` : ''}${file}`;
      try {
        docs.push({ name: documentName(file), body: documentBody(readFileSync(path.join(where, file), 'utf8')), folder });
      } catch (err) {
        notes.push(`${shown}: ${err.message}, left out.`);
      }
    }
  };
  if (isDir(path.join(dir, 'docs'))) {
    readDocs(path.join(dir, 'docs'), null);
    for (const entry of readdirSync(path.join(dir, 'docs')).sort()) {
      if (entry.startsWith('.') || !isDir(path.join(dir, 'docs', entry))) continue;
      try {
        folders.push(folderName(entry));
        readDocs(path.join(dir, 'docs', entry), folderName(entry));
      } catch (err) {
        notes.push(`docs/${entry}/: ${err.message}, left out.`);
      }
    }
  }
  const adrs = [];
  if (isDir(path.join(dir, 'adrs'))) {
    for (const file of readdirSync(path.join(dir, 'adrs')).sort()) {
      const number = /^ADR-([1-9]\d{0,5})\.md$/.exec(file)?.[1];
      if (!number) continue;
      const adr = parseAdr(Number(number), readFileSync(path.join(dir, 'adrs', file), 'utf8'));
      const foreign = adr.cards.filter((key) => !key.startsWith(`${project.prefix}-`));
      if (foreign.length) adr.problems.push(`Cards of another project left out: ${foreign.join(', ')}.`);
      adr.cards = adr.cards.filter((key) => !foreign.includes(key));
      if (adr.problems.length) notes.push(`adrs/${file}: ${adr.problems.join(' ')}`);
      adrs.push(adr);
    }
    adrs.sort((a, b) => a.number - b.number);
  }
  const reviews = [];
  if (isDir(path.join(dir, 'reviews'))) {
    for (const file of readdirSync(path.join(dir, 'reviews')).sort()) {
      const number = /^CR-([1-9]\d{0,5})\.json$/.exec(file)?.[1];
      if (!number) continue;
      const { review, problems } = parseReview(Number(number), readFileSync(path.join(dir, 'reviews', file), 'utf8'));
      if (review) {
        const foreign = review.cards.filter((key) => !key.startsWith(`${project.prefix}-`));
        if (foreign.length) problems.push(`Cards of another project left out: ${foreign.join(', ')}.`);
        review.cards = review.cards.filter((key) => !foreign.includes(key));
        reviews.push(review);
      }
      if (problems.length) notes.push(`reviews/${file}: ${review ? '' : 'left out. '}${problems.join(' ')}`);
    }
    reviews.sort((a, b) => a.number - b.number);
  }
  let env = null;
  try {
    const raw = JSON.parse(readFileSync(path.join(dir, 'env.json'), 'utf8'));
    env = { env: envInput(raw), updated: String(raw.updated || new Date().toISOString()) };
  } catch (err) {
    if (err.code !== 'ENOENT') notes.push(`env.json cannot be read and is left out: ${err.message}`);
  }
  const blobs = isDir(path.join(dir, 'vault'))
    ? readdirSync(path.join(dir, 'vault'))
        .filter((name) => BLOB_ID.test(name))
        .map((name) => ({ id: name, data: readFileSync(path.join(dir, 'vault', name)) }))
    : [];
  let members = [];
  try {
    members = membersOf(JSON.parse(readFileSync(path.join(dir, 'members.json'), 'utf8')));
  } catch {
    // A local folder has no members: the owner alone.
  }
  // Who worked on its cards; what cannot be read is left out.
  let workers = [];
  try {
    const raw = JSON.parse(readFileSync(path.join(dir, 'workers.json'), 'utf8'));
    const time = (value) => (typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? value : null);
    const named = (value, max) => typeof value === 'string' && value.trim() !== '' && value.length <= max;
    workers = (Array.isArray(raw) ? raw : [])
      .filter((w) => w && KEY.test(w.card ?? '') && w.card.startsWith(`${project.prefix}-`) && named(w.harness, 40) && named(w.model, 80))
      .map((w) => ({ ...w, holder: String(w.holder ?? '').slice(0, 80), first: time(w.first), last: time(w.last) }));
  } catch (err) {
    if (err.code !== 'ENOENT') notes.push(`workers.json cannot be read and is left out: ${err.message}`);
  }
  // What each card waits on; what cannot be read is left out.
  let blockers = [];
  try {
    const raw = JSON.parse(readFileSync(path.join(dir, 'blockers.json'), 'utf8'));
    const ours = (key) => typeof key === 'string' && KEY.test(key) && key.startsWith(`${project.prefix}-`);
    blockers = (Array.isArray(raw) ? raw : [])
      .filter((b) => b && ours(b.card) && Array.isArray(b.blockedBy))
      .map((b) => ({ card: b.card, blockedBy: b.blockedBy.filter((k) => ours(k) && k !== b.card) }));
  } catch (err) {
    if (err.code !== 'ENOENT') notes.push(`blockers.json cannot be read and is left out: ${err.message}`);
  }
  // Which entities each card and each ADR names (MI-87); what cannot be read is left out.
  let entityRefs = { cards: [], adrs: [] };
  try {
    const raw = JSON.parse(readFileSync(path.join(dir, 'entity-refs.json'), 'utf8'));
    const ours = (key) => typeof key === 'string' && KEY.test(key) && key.startsWith(`${project.prefix}-`);
    const list = (value) => (Array.isArray(value) ? value : []);
    const about = (value) =>
      list(value)
        .filter((e) => e && (typeof e.id === 'string' || typeof e.name === 'string'))
        .slice(0, 50)
        .map((e) => ({ id: typeof e.id === 'string' ? e.id.toLowerCase() : '', name: typeof e.name === 'string' ? e.name.toLowerCase() : '' }));
    entityRefs = {
      // A card's entities, and the fields of them it carries out (MI-89): each by its id, its name and its entity's id.
      cards: list(raw?.cards)
        .filter((r) => r && ours(r.card))
        .map((r) => ({
          card: r.card,
          entities: about(r.entities),
          fields: list(r.fields)
            .filter((f) => f && typeof f.entity === 'string' && (typeof f.id === 'string' || typeof f.name === 'string'))
            .slice(0, 2000)
            .map((f) => ({ id: typeof f.id === 'string' ? f.id.toLowerCase() : '', name: typeof f.name === 'string' ? f.name.toLowerCase() : '', entity: f.entity.toLowerCase() })),
        })),
      adrs: list(raw?.adrs)
        .filter((r) => r && /^ADR-[1-9]\d{0,8}$/.test(r.adr ?? ''))
        .map((r) => ({ adr: Number(r.adr.slice(4)), entities: about(r.entities) })),
    };
  } catch (err) {
    if (err.code !== 'ENOENT') notes.push(`entity-refs.json cannot be read and is left out: ${err.message}`);
  }
  // The tree of categories its decisions are in (MI-93): what cannot be read, or is deeper than the tree goes, is left out.
  let adrCategories = [];
  try {
    const raw = JSON.parse(readFileSync(path.join(dir, 'adr-categories.json'), 'utf8'));
    const under = (list, level) => {
      const names = new Set();
      const out = [];
      for (const k of Array.isArray(list) ? list.slice(0, 200) : []) {
        let name;
        try {
          name = categoryName(k?.name);
        } catch {
          continue;
        }
        if (names.has(name.toLowerCase())) continue;
        names.add(name.toLowerCase());
        const numbers = (Array.isArray(k.adrs) ? k.adrs : []).filter((a) => /^ADR-[1-9]\d{0,5}$/.test(a ?? '')).map((a) => Number(a.slice(4)));
        out.push({ name, adrs: numbers, categories: level < ADR_CATEGORY_DEPTH ? under(k.categories, level + 1) : [] });
      }
      return out;
    };
    adrCategories = under(raw, 1);
  } catch (err) {
    if (err.code !== 'ENOENT') notes.push(`adr-categories.json cannot be read and is left out: ${err.message}`);
  }
  // The skills its owner keeps (skills/<name>.md), as the export has them (MI-41): a name once, the first found.
  const skills = [];
  if (isDir(path.join(dir, 'skills'))) {
    for (const file of readdirSync(path.join(dir, 'skills')).sort()) {
      if (!file.endsWith('.md')) continue;
      const skill = parseSkill(readFileSync(path.join(dir, 'skills', file), 'utf8'));
      if (!skill) notes.push(`skills/${file}: not a skill, left out.`);
      else if (skills.some((b) => b.name === skill.name)) notes.push(`skills/${file}: a skill of that name came already, left out.`);
      else skills.push(skill);
    }
  }
  // Its entities (entities/<name>.md), as the export has them (ADR-7, MI-84): a name once, whatever its case.
  const entities = [];
  if (isDir(path.join(dir, 'entities'))) {
    const named = new Set();
    for (const file of readdirSync(path.join(dir, 'entities')).filter((n) => n.endsWith('.md')).sort()) {
      const { entity, problems } = parseEntity(readFileSync(path.join(dir, 'entities', file), 'utf8'));
      if (entity && named.has(entity.name.toLowerCase())) {
        notes.push(`entities/${file}: another entity has its name, left out.`);
        continue;
      }
      if (problems.length) notes.push(`entities/${file}: ${problems.join(' ')}`);
      if (!entity) continue;
      named.add(entity.name.toLowerCase());
      entities.push(entity);
    }
  }
  const waiting = isDir(path.join(dir, 'files')) ? readdirSync(path.join(dir, 'files')).filter((n) => !n.startsWith('.')) : [];
  if (waiting.length) notes.push(`files/ holds ${waiting.length} unencrypted file(s), not taken: put them in the vault from the page first.`);
  // What an export of the page brings too (MI-9): each card's thread, the versions of its cards
  // and documents, and where each summary of its memory came from; what cannot be read is left out.
  const json = (file) => {
    try {
      return JSON.parse(readFileSync(path.join(dir, file), 'utf8'));
    } catch (err) {
      if (err.code !== 'ENOENT') notes.push(`${file} cannot be read and is left out: ${err.message}`);
      return null;
    }
  };
  const ownKeys = (folder) =>
    isDir(path.join(dir, folder))
      ? readdirSync(path.join(dir, folder))
          .map((name) => name.replace(/\.json$/, ''))
          .filter((key) => KEY.test(key) && key.startsWith(`${project.prefix}-`))
      : [];
  const listOf = (value) => (Array.isArray(value) ? value : []);
  const comments = ownKeys('comments').flatMap((key) => listOf(json(`comments/${key}.json`)).filter((k) => typeof k?.body === 'string' && k.body).map((k) => ({ ...k, key })));
  const cardHistory = ownKeys('history/cards').flatMap((key) => listOf(json(`history/cards/${key}.json`)).filter((v) => v?.card && typeof v.card === 'object').map((v) => ({ ...v, key })));
  const docHistory = listOf(json('history/documents.json')).filter((h) => typeof h?.document === 'string' && Array.isArray(h.versions));
  const summaries = listOf(json('summaries.json')).filter((x) => typeof x?.document === 'string' && x.of && typeof x.of === 'object');
  const descriptions = listOf(json('descriptions.json')).filter((x) => typeof x?.document === 'string' && typeof x.description === 'string');
  const entityHistory = listOf(json('history/entities.json')).filter((h) => typeof h?.entity === 'string' && Array.isArray(h.versions));
  // What was proposed of them (ADR-9), waiting or decided.
  const skillProposals = listOf(json('history/skill-proposals.json')).filter(
    (x) => typeof x?.name === 'string' && /^[a-z0-9][a-z0-9-]{0,39}$/.test(x.name) && ['proposed', 'accepted', 'rejected'].includes(x.status),
  );
  return { project, cards, docs, folders, adrs, reviews, workers, blockers, env, blobs, members, comments, cardHistory, docHistory, summaries, descriptions, skills, skillProposals, entities, entityHistory, entityRefs, adrCategories, notes };
}

const columnsForFile = (project) =>
  statusesOf(project).join() === STATUSES.join()
    ? null
    : project.columns.map((c) => (c.standard ? { id: c.id } : { id: c.id, label: c.label, ...(c.note ? { note: c.note } : {}) }));

/**
 * A skill as the export writes it (cloud/export.mjs): its name, when, job, whether it is off, and a
 * line `file:` for each document it carries (a path under docs/) on top; else null.
 */
export function parseSkill(text) {
  const found = /^---\n([\s\S]*?)\n---\n\n?([\s\S]*)$/.exec(String(text).replace(/\r\n?/g, '\n'));
  if (!found) return null;
  const lines = found[1]
    .split('\n')
    .map((line) => /^([a-z]+):\s?(.*)$/.exec(line))
    .filter(Boolean)
    .map((m) => [m[1], m[2].trim()]);
  const head = Object.fromEntries(lines.filter(([k]) => k !== 'file'));
  const files = lines.filter(([k, v]) => k === 'file' && v).map(([, v]) => v);
  const skill = { name: head.name ?? '', description: head.description ?? '', extends: head.extends ?? '', enabled: head.enabled !== 'false', files, body: found[2] };
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(skill.name) || skill.description.length > 200) return null;
  if (!['', 'review', 'card', 'wrap_up', 'release_notes'].includes(skill.extends) || Buffer.byteLength(skill.body) > 200_000 || files.length > 20) return null;
  return skill;
}

export async function importProject(c, tenantId, ownerId, data) {
  const { project, cards, docs = [], folders = [], adrs = [], reviews = [], workers = [], blockers = [], env, blobs, members } = data;
  const { comments = [], cardHistory = [], docHistory = [], summaries = [], descriptions = [], entities = [], entityHistory = [], entityRefs = { cards: [], adrs: [] }, adrCategories = [] } = data;
  const uuid = randomUUID();
  const next = Math.max(0, ...cards.map((card) => card.number)) + 1;
  const nextAdr = Math.max(0, ...adrs.map((adr) => adr.number)) + 1;
  const nextReview = Math.max(0, ...reviews.map((review) => review.number)) + 1;
  await c.query(
    `insert into app.projects (id, tenant_id, slug, name, prefix, description, tags, columns, agent_access, release_notes, related, memory, next_number, next_adr_number, next_review_number, review_links, language, memory_assist)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)`,
    [
      uuid,
      tenantId,
      project.id,
      project.name,
      project.prefix,
      project.description,
      JSON.stringify(project.tags),
      JSON.stringify(columnsForFile(project)),
      JSON.stringify(agentAccessForFile(project.agentAccess)),
      JSON.stringify(releaseNotesForFile(project.releaseNotes)),
      JSON.stringify(relatedForFile(project.related)),
      // Its memory's order names documents, which have their ids only once they are in.
      JSON.stringify(memoryForFile({ ...project.memory, order: [] })),
      next,
      nextAdr,
      nextReview,
      JSON.stringify(reviewLinksForFile(project.reviewLinks)),
      project.language,
      JSON.stringify(memoryAssistForFile(project.memoryAssist)),
    ],
  );
  // The account of an address in the tenant, if there is one.
  const member = async (email) => {
    if (!email) return null;
    const { rows } = await c.query('select u.id from app.users u join app.tenant_members t on t.user_id = u.id and t.tenant_id = $2 where lower(u.email) = lower($1)', [
      email,
      tenantId,
    ]);
    return rows[0]?.id ?? null;
  };
  await c.query("insert into app.project_members (tenant_id, project_id, user_id, role) values ($1, $2, $3, 'owner')", [tenantId, uuid, ownerId]);
  for (const member of members) {
    if (member.role === 'owner' && !member.email) continue;
    const { rows } = await c.query(
      `select u.id from app.users u join app.tenant_members t on t.user_id = u.id and t.tenant_id = $2 where lower(u.email) = lower($1)`,
      [member.email, tenantId],
    );
    if (rows[0]?.id === ownerId) continue;
    if (rows.length) {
      await c.query('insert into app.project_members (tenant_id, project_id, user_id, role) values ($1, $2, $3, $4) on conflict do nothing', [tenantId, uuid, rows[0].id, member.role]);
    } else {
      await c.query(
        `insert into app.invitations (tenant_id, email, project_id, role, invited_by) values ($1, lower($2), $3, $4, $5)
         on conflict do nothing`,
        [tenantId, member.email, uuid, member.role, ownerId],
      );
    }
  }
  // Whom a card waits on (MI-72): kept for a member of the workspace, who is one of the project's
  // now (members.json); left out otherwise, as Postgres would refuse it (063_card_waiting_on.sql).
  const waitingOn = async (who) => {
    if (!who?.email) return null;
    const { rows } = await c.query(
      `select u.id from app.users u join app.project_members m on m.user_id = u.id and m.project_id = $2 where lower(u.email) = lower($1)`,
      [who.email, uuid],
    );
    return rows[0]?.id ?? null;
  };
  for (const card of cards) {
    await c.query(
      `insert into app.cards (tenant_id, project_id, number, title, status, tag, card_group, ord, created, started, updated, done, body, extra, deleted_at, due, repeat, follows, criteria, scope, waiting_on)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)`,
      [
        tenantId,
        uuid,
        card.number,
        card.title,
        card.status,
        card.tag,
        card.group,
        card.order,
        card.created,
        card.started ?? '',
        card.updated,
        card.done,
        card.body,
        JSON.stringify(card.extra),
        card.deleted ? new Date() : null,
        card.due ?? '',
        card.repeat ? JSON.stringify(card.repeat) : null,
        card.follows?.startsWith(`${project.prefix}-`) ? Number(card.follows.slice(project.prefix.length + 1)) : null,
        JSON.stringify(card.criteria ?? []),
        card.scope ?? [],
        card.status === 'waiting' ? await waitingOn(card.waitingOn) : null,
      ],
    );
  }
  const stamp = new Date().toISOString();
  const folderIds = new Map();
  // Its Memory came with it (031_memory_folder.sql): the backup's goes in that one.
  const { rows: memory } = await c.query('select id from app.document_folders where project_id = $1 and lower(name) = lower($2)', [uuid, MEMORY_FOLDER]);
  for (const name of folders) {
    if (name.toLowerCase() === MEMORY_FOLDER.toLowerCase()) {
      folderIds.set(name, memory[0].id);
      continue;
    }
    const id = randomUUID();
    folderIds.set(name, id);
    await c.query('insert into app.document_folders (tenant_id, project_id, id, name) values ($1, $2, $3, $4)', [tenantId, uuid, id, name]);
  }
  // A new project starts with its brief (036_current_state.sql): the backup brings its own
  // documents instead, its brief among them if it had one.
  await c.query('delete from app.documents where project_id = $1', [uuid]);
  // The documents of Memory by name, for its order: project.json names them so; and each by its path.
  const memoryIds = new Map();
  const docIds = new Map();
  for (const doc of docs) {
    const id = randomUUID();
    const { rowCount } = await c.query(
      `insert into app.documents (tenant_id, project_id, id, name, body, created, updated, folder) values ($1, $2, $3, $4, $5, $6, $6, $7)
       on conflict do nothing`,
      [tenantId, uuid, id, doc.name, doc.body, stamp, doc.folder ? folderIds.get(doc.folder) : null],
    );
    if (rowCount && doc.folder?.toLowerCase() === MEMORY_FOLDER.toLowerCase()) memoryIds.set(doc.name, id);
    if (rowCount) docIds.set(`${doc.folder ? `${doc.folder}/` : ''}${doc.name}.md`, id);
  }
  const order = project.memory.order.map((ref) => memoryIds.get(ref) ?? (/^ADR-\d+$/.test(ref) ? ref : null)).filter(Boolean);
  if (order.length) await c.query('update app.projects set memory = $2 where id = $1', [uuid, JSON.stringify(memoryForFile({ ...project.memory, order }))]);
  // The ADRs as they were decided, by whom when that address is in the tenant; what one
  // supersedes once all are in; and their cards, those that came with the project.
  const numbers = new Set(cards.map((card) => card.number));
  for (const adr of adrs) {
    await c.query(
      `insert into app.adrs (tenant_id, project_id, number, title, status, body, no_cards, reason, created_by, via, created, updated,
         decided_by, decided_at, deleted_at, in_memory, gist)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'cli', $10, $11, $12, $13, $14, $15, $16)`,
      [
        tenantId,
        uuid,
        adr.number,
        adr.title,
        adr.status,
        adr.body,
        adr.noCards,
        adr.reason,
        ownerId,
        adr.created || stamp,
        adr.updated || stamp,
        await member(adr.decidedBy),
        adr.decided || null,
        adr.deleted || null,
        adr.inMemory,
        adr.gist ?? '',
      ],
    );
  }
  const imported = new Set(adrs.map((adr) => adr.number));
  for (const adr of adrs) {
    if (adr.supersedes && imported.has(adr.supersedes)) {
      await c.query('update app.adrs set supersedes = $3 where project_id = $1 and number = $2', [uuid, adr.number, adr.supersedes]);
    }
    const linked = adr.cards.map((key) => Number(key.slice(project.prefix.length + 1))).filter((n) => numbers.has(n));
    if (linked.length) {
      await c.query(
        'insert into app.adr_cards (tenant_id, project_id, adr, card, linked_by) select $1, $2, $3, n, $4 from unnest($5::int[]) as n on conflict do nothing',
        [tenantId, uuid, adr.number, ownerId, linked],
      );
    }
  }
  // The categories its decisions were in (MI-93), the tree as it was; an ADR goes in the first that names it.
  const categorized = new Set();
  const plant = async (list, parent) => {
    for (const k of list) {
      const id = randomUUID();
      await c.query('insert into app.adr_categories (tenant_id, project_id, id, name, parent) values ($1, $2, $3, $4, $5)', [tenantId, uuid, id, k.name, parent]);
      for (const number of k.adrs) {
        if (!imported.has(number) || categorized.has(number)) continue;
        categorized.add(number);
        await c.query('insert into app.adr_category (tenant_id, project_id, adr, category) values ($1, $2, $3, $4)', [tenantId, uuid, number, id]);
      }
      await plant(k.categories, id);
    }
  };
  await plant(adrCategories, null);
  // The reviews as they were recorded and triaged; a finding whose card did not come with the
  // project waits for its triage again.
  const keyed = (key) => (key && key.startsWith(`${project.prefix}-`) ? Number(key.slice(project.prefix.length + 1)) : null);
  for (const review of reviews) {
    await c.query(
      `insert into app.reviews (tenant_id, project_id, number, title, summary, repo, pr, branch, commit_sha, harness, model, created_by, via, created, deleted_at, signature)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
      [
        tenantId,
        uuid,
        review.number,
        review.title,
        review.summary,
        review.repo,
        review.pr,
        review.branch,
        review.commit,
        review.harness,
        review.model,
        (await member(review.createdBy)) ?? ownerId,
        review.via,
        review.created || stamp,
        review.deleted || null,
        review.signature ? JSON.stringify(review.signature) : null,
      ],
    );
    const looked = review.cards.map(keyed).filter((n) => numbers.has(n));
    if (looked.length) {
      await c.query('insert into app.review_cards (tenant_id, project_id, review, card) select $1, $2, $3, n from unnest($4::int[]) as n on conflict do nothing', [
        tenantId,
        uuid,
        review.number,
        looked,
      ]);
    }
    for (const f of review.findings) {
      const card = f.state === 'accepted' ? keyed(f.card) : null;
      const state = f.state === 'accepted' && !numbers.has(card) ? 'untriaged' : f.state;
      await c.query(
        `insert into app.review_findings (tenant_id, project_id, review, number, severity, category, file, line, end_line, title, body, scenario,
           state, reason, card, triaged_by, triaged_at, advice)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)`,
        [
          tenantId,
          uuid,
          review.number,
          f.number,
          f.severity,
          f.category,
          f.file,
          f.line,
          f.endLine,
          f.title,
          f.body,
          f.scenario,
          state,
          state === 'rejected' ? f.reason : '',
          state === 'accepted' ? card : null,
          state === 'untriaged' ? null : await member(f.triagedBy),
          state === 'untriaged' ? null : f.triaged || null,
          f.advice ? JSON.stringify(f.advice) : null,
        ],
      );
    }
  }
  for (const w of workers) {
    const card = keyed(w.card);
    if (!numbers.has(card)) continue;
    await c.query(
      `insert into app.card_workers (tenant_id, project_id, card, harness, model, holder, worked_by, first_at, last_at)
       values ($1, $2, $3, $4, $5, $6, $7, coalesce($8, now()), coalesce($9, now())) on conflict do nothing`,
      [tenantId, uuid, card, w.harness.trim(), w.model.trim(), w.holder, await member(w.workedBy), w.first, w.last],
    );
  }
  // A blocker that would close a cycle is left out (app.card_blockers_no_cycle), as on the page.
  for (const b of blockers) {
    const card = keyed(b.card);
    if (!numbers.has(card)) continue;
    for (const key of b.blockedBy) {
      const blocker = keyed(key);
      if (!numbers.has(blocker)) continue;
      await c.query('savepoint blocker');
      try {
        await c.query("insert into app.card_blockers (tenant_id, project_id, card, blocker, via) values ($1, $2, $3, $4, 'cli') on conflict do nothing", [tenantId, uuid, card, blocker]);
        await c.query('release savepoint blocker');
      } catch (err) {
        await c.query('rollback to savepoint blocker');
        if (err.code !== 'KB422') throw err;
      }
    }
  }
  // The cards' threads, each comment by its author when that address is in the tenant (else the owner's).
  const cardNumbers = new Set(cards.map((card) => card.number));
  const VIA = ['page', 'mcp', 'cli'];
  const json = (value) => (value && typeof value === 'object' ? JSON.stringify(value) : null);
  for (const k of comments) {
    const number = keyed(k.key);
    if (!cardNumbers.has(number)) continue;
    await c.query(
      `insert into app.card_comments (tenant_id, project_id, number, id, author, via, body, created, deleted_at, signature)
       values ($1, $2, $3, $4, $5, $6, $7, coalesce($8::timestamptz, now()), $9, $10)`,
      [tenantId, uuid, number, randomUUID(), (await member(k.by)) ?? ownerId, VIA.includes(k.via) ? k.via : 'cli', String(k.body).slice(0, 20000), k.at || null, k.deleted || null, json(k.signature)],
    );
  }
  // The versions of its cards and documents as they were, before the import's own.
  for (const v of cardHistory) {
    const number = keyed(v.key);
    if (!cardNumbers.has(number)) continue;
    await c.query(
      'insert into app.card_revisions (tenant_id, project_id, number, actor, via, at, card, signature) values ($1, $2, $3, $4, $5, coalesce($6::timestamptz, now()), $7, $8)',
      [tenantId, uuid, number, await member(v.by), String(v.via || 'owner'), v.at || null, JSON.stringify(v.card), json(v.signature)],
    );
  }
  const folderOfName = (name) => (name ? (folderIds.get(name) ?? null) : null);
  const docState = (s) => s && { name: s.name, ...(typeof s.description === 'string' ? { description: s.description } : {}), body: s.body, folder: folderOfName(s.folder), summaryOf: s.summaryOf ?? null, deleted: Boolean(s.deleted) };
  const inMemory = (s) => Boolean(s && !s.deleted && s.folder && s.folder.toLowerCase() === MEMORY_FOLDER.toLowerCase());
  for (const h of docHistory) {
    const document = docIds.get(h.document);
    if (!document) continue;
    for (const v of h.versions) {
      if (!v?.became) continue;
      await c.query(
        `insert into app.document_revisions (tenant_id, project_id, document, first_at, at, actor, via, was, was_in, became, became_in, signature)
         values ($1, $2, $3, coalesce($4::timestamptz, now()), coalesce($5::timestamptz, now()), $6, $7, $8, $9, $10, $11, $12)`,
        [tenantId, uuid, document, v.firstAt || null, v.at || null, await member(v.by), String(v.via || 'owner'), json(docState(v.was)), inMemory(v.was), JSON.stringify(docState(v.became)), inMemory(v.became), json(v.signature)],
      );
    }
  }
  // Where each summary came from: an ADR by its number, a document by its path; up to date with
  // its source when it was so in the export.
  for (const x of summaries) {
    const document = docIds.get(x.document);
    const source = x.of.kind === 'adr' ? (adrs.find((a) => String(a.number) === String(x.of.id)) ?? null) : docIds.get(x.of.document);
    if (!document || !source) continue;
    const of = x.of.kind === 'adr' ? { kind: 'adr', id: String(x.of.id) } : { kind: 'document', id: source };
    const updated = x.behind ? String(x.updated ?? '') : x.of.kind === 'adr' ? String(source.updated || stamp) : stamp;
    await c.query('update app.documents set summary_of = $3 where project_id = $1 and id = $2', [
      uuid,
      document,
      JSON.stringify({ ...of, updated, model: String(x.model ?? ''), at: String(x.at ?? '') }),
    ]);
  }
  // What each document holds, in a line (MI-151).
  for (const x of descriptions) {
    const document = docIds.get(x.document);
    if (document) await c.query('update app.documents set description = $3 where project_id = $1 and id = $2', [uuid, document, x.description.replace(/\s+/g, ' ').trim().slice(0, 300)]);
  }
  // Its skills, their documents by their paths under docs/ (ADR-9): one that did not come is left out.
  const skillIds = new Map();
  const docsOf = (paths) => [...new Set((paths ?? []).map((p) => docIds.get(p)).filter(Boolean))].slice(0, 20);
  for (const b of data.skills ?? []) {
    const { rows } = await c.query(
      'insert into app.skills (tenant_id, project_id, name, description, extends, body, enabled, files, created_by) values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id',
      [tenantId, uuid, b.name, b.description, b.extends, b.body, b.enabled, docsOf(b.files), ownerId],
    );
    skillIds.set(b.name, rows[0].id);
  }
  // What was proposed of them, as it was: the skill by its name (none: a new one), its signatures kept.
  const when = (v) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : null);
  for (const x of data.skillProposals ?? []) {
    const skill = x.skill == null ? null : skillIds.get(x.skill);
    if (x.skill != null && !skill) continue;
    await c.query(
      `insert into app.skill_proposals (tenant_id, project_id, skill, name, description, extends, body, files, note, base, status, reason, via, created, decided, signature, decided_signature)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, coalesce($14::timestamptz, now()), $15, $16, $17)`,
      [
        tenantId,
        uuid,
        skill,
        x.name,
        String(x.description ?? '').slice(0, 200),
        ['', 'review', 'card', 'wrap_up', 'release_notes'].includes(x.extends) ? x.extends : '',
        String(x.body ?? '').slice(0, 200_000),
        docsOf(x.files),
        String(x.note ?? '').slice(0, 2000),
        when(x.base),
        x.status,
        String(x.reason ?? '').slice(0, 2000),
        ['page', 'mcp', 'cli', 'owner'].includes(x.via) ? x.via : 'cli',
        when(x.created),
        x.status === 'proposed' ? null : (when(x.decided) ?? new Date().toISOString()),
        x.signature && typeof x.signature === 'object' ? JSON.stringify(x.signature) : null,
        x.decidedSignature && typeof x.decidedSignature === 'object' ? JSON.stringify(x.decidedSignature) : null,
      ],
    );
  }
  // Its entities under the ids they had, so that their versions and links still name them: an id
  // the files give twice is given anew. Then the links, to the entities that came with it.
  const entityIds = new Map();
  const fieldIds = new Map();
  const fieldNamed = new Map();
  const taken = new Set();
  const fresh = (id) => {
    const next = id && !taken.has(id) ? id : randomUUID();
    taken.add(next);
    return next;
  };
  for (const e of entities) {
    const id = fresh(e.id);
    await c.query('insert into app.entities (tenant_id, project_id, id, name, kind, line, body, created, updated) values ($1, $2, $3, $4, $5, $6, $7, $8, $9)', [
      tenantId,
      uuid,
      id,
      e.name,
      e.kind,
      e.line,
      e.body,
      e.created || stamp,
      e.updated || stamp,
    ]);
    if (e.id && !entityIds.has(e.id)) entityIds.set(e.id, id);
    e.imported = id;
    for (const [i, f] of e.fields.entries()) {
      const fieldId = fresh(f.id);
      await c.query('insert into app.entity_fields (tenant_id, project_id, id, entity, name, body, position) values ($1, $2, $3, $4, $5, $6, $7)', [
        tenantId,
        uuid,
        fieldId,
        id,
        f.name,
        f.text,
        i + 1,
      ]);
      // For the cards that carry it out: by the id the files gave it, or else by its name in its entity.
      if (f.id && !fieldIds.has(f.id)) fieldIds.set(f.id, fieldId);
      fieldNamed.set(`${id}\n${f.name.toLowerCase()}`, fieldId);
    }
  }
  for (const e of entities) {
    for (const [i, l] of e.links.entries()) {
      const to = entityIds.get(l.to);
      if (!to || to === e.imported) continue;
      await c.query(
        `insert into app.entity_links (tenant_id, project_id, id, from_entity, to_entity, label, note, position) values ($1, $2, $3, $4, $5, $6, $7, $8)
         on conflict do nothing`,
        [tenantId, uuid, fresh(l.id), e.imported, to, l.label, l.note, i + 1],
      );
    }
  }
  // Which of them each card and each ADR names (MI-87): an entity by the id the files gave it, or else by its name.
  const entityNamed = new Map(entities.map((e) => [e.name.toLowerCase(), e.imported]));
  const about = (refs) => [...new Set(refs.map((r) => entityIds.get(r.id) ?? entityNamed.get(r.name)).filter(Boolean))];
  for (const r of entityRefs.cards) {
    const ids = about(r.entities);
    if (!numbers.has(keyed(r.card)) || !ids.length) continue;
    await c.query(
      "insert into app.card_entities (tenant_id, project_id, card, entity, linked_by, via) select $1, $2, $3, e, $4, 'cli' from unnest($5::uuid[]) as e on conflict do nothing",
      [tenantId, uuid, keyed(r.card), ownerId, ids],
    );
    // The fields of them it carries out (MI-89): those of an entity it names, that came with it.
    const carried = [...new Set((r.fields ?? []).map((f) => fieldIds.get(f.id) ?? fieldNamed.get(`${entityIds.get(f.entity) ?? ''}\n${f.name}`)).filter(Boolean))];
    if (!carried.length) continue;
    await c.query(
      `insert into app.card_fields (tenant_id, project_id, card, entity, field, linked_by, via)
       select $1, $2, $3, f.entity, f.id, $4, 'cli' from app.entity_fields f
       where f.project_id = $2 and f.id = any ($5::uuid[]) and f.entity = any ($6::uuid[]) on conflict do nothing`,
      [tenantId, uuid, keyed(r.card), ownerId, carried, ids],
    );
  }
  for (const r of entityRefs.adrs) {
    const ids = about(r.entities);
    if (!imported.has(r.adr) || !ids.length) continue;
    await c.query(
      "insert into app.adr_entities (tenant_id, project_id, adr, entity, linked_by, via) select $1, $2, $3, e, $4, 'cli' from unnest($5::uuid[]) as e on conflict do nothing",
      [tenantId, uuid, r.adr, ownerId, ids],
    );
  }
  // Their versions as they were: Postgres adds the import's own only where it left an entity otherwise.
  const text = (value) => (typeof value === 'string' ? value : '');
  const entityState = (s) =>
    s && typeof s === 'object' && typeof s.name === 'string'
      ? {
          name: s.name,
          kind: text(s.kind),
          line: text(s.line),
          body: text(s.body),
          deleted: Boolean(s.deleted),
          fields: (Array.isArray(s.fields) ? s.fields : [])
            .filter((f) => f && UUID.test(f.id ?? '') && typeof f.name === 'string')
            .map((f) => ({ id: f.id.toLowerCase(), name: f.name, text: text(f.text) })),
          links: (Array.isArray(s.links) ? s.links : [])
            .filter((l) => l && UUID.test(l.id ?? '') && UUID.test(l.to ?? ''))
            .map((l) => ({ id: l.id.toLowerCase(), to: l.to.toLowerCase(), label: text(l.label), note: text(l.note) })),
        }
      : null;
  for (const h of entityHistory) {
    const entity = entityIds.get(String(h.entity).toLowerCase());
    if (!entity) continue;
    for (const v of h.versions) {
      const state = entityState(v?.state);
      if (!state) continue;
      await c.query(
        `insert into app.entity_revisions (tenant_id, project_id, entity, first_at, at, actor, via, state, signature)
         values ($1, $2, $3, coalesce($4::timestamptz, now()), coalesce($5::timestamptz, now()), $6, $7, $8, $9)`,
        [tenantId, uuid, entity, v.firstAt || null, v.at || null, await member(v.by), String(v.via || 'owner'), JSON.stringify(state), json(v.signature)],
      );
    }
  }
  if (env) await c.query('insert into app.vaults (tenant_id, project_id, env, updated) values ($1, $2, $3, $4)', [tenantId, uuid, JSON.stringify(env.env), env.updated]);
  for (const blob of blobs) await c.query('insert into app.vault_blobs (tenant_id, project_id, id, data) values ($1, $2, $3, $4)', [tenantId, uuid, blob.id, blob.data]);
}


/** A project's folder in an export's files (unzip): the paths under `root`/. */
export function zipSource(files, root) {
  const under = (p) => `${root}/${p ? `${p}/` : ''}`;
  return {
    isDir: (p) => [...files.keys()].some((name) => name.startsWith(under(p))),
    list: (p) => [...new Set([...files.keys()].filter((name) => name.startsWith(under(p))).map((name) => name.slice(under(p).length).split('/')[0]))],
    read: (p) => files.get(`${root}/${p}`) ?? null,
  };
}

// How much of an export the page takes (MI-41): the .zip, its files, and their size once unpacked.
export const IMPORT_LIMITS = { zip: 25 * 1024 * 1024, files: 20_000, bytes: 200 * 1024 * 1024, file: 20 * 1024 * 1024 };

/**
 * A project from its export's .zip (MI-41), into the request's workspace, on the page: the files
 * read with limits and checked as bin/import.mjs checks them, its id the export's unless `id` names
 * another, its name likewise. With `check`, what it would bring and whether its id is taken, and
 * nothing written. It runs as the owner, as bin/import.mjs does, so that every version and thread
 * keeps the signature it brings; the account's rights are checked first (an active member of the
 * workspace, not read only, and on Personal its admin), and Postgres keeps the plan's limits.
 */
export async function importExport(db, as, buffer, { id = '', name = '', check = false } = {}) {
  const files = unzip(buffer, IMPORT_LIMITS);
  const roots = new Set([...files.keys()].map((p) => p.split('/')[0]));
  if (roots.size !== 1 || [...files.keys()].some((p) => !p.includes('/'))) throw new HttpError(400, 'invalid_export', { why: 'one project’s folder' });
  const [root] = roots;
  const source = zipSource(files, root);
  if (!source.read('project.json')) throw new HttpError(400, 'invalid_export', { why: 'no project.json' });
  const wanted = String(id || root).toLowerCase();
  if (!PROJECT_ID.test(wanted)) throw new HttpError(400, 'invalid_project_id');
  let data;
  try {
    data = readProject(source, wanted);
  } catch (err) {
    throw new HttpError(400, 'invalid_export', { why: String(err.message).slice(0, 200) });
  }
  if (name) {
    const named = String(name).replace(/\s+/g, ' ').trim();
    if (!named || named.length > 80) throw new HttpError(400, 'invalid_name');
    data.project.name = named;
  }
  const live = data.cards.filter((card) => !card.deleted).length;
  return db
    .asOwner(async (c) => {
      const { rows } = await c.query(
        `select m.role, t.status, l.admin_makes_projects from app.tenant_members m join app.tenants t on t.id = m.tenant_id join app.plans l on l.id = t.plan
         where m.tenant_id = $1 and m.user_id = $2 and m.status = 'active'`,
        [as.tenantId, as.userId],
      );
      if (!rows.length) throw new HttpError(403, 'not_approved');
      if (rows[0].status === 'read_only') throw new HttpError(403, 'workspace_read_only');
      if (rows[0].admin_makes_projects && rows[0].role !== 'admin') throw new HttpError(402, 'plan_limit', { limit: 'admin_makes_projects', liftedBy: 'team' });
      const { rows: taken } = await c.query('select 1 from app.projects where tenant_id = $1 and slug = $2', [as.tenantId, wanted]);
      const summary = {
        id: wanted,
        name: data.project.name,
        prefix: data.project.prefix,
        taken: taken.length > 0,
        cards: live,
        deleted: data.cards.length - live,
        documents: data.docs.length,
        adrs: data.adrs.length,
        reviews: data.reviews.length,
        skills: data.skills.length,
        entities: data.entities.length,
        vault: Boolean(data.env),
        vaultFiles: data.blobs.length,
        notes: data.notes,
      };
      if (check) return summary;
      if (taken.length) throw new HttpError(409, 'project_exists', { id: wanted });
      await importProject(c, as.tenantId, as.userId, data);
      return summary;
    })
    .catch((err) => {
      throw dbError(err) ?? err;
    });
}
