// The board in Postgres: the operations and the answers the page knows from the local board
// it replaces, for a signed-in user of a tenant. Every call takes `as` ({ userId, tenantId,
// via, timeZone }); row-level security decides what that user sees, and the checks here say
// why something is refused.
import { randomBytes, randomUUID } from 'node:crypto';
import {
  addRepeat,
  agentAccessForFile,
  agentAccessInput,
  BLOB_ID,
  releaseNotesForFile,
  releaseNotesInput,
  memoryForFile,
  memoryInput,
  relatedForFile,
  relatedInput,
  reviewLinksForFile,
  reviewLinksInput,
  memoryAssistForFile,
  memoryAssistInput,
  LANGUAGE,
  languageInput,
  HttpError,
  KEY,
  MEMORY_FOLDER,
  PREFIX,
  PROJECT_ID,
  STATUSES,
  adrBody,
  adrNumber,
  adrProgress,
  adrTitle,
  adrGist,
  documentDescription,
  CURRENT_STATE,
  briefProblems,
  checkInProject,
  cardInput,
  columnsInput,
  defaultColumns,
  documentBody,
  documentName,
  folderName,
  envInput,
  findingStatus,
  findingsCardBodyOf,
  normalizeProject,
  now,
  oneLine,
  orderAtEnd,
  planColumnMoves,
  skillInput,
  repoName,
  reviewInput,
  reviewNumber,
  reviewState,
  slug,
  startedOn,
  statusesOf,
  tagsInput,
  today,
  overlapsOf,
  mentionsIn,
} from '../core/board.mjs';
import { diffCount } from '../core/diff.mjs';
import { entityStore, groupCarried } from './entities.mjs';
import { categoryStore } from './categories.mjs';
import { exportProject } from './export.mjs';
import { zip } from './zip.mjs';
import { SKILL_TEMPLATES } from '../core/skills.mjs';
import { KIND_MAX, queryWords, searchItems } from './search.mjs';
import { vectorText } from './embed.mjs';
import { sessionChanges } from './changes.mjs';
import { periodFigures } from './insights.mjs';
import { cardTrail, changeOut as trailChange, signedChanges } from './trail.mjs';

const ROLES = ['owner', 'editor', 'viewer'];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FILE_NAME_MAX = 200;
const SEALED_MAX = 5 * 1024 * 1024 + 4096;
const COMMENT_MAX = 20_000;
// An agent's hold on a card lasts this long without being renewed.
const CLAIM_HOURS = "interval '4 hours'";
// The cards one card may wait on.
const BLOCKERS_MAX = 20;

/** A project row as the page knows a project: project.json read leniently, plus its role. */
function projectFromRow(row) {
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
  const { problems, ...project } = normalizeProject(row.slug, raw);
  return { ...project, uuid: row.id, role: row.role ?? null };
}

/** The columns as project.json keeps them: none when they are the standard four in order. */
function columnsForFile(columns) {
  if (statusesOf({ columns }).join() === STATUSES.join()) return null;
  return columns.map((c) => (c.standard ? { id: c.id } : { id: c.id, label: c.label, ...(c.note ? { note: c.note } : {}) }));
}

/**
 * A change's signature as the page and agents see it: when, through what (page, mcp, cli), by
 * which account and credential, as the board knows them, and for an agent what it says it is
 * (migration 011). A change from before signatures knows only its account and channel
 * (`signed` false), and an old review the harness and model it gave.
 */
export function signedFrom({ at, via, signature, name = '', email = '', agent = null }) {
  const s = signature && typeof signature === 'object' ? signature : null;
  const when = at ? new Date(at) : null;
  return {
    at: when && !Number.isNaN(when.getTime()) ? when.toISOString() : String(at ?? ''),
    via: s?.via ?? via ?? '',
    user: s?.user ? { name: s.user.name ?? '', email: s.user.email ?? '' } : { name: name ?? '', email: email ?? '' },
    credential: s?.credential ?? null,
    agent: s?.agent ?? agent,
    signed: Boolean(s),
  };
}

/** An agent's advice as stored (with the signature of whoever gave it), as it is shown. */
function adviceOut(advice) {
  if (!advice) return null;
  const { signature, ...rest } = advice;
  return { ...rest, signed: signedFrom({ at: advice.at, via: advice.via, signature, name: advice.by }) };
}

/** A change's row (when, through what, by whom, its signature) as the queries give it. */
const changeOut = (change) => (change ? signedFrom({ at: change.at, via: change.via, signature: change.signature, name: change.name, email: change.email }) : null);

/** A claim as the page and agents read it: where it works only when it said (MI-109). */
const claimOut = ({ branch, worktree, ...q }) => ({ ...q, ...(branch ? { branch } : {}), ...(worktree ? { worktree } : {}) });

/** A card's latest pull request (MI-109): its number, link, branch, state, and draft and checks when they say something. */
const pullOut = ({ draft, checks, ...p }) => ({ ...p, ...(draft ? { draft: true } : {}), ...(checks ? { checks } : {}) });

/** The member a card in Waiting waits on (MI-72), as the page and agents read it. */
const waitingOut = (m) => ({ id: m.id, name: m.name || m.email, email: m.email });

// The member a card waits on, while still a member of its project: a card's row joins it so.
const WAITING_SQL = `(select json_build_object('id', u.id, 'name', u.name, 'email', u.email)
            from app.project_members m join app.users u on u.id = m.user_id
            where m.project_id = c.project_id and m.user_id = c.waiting_on)`;

function cardFromRow(row, project) {
  const card = {
    key: `${project.prefix}-${row.number}`,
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
    // The card it follows, when a repeating card made it.
    follows: row.follows ? `${project.prefix}-${row.follows}` : '',
    // What done means: the lines to tick, and who ticked each (via).
    criteria: row.criteria ?? [],
    // What it touches in its repository (MI-110): paths or globs.
    scope: row.scope ?? [],
    // Whom it waits on while in Waiting (ADR-4, MI-72): a member of the project.
    ...(row.waiting ? { waitingOn: waitingOut(row.waiting) } : {}),
    // Whether it concerns the reader (MI-73): it waits on them, its comments mention them, or they
    // made it; and a mention of them they have not seen since, which opening it marks seen.
    ...(row.waits_on_you || row.mentioned || row.made_by_you ? { concernsYou: true } : {}),
    ...(row.mentions_you ? { mentionsYou: true } : {}),
    body: row.body,
    extra: row.extra ?? {},
    links: row.links ?? 0,
    comments: row.comments ?? 0,
    ...(row.claim ? { claim: claimOut(row.claim) } : {}),
    ...(row.pull ? { pull: pullOut(row.pull) } : {}),
    // The ADRs it carries out.
    ...(row.adrs ? { adrs: row.adrs.map((a) => ({ key: `ADR-${a.number}`, number: a.number, title: a.title, status: a.status })) } : {}),
    // The entities it is about (MI-87), by name, and the fields of them it carries out (MI-89).
    ...(row.entities ? { entities: row.entities } : {}),
    ...(row.carries ? { carriesOut: groupCarried(row.carries) } : {}),
    // The reviews that looked at it, and the findings of reviews it was made for.
    ...(row.reviews ? { reviews: row.reviews.map((r) => ({ key: `CR-${r.number}`, number: r.number, title: r.title, untriaged: r.untriaged })) } : {}),
    ...(row.findings
      ? { findings: row.findings.map((f) => ({ ref: `CR-${f.review} #${f.number}`, review: f.review, number: f.number, title: f.title, severity: f.severity })) }
      : {}),
    // The harnesses and models that held it (claim_card), the latest last.
    ...(row.workers ? { workers: row.workers.map((w) => ({ ...w, last: new Date(w.last).toISOString() })) } : {}),
    // The cards it waits on, done or not, and the cards that wait on it.
    ...(row.blocked_by ? { blockedBy: row.blocked_by.map((b) => ({ key: `${project.prefix}-${b.number}`, title: b.title, status: b.status })) } : {}),
    ...(row.blocks ? { blocks: row.blocks.map((n) => `${project.prefix}-${n}`) } : {}),
    // Who changed it last, and how.
    ...(row.last_change ? { signed: changeOut(row.last_change) } : {}),
    problems: [],
  };
  const statuses = statusesOf(project);
  if (!statuses.includes(card.status)) {
    card.problems.push(`Unknown status "${card.status}": shown in To do.`);
    card.status = 'todo';
  }
  return checkInProject(card, project);
}

// A held card with no scope is one no overlap can warn of (MI-168): the claim says so, never refuses.
const NO_SCOPE = 'This card has no scope: set it (update_card, its paths or globs) so that sessions that touch the same files are warned.';
const PROPOSED_HINT = 'Proposed is for people to sort: they take a card into To do on the page, or set it aside. An agent leaves it there.';
// What an agent is told when it ticks a line of a card nobody accepted yet (MI-83).
const PROPOSED_TICK_HINT =
  'A card in Proposed takes no ticks from an agent: ask the person you work with to Accept it on the page, and work on it once it is in To do.';

/** The card's number, when the key is one of this project's. */
function cardNumber(project, key) {
  if (!KEY.test(key ?? '') || !key.startsWith(`${project.prefix}-`)) throw new HttpError(404, 'card_not_found');
  return Number(key.slice(project.prefix.length + 1));
}

const canWrite = (project) => project.role === 'owner' || project.role === 'editor';
function needWrite(project) {
  if (!canWrite(project)) throw new HttpError(403, 'read_only');
}
function needOwner(project) {
  if (project.role !== 'owner') throw new HttpError(403, 'owner_only');
}
/**
 * The project's owner, on the page: who decides on an ADR. Said here so that the answer
 * says why; the database's triggers refuse it again (app.decides).
 */
function needDecider(project, as) {
  if (project.role !== 'owner' || as.via !== 'page') {
    throw new HttpError(403, 'owner_on_page', { hint: 'The project’s owner decides on the board’s page; advise_adr leaves your advice there.' });
  }
}
const viaOf = (as) => (['page', 'mcp', 'cli'].includes(as.via) ? as.via : 'cli');
// An agent's change, through MCP or with a token on the API (MI-165, CR-6 #1): the board's rules
// for agents hold for both, the Proposed column, open criteria, blockers and Current state's limits.
const byAgent = (as) => as.via === 'mcp' || as.via === 'cli';

/** A skill as the page and agents know it; with `full`, its steps too. */
function skillFromRow(row, full = false) {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    extends: row.extends,
    enabled: row.enabled,
    files: row.files ?? [],
    ...(row.changed_files?.length ? { changedFiles: row.changed_files } : {}),
    created: row.created.toISOString(),
    updated: row.updated.toISOString(),
    ...(full ? { body: row.body } : {}),
    // Who saved it last, and how.
    signed: signedFrom({ at: row.updated, via: row.signature?.via ?? 'page', signature: row.signature, name: row.by_name ?? '' }),
  };
}

/** An account's skill template (migrations 024 and 062), steps and all. */
function templateFromRow(row) {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    extends: row.extends,
    body: row.body,
    created: row.created.toISOString(),
    updated: row.updated.toISOString(),
  };
}

/** Another model's word on a finding (migration 021): it agrees, found it too, or disagrees and why. */
function opinionFromRow(o) {
  return {
    harness: o.harness,
    model: o.model,
    verdict: o.verdict,
    foundToo: o.found_too,
    reason: o.reason,
    by: o.by_name ?? '',
    at: o.at.toISOString(),
    signed: signedFrom({ at: o.at, via: o.via, signature: o.signature, name: o.by_name ?? '' }),
    // The owner set it aside: it is not about this finding (migration 022).
    dismissed: o.dismissed_at ? { at: o.dismissed_at.toISOString(), by: o.dismissed_by_name ?? '' } : null,
  };
}

/**
 * A link of the same findings (migration 037), as a finding shows it: from the earlier finding,
 * the review that found it too (`foundToo`); from the later one, the finding it is the same as
 * (`sameAs`), with where that one stands.
 */
function foundTooFromRow(l) {
  return {
    id: Number(l.id),
    model: l.model,
    ...(l.by_review ? { by: `CR-${l.by_review} #${l.by_finding}`, review: l.by_review, finding: l.by_finding } : {}),
    ...(l.score !== null ? { score: Math.round(l.score * 100) / 100 } : {}),
    via: l.via,
    at: l.at.toISOString(),
  };
}
function sameAsFromRow(l, project) {
  const card = l.earlier_card ? `${project.prefix}-${l.earlier_card}` : null;
  return {
    id: Number(l.id),
    ref: `CR-${l.review} #${l.finding}`,
    review: l.review,
    finding: l.finding,
    title: l.earlier_title,
    state: l.earlier_state,
    status: findingStatus({ state: l.earlier_state, cardStatus: l.earlier_card_status, cardDeleted: l.earlier_card_deleted }),
    ...(l.earlier_state === 'rejected' ? { reason: l.earlier_reason } : {}),
    ...(card ? { card, cardStatus: l.earlier_card_deleted ? 'deleted' : (l.earlier_card_status ?? '') } : {}),
    score: Math.round(l.score * 100) / 100,
    at: l.at.toISOString(),
  };
}

/** A review finding as the page and agents know it, with where it stands and what other models said of it. */
function findingFromRow(f, project, opinions = [], links = []) {
  const card = f.card ? `${project.prefix}-${f.card}` : null;
  return {
    ref: `CR-${f.review} #${f.number}`,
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
    status: findingStatus({ state: f.state, cardStatus: f.card_status, cardDeleted: f.card_deleted }),
    reason: f.reason,
    card,
    ...(card ? { cardTitle: f.card_title ?? '', cardStatus: f.card_deleted ? 'deleted' : (f.card_status ?? ''), cardDone: f.card_done ?? '' } : {}),
    triagedBy: f.triaged_by_name ?? '',
    triaged: f.triaged_at ? f.triaged_at.toISOString() : '',
    advice: adviceOut(f.advice),
    opinions: opinions.filter((o) => o.finding === f.number).map(opinionFromRow),
    // The reviews that found it too, on their own (migration 037), and the earlier finding it is the same as.
    foundToo: links.filter((l) => l.review === f.review && l.finding === f.number).map(foundTooFromRow),
    sameAs: links.filter((l) => l.by_review === f.review && l.by_finding === f.number).map((l) => sameAsFromRow(l, project)),
  };
}

/** A review: what it looked at, who made it, how its findings stand, and with `full` the findings themselves. */
function reviewFromRow(row, project, findings, full, opinions = [], links = []) {
  const shown = findings.map((f) => findingFromRow(f, project, opinions, links));
  return {
    key: `CR-${row.number}`,
    number: row.number,
    title: row.title,
    repo: row.repo,
    pr: row.pr,
    branch: row.branch,
    commit: row.commit_sha,
    harness: row.harness,
    model: row.model,
    createdBy: row.created_by_name ?? '',
    via: row.via,
    created: row.created.toISOString(),
    // Who recorded it; a review from before signatures has the harness and model it gave.
    signed: signedFrom({
      at: row.created,
      via: row.via,
      signature: row.signature,
      name: row.created_by_name ?? '',
      agent: row.via === 'mcp' ? { harness: row.harness, model: row.model } : null,
    }),
    cards: row.cards.map((k) => ({ key: `${project.prefix}-${k.number}`, title: k.title, status: k.status, ...(k.deleted ? { deleted: true } : {}) })),
    ...reviewState(shown.map((f) => f.status)),
    // The cards it looked at that its own model had worked on: a review by another model sees more.
    sameModel: row.same_model.sort((a, b) => a - b).map((n) => `${project.prefix}-${n}`),
    // Findings an agent suggested a triage for.
    advised: shown.filter((f) => f.state === 'untriaged' && f.advice).length,
    // Findings to triage that other models weighed.
    weighed: shown.filter((f) => f.state === 'untriaged' && (f.opinions.some((o) => !o.dismissed) || f.foundToo.length || f.sameAs.length)).length,
    // When Mem-Island weighed its findings against the earlier ones (migration 037): null while it did not.
    linkedAt: row.linked_at ? row.linked_at.toISOString() : null,
    ...(full ? { summary: row.summary, findings: shown } : {}),
  };
}

/** Card keys, as the page and agents send them: at most 100, each once. */
function keysInput(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > 100 || !value.every((k) => typeof k === 'string')) throw new HttpError(400, 'invalid_cards');
  return [...new Set(value.map((k) => k.trim().toUpperCase()))];
}

/** The new cards an ADR is proposed with (MI-98): each its title, and its body and criteria if given, all in `group`. */
function newCardsInput(value, group) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > 20) throw new HttpError(400, 'invalid_new_cards');
  return value.map((card) => {
    if (!card || typeof card !== 'object' || Array.isArray(card)) throw new HttpError(400, 'invalid_new_cards');
    const out = { title: card.title, group };
    for (const field of ['body', 'criteria']) if (field in card) out[field] = card[field];
    return out;
  });
}

/** An ADR as the page and agents know it: its decision, its cards and how far they carry it out. */
function adrFromRow(row, project) {
  const cards = row.cards.map((k) => ({ key: `${project.prefix}-${k.number}`, title: k.title, status: k.status, ...(k.deleted ? { deleted: true } : {}) }));
  const replacements = row.replacements.map((b) => ({ key: `ADR-${b.number}`, number: b.number, title: b.title, status: b.status }));
  return {
    key: `ADR-${row.number}`,
    number: row.number,
    title: row.title,
    status: row.status,
    // The rule it states, in a sentence (ADR-28, MI-149); '' for a decision from before it.
    gist: row.gist,
    ...adrProgress({ status: row.status, noCards: row.no_cards }, cards),
    noCards: row.no_cards,
    // The owner keeps it always in the project's memory (migration 025): it counts while accepted.
    inMemory: row.in_memory,
    supersedes: row.supersedes,
    // The ADRs that would take its place (proposed), or took it (accepted).
    replacements,
    supersededBy: replacements.find((b) => b.status === 'accepted')?.number ?? null,
    reason: row.reason,
    advice: adviceOut(row.advice),
    created: row.created,
    updated: row.updated,
    // Who changed it last, and how.
    signed: changeOut(row.last_change),
    decided: row.decided_at ? row.decided_at.toISOString() : '',
    decidedBy: row.decided_by ?? '',
    // Its text changed after the owner decided.
    edited: row.status !== 'proposed' && row.edited,
    versions: row.versions,
    cards,
    // The entities it is about (MI-87), by name.
    entities: row.entities ?? [],
    ...(row.body !== undefined ? { body: row.body } : {}),
  };
}

function emailInput(value) {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!EMAIL.test(email) || email.length > 254) throw new HttpError(400, 'invalid_email');
  return email;
}

function fileNameInput(value) {
  const name = typeof value === 'string' ? value.trim() : '';
  if (!name || name.length > FILE_NAME_MAX || name === '.' || name === '..' || /[/\\\u0000-\u001f]/.test(name)) {
    throw new HttpError(400, 'invalid_file_name');
  }
  return name;
}

/** Postgres' refusals as the API's; `as` is whom the transaction ran as (cloud/db.mjs). */
export function dbError(err, as = null) {
  if (err instanceof HttpError) return err;
  if (err?.code === '42501') return new HttpError(403, 'forbidden');
  // A read-only transaction: a read-only token's, or else its workspace's (MI-28).
  if (err?.code === '25006') return new HttpError(403, as && !as.readOnly ? 'workspace_read_only' : 'read_only_token');
  // app.plan_guard: over the workspace's plan; Team lifts it (MI-28).
  if (err?.code === 'KB402') return new HttpError(402, 'plan_limit', { limit: err.detail, ...(Number(err.hint) ? { most: Number(err.hint) } : {}), liftedBy: 'team' });
  if (err?.code === '23505') return new HttpError(409, 'conflict');
  if (err?.code === '22P02' || err?.code === '23514') return new HttpError(400, 'invalid_input');
  // app.cards_done_guard: a review of the card has findings to triage.
  if (err?.code === 'KB409') return new HttpError(409, 'findings_untriaged');
  // app.sign: an agent's change without its signature.
  if (err?.code === 'KB428') return new HttpError(400, 'agent_required');
  // app.card_blockers_no_cycle: a card would wait, through others, on itself.
  if (err?.code === 'KB422') return new HttpError(409, 'blocker_cycle');
  // app.cards_waiting_on: a card in Waiting waits on a member of its project, or nobody (MI-72).
  if (err?.code === 'KB416') return new HttpError(409, 'not_a_member');
  // app.finding_opinions_guard: a finding triaged already, or weighed by its own review's model.
  if (err?.code === 'KB411') return new HttpError(409, 'finding_triaged');
  if (err?.code === 'KB412') return new HttpError(409, 'same_model');
  if (err?.code === 'KB413') return new HttpError(409, 'opinion_dismissed');
  // app.memory_folder_guard: Memory keeps its name and stays, and no other folder takes it.
  if (err?.code === 'KB414') return new HttpError(409, 'memory_folder');
  // app.adr_categories_tree: a category under itself, or deeper than the tree goes (MI-93).
  if (err?.code === 'KB415') return new HttpError(409, 'category_depth');
  return null;
}

// The items nearest a question in meaning the search weighs (MI-23).
const NEAR_MAX = 30;

/** The board on Postgres; `embedder` (cloud/embed.mjs) adds the search by meaning where a project has it on. */
export function createCloudStore(db, { embedder = null, log = () => {} } = {}) {
  const run = (as, work) =>
    db.asUser(as, work).catch((err) => {
      throw dbError(err, as) ?? err;
    });

  async function projectBySlug(c, id) {
    if (!PROJECT_ID.test(id ?? '')) throw new HttpError(404, 'project_not_found');
    const { rows } = await c.query(
      'select p.*, app.project_role(p.id) as role from app.projects p where p.tenant_id = app.tid() and p.slug = $1',
      [id],
    );
    if (!rows.length) throw new HttpError(404, 'project_not_found');
    return projectFromRow(rows[0]);
  }

  /**
   * The first hour's steps (MI-46), from what the board knows: an agent called MCP on the project,
   * init ran (agents_md) or a repository is linked, Current state was written after the project
   * was made, an agent took a card; and whether its owners closed the checklist.
   */
  async function startOf(c, project) {
    const { rows } = await c.query(
      `select
         exists(select 1 from app.mcp_calls where project_id = $1) as agent,
         exists(select 1 from app.mcp_calls where project_id = $1 and tool = 'agents_md') as init,
         exists(select 1 from app.project_repos where project_id = $1) as repository,
         exists(select 1 from app.documents d join app.document_folders f on f.project_id = d.project_id and f.id = d.folder
                where d.project_id = $1 and d.deleted_at is null and lower(f.name) = 'memory' and lower(d.name) = 'current state'
                  and d.updated > d.created) as current_state,
         exists(select 1 from app.card_workers where project_id = $1) as claimed,
         (select get_started ? 'closed' from app.projects where id = $1) as closed`,
      [project.uuid],
    );
    const r = rows[0];
    return { agent: r.agent, repository: r.init || r.repository, init: r.init, linked: r.repository, currentState: r.current_state, claimed: r.claimed, closed: Boolean(r.closed) };
  }

  async function liveCards(c, project) {
    const { rows } = await c.query(
      `select c.*,
         (select count(*)::int from app.card_links l where l.project_id = c.project_id and l.number = c.number) as links,
         (select count(*)::int from app.card_comments k where k.project_id = c.project_id and k.number = c.number and k.deleted_at is null) as comments,
         (select json_build_object('holder', q.holder, 'note', q.note, 'at', q.at, 'by', coalesce(nullif(u.name, ''), u.email),
                 'branch', q.branch, 'worktree', q.worktree,
                 -- The machine and hooks of the session's latest call (MI-120), where its hooks said them.
                 'machine', (select coalesce(nullif(m.machine_name, ''), left(m.machine, 8)) from app.mcp_calls m
                    where m.project_id = q.project_id and m.session = q.holder and m.machine <> '' order by m.at desc limit 1),
                 'hooks', (select m.hooks from app.mcp_calls m
                    where m.project_id = q.project_id and m.session = q.holder and m.hooks <> '' order by m.at desc limit 1))
            from app.card_claims q left join app.users u on u.id = q.claimed_by
            where q.project_id = c.project_id and q.number = c.number and q.at > now() - ${CLAIM_HOURS}) as claim,
         ${WAITING_SQL} as waiting,
         c.waiting_on = app.uid() as waits_on_you,
         exists(select 1 from app.comment_mentions x
            join app.card_comments k on k.project_id = x.project_id and k.id = x.comment and k.deleted_at is null
            where x.project_id = c.project_id and x.card = c.number and x.member = app.uid()) as mentioned,
         coalesce((select bool_or(x.seen_at is null) from app.comment_mentions x
            join app.card_comments k on k.project_id = x.project_id and k.id = x.comment and k.deleted_at is null
            where x.project_id = c.project_id and x.card = c.number and x.member = app.uid()), false) as mentions_you,
         (select v.actor = app.uid() from app.card_revisions v
            where v.project_id = c.project_id and v.number = c.number order by v.id limit 1) as made_by_you,
         -- Its latest pull request on GitHub (MI-109), with its state and checks.
         (select json_build_object('repo', l.repo, 'ref', l.ref, 'url', l.url, 'branch', l.branch, 'state', l.state, 'draft', l.draft, 'checks', l.checks)
            from app.card_links l where l.project_id = c.project_id and l.number = c.number and l.kind = 'pull'
            order by (l.state = 'open') desc, l.at desc limit 1) as pull,
         (select json_agg(json_build_object('number', a.number, 'title', a.title, 'status', a.status) order by a.number)
            from app.adr_cards x join app.adrs a on a.project_id = x.project_id and a.number = x.adr
            where x.project_id = c.project_id and x.card = c.number and a.deleted_at is null) as adrs,
         (select json_agg(json_build_object('id', e.id, 'name', e.name, 'kind', e.kind, 'line', e.line) order by lower(e.name), e.id)
            from app.card_entities x join app.entities e on e.project_id = x.project_id and e.id = x.entity
            where x.project_id = c.project_id and x.card = c.number and e.deleted_at is null) as entities,
         (select json_agg(json_build_object('entity', e.id, 'name', e.name, 'field', f.id, 'field_name', f.name) order by lower(e.name), e.id, f.position, f.created_at, f.id)
            from app.card_fields x join app.entities e on e.project_id = x.project_id and e.id = x.entity and e.deleted_at is null
              join app.entity_fields f on f.project_id = x.project_id and f.id = x.field
            where x.project_id = c.project_id and x.card = c.number) as carries,
         (select json_agg(json_build_object('number', r.number, 'title', r.title, 'untriaged',
                   (select count(*) from app.review_findings f where f.project_id = r.project_id and f.review = r.number and f.state = 'untriaged'))
                   order by r.number)
            from app.review_cards x join app.reviews r on r.project_id = x.project_id and r.number = x.review
            where x.project_id = c.project_id and x.card = c.number and r.deleted_at is null) as reviews,
         (select json_agg(json_build_object('review', f.review, 'number', f.number, 'title', f.title, 'severity', f.severity) order by f.review, f.number)
            from app.review_findings f join app.reviews r on r.project_id = f.project_id and r.number = f.review
            where f.project_id = c.project_id and f.card = c.number and r.deleted_at is null) as findings,
         (select json_agg(json_build_object('harness', w.harness, 'model', w.model, 'holder', w.holder, 'last', w.last_at) order by w.last_at)
            from app.card_workers w where w.project_id = c.project_id and w.card = c.number) as workers,
         (select json_agg(json_build_object('number', x.number, 'title', x.title, 'status', x.status) order by x.number)
            from app.card_blockers b join app.cards x on x.project_id = b.project_id and x.number = b.blocker
            where b.project_id = c.project_id and b.card = c.number and x.deleted_at is null) as blocked_by,
         (select json_agg(b.card order by b.card)
            from app.card_blockers b join app.cards x on x.project_id = b.project_id and x.number = b.card
            where b.project_id = c.project_id and b.blocker = c.number and x.deleted_at is null) as blocks,
         (select json_build_object('at', v.at, 'via', v.via, 'signature', v.signature, 'name', u.name, 'email', u.email)
            from app.card_revisions v left join app.users u on u.id = v.actor
            where v.project_id = c.project_id and v.number = c.number order by v.id desc limit 1) as last_change
       from app.cards c where c.project_id = $1 and c.deleted_at is null`,
      [project.uuid],
    );
    return rows.map((row) => cardFromRow(row, project));
  }

  /**
   * Criteria as they are saved: a line ticked now says who ticked it (`via`), one ticked before
   * keeps who did, one not ticked says nobody.
   */
  function ticked(before, after, via) {
    return after.map((c) => {
      if (!c.done) return { text: c.text, done: false };
      const was = before.find((b) => b.text === c.text && b.done);
      return { text: c.text, done: true, via: was?.via ?? via ?? 'page' };
    });
  }

  /** The keys of the cards a card waits on that are not done (none deleted). */
  async function waitsOn(c, project, number) {
    const { rows } = await c.query(
      `select x.number from app.card_blockers b join app.cards x on x.project_id = b.project_id and x.number = b.blocker
       where b.project_id = $1 and b.card = $2 and x.deleted_at is null and x.status <> 'done' order by x.number`,
      [project.uuid, number],
    );
    return rows.map((r) => `${project.prefix}-${r.number}`);
  }

  /**
   * The member of the project a card is to wait on (MI-72), from the page's id or an agent's
   * email or name; null for nobody. Anyone else is refused, as Postgres refuses them (KB416).
   */
  async function memberOf(c, project, who) {
    if (who === null || who === undefined || who === '') return null;
    if (typeof who !== 'string' || who.length > 320) throw new HttpError(400, 'invalid_waiting_on');
    const wanted = who.trim();
    const { rows } = await c.query(
      `select u.id, u.name, u.email from app.project_members m join app.users u on u.id = m.user_id where m.project_id = $1
       order by lower(u.email)`,
      [project.uuid],
    );
    const fold = (x) => (x ?? '').trim().toLowerCase();
    const exact = rows.filter((r) => r.id === wanted || fold(r.email) === fold(wanted));
    const found = exact.length ? exact : rows.filter((r) => r.name && fold(r.name) === fold(wanted));
    if (found.length > 1) throw new HttpError(409, 'ambiguous_member', { members: found.map((r) => r.email) });
    if (!found.length) throw new HttpError(409, 'not_a_member', { members: rows.map((r) => (r.name ? `${r.name} <${r.email}>` : r.email)) });
    return found[0].id;
  }

  /** Whom the card waits on now, as its row joins it (WAITING_SQL). */
  async function waitingRow(c, project, number) {
    const { rows } = await c.query(`select ${WAITING_SQL} as waiting from app.cards c where c.project_id = $1 and c.number = $2`, [project.uuid, number]);
    return rows[0]?.waiting ?? null;
  }

  /** The live card of that key, or 404. */
  async function liveCardNumber(c, project, key) {
    const number = cardNumber(project, key);
    const { rows } = await c.query('select 1 from app.cards where project_id = $1 and number = $2 and deleted_at is null', [project.uuid, number]);
    if (!rows.length) throw new HttpError(404, 'card_not_found');
    return number;
  }

  const commentFromRow = (r) => ({
    id: r.id,
    author: r.author_name || r.author_email || '',
    you: r.you,
    agent: r.via === 'mcp',
    via: r.via,
    at: r.created.toISOString(),
    body: r.body,
    signed: signedFrom({ at: r.created, via: r.via, signature: r.signature, name: r.author_name, email: r.author_email }),
  });

  const linkFromRow = (r) => ({
    kind: r.kind,
    repo: r.repo,
    ref: r.ref,
    title: r.title,
    url: r.url,
    author: r.author,
    branch: r.branch,
    ...(r.state ? { state: r.state } : {}),
    ...(r.draft ? { draft: true } : {}),
    ...(r.checks ? { checks: r.checks } : {}),
    // When it reached the default branch, or the pull request was merged (MI-166).
    ...(r.merged_at ? { merged: r.merged_at.toISOString() } : {}),
    at: r.at.toISOString(),
  });

  /**
   * A document as the page and agents know it, with who changed it last when that is known, and
   * for a summary in the memory its source (migration 028).
   */
  /** An advice of the memory's assistant as the page and agents read it. */
  const adviceOut = (r) => ({ id: Number(r.id), kind: r.kind, source: r.source, score: Number(r.score), model: r.model, at: r.at.toISOString() });

  const documentOut = ({ signature, summary_of: summaryOf, ...doc }) => ({
    ...doc,
    ...(summaryOf ? { summaryOf } : {}),
    ...(signature ? { signed: signedFrom({ at: doc.updated, via: signature.via, signature }) } : {}),
  });

  /**
   * A change of the memory (migrations 029 and 034): what it did to the document (added it to the memory,
   * changed or renamed it there, or took it out), how it was and became (their text with `text`),
   * how many lines it added and removed, who made it, and whether it can be undone: not once
   * undone, nor once the document changed since.
   */
  function memoryChangeOut(r, { text = false } = {}) {
    const state = (s, inMemory) => (s ? { name: s.name, inMemory, ...(s.deleted ? { deleted: true } : {}), ...(text ? { body: s.body } : {}) } : null);
    const kind = !r.was_in ? 'added' : !r.became_in ? 'removed' : r.was.body === r.became.body ? 'renamed' : 'changed';
    const current = revisionCurrent(r);
    return {
      id: Number(r.id),
      document: r.document,
      kind,
      name: (r.became_in || !r.was ? r.became : r.was).name,
      firstAt: r.first_at.toISOString(),
      at: r.at.toISOString(),
      was: state(r.was, r.was_in),
      became: state(r.became, r.became_in),
      lines: diffCount(r.was_in ? r.was.body : '', r.became_in ? r.became.body : ''),
      ...(r.undoes ? { undoes: Number(r.undoes) } : {}),
      ...(r.undone ? { undone: true } : {}),
      ...(r.yours ? { yours: true } : {}),
      current,
      signed: signedFrom({ at: r.at, via: r.via, signature: r.signature }),
    };
  }

  /**
   * A version of a document (migration 034): the revision that made it, what it did (created,
   * changed, renamed, moved, deleted or restored it), its name then, how many lines it added and
   * removed, who made it, and whether the document is as it left it; with `text`, the document as
   * it was and became, whole.
   */
  function versionOut(r, { text = false } = {}) {
    const state = (s) =>
      s ? { name: s.name, ...(s.description ? { description: s.description } : {}), folder: s.folder ?? null, ...(s.deleted ? { deleted: true } : {}), ...(text ? { body: s.body } : {}) } : null;
    const { was, became } = r;
    const kind = !was
      ? 'created'
      : became.deleted && !was.deleted
        ? 'deleted'
        : was.deleted && !became.deleted
          ? 'restored'
          : was.body !== became.body
            ? 'changed'
            : was.name !== became.name
              ? 'renamed'
              : (was.folder ?? null) !== (became.folder ?? null)
                ? 'moved'
                : 'changed';
    return {
      id: Number(r.id),
      document: r.document,
      kind,
      name: became.name,
      firstAt: r.first_at.toISOString(),
      at: r.at.toISOString(),
      was: state(was),
      became: state(became),
      lines: diffCount(was?.body ?? '', became.body),
      ...(r.undoes ? { undoes: Number(r.undoes) } : {}),
      current: revisionCurrent(r),
      signed: signedFrom({ at: r.at, via: r.via, signature: r.signature }),
    };
  }

  // What a card's version may change, as cardVersionOut names it.
  const CARD_FIELDS = ['title', 'status', 'tag', 'group', 'due', 'repeat', 'criteria', 'scope', 'waitingOn', 'body', 'entities', 'deleted'];

  /**
   * A version of a card: the card as it became, the one before it (`was`), and what changed. It
   * keeps its entities by their ids (055_entity_refs.sql): `names` gives each its name as it is now.
   */
  function cardVersionOut(r, names = new Map()) {
    const pick = (card) =>
      card && Object.fromEntries(CARD_FIELDS.map((f) => [f, f === 'deleted' ? Boolean(card.deleted) : f === 'entities' || f === 'scope' ? (Array.isArray(card[f]) ? card[f] : []) : (card[f] ?? null)]));
    const card = pick(r.card);
    const was = pick(r.was);
    const named = (state) => state && { ...state, entities: state.entities.map((id) => ({ id, name: names.get(id) ?? '' })) };
    return {
      id: Number(r.id),
      at: r.at.toISOString(),
      by: r.name || r.email || '',
      via: r.via,
      card: named(card),
      was: named(was),
      changed: was ? CARD_FIELDS.filter((f) => JSON.stringify(was[f]) !== JSON.stringify(card[f])) : [],
      lines: diffCount(was?.body ?? '', card.body ?? ''),
      signed: signedFrom({ at: r.at, via: r.via, signature: r.signature, name: r.name, email: r.email }),
    };
  }

  /** Whether the document is still as the revision left it. */
  // A version from before descriptions were kept (070) says nothing of the description: it matches any.
  const sameDescription = (now, state) => !state || !('description' in state) || (now ?? '') === (state.description ?? '');
  const revisionCurrent = (r) =>
    r.now_name === r.became.name &&
    r.now_body === r.became.body &&
    (r.now_folder ?? null) === (r.became.folder ?? null) &&
    r.now_deleted === Boolean(r.became.deleted) &&
    sameDescription(r.now_description, r.became);

  // How many revisions a page of them holds: the Memory page's Changes, a document's Versions.
  const REVISIONS_PAGE = 50;

  /**
   * A project's revisions of its documents (migration 034), the latest first: with `memory`, only
   * those that changed what the memory holds (the Memory page's Changes); with `document`, only
   * its own; with `id`, that one; with `before` (a revision's id), those after it in this order.
   * `limit` + 1 are read, so that the caller knows whether there are more.
   */
  async function revisionRows(c, project, { memory = false, document = null, id = null, before = null, limit = REVISIONS_PAGE } = {}) {
    const where = ['m.project_id = $1'];
    const values = [project.uuid];
    const add = (sql, value) => {
      values.push(value);
      where.push(sql.replace('?', `$${values.length}`));
    };
    if (memory) where.push('app.memory_changed(m.was, m.was_in, m.became, m.became_in)');
    if (document) add('m.document = ?', document);
    if (id) add('m.id = ?', id);
    if (before) add('(m.at, m.id) < (select b.at, b.id from app.document_revisions b where b.project_id = $1 and b.id = ?)', before);
    values.push(limit + 1);
    const { rows } = await c.query(
      `select m.id, m.document, m.first_at, m.at, m.via, m.was, m.was_in, m.became, m.became_in, m.undoes, m.signature,
         m.actor = app.uid() and m.via = 'page' as yours,
         exists (select 1 from app.document_revisions u where u.undoes = m.id) as undone,
         d.name as now_name, d.description as now_description, d.body as now_body, d.folder as now_folder, d.deleted_at is not null as now_deleted
       from app.document_revisions m join app.documents d on d.project_id = m.project_id and d.id = m.document
       where ${where.join(' and ')} order by m.at desc, m.id desc limit $${values.length}`,
      values,
    );
    return rows;
  }

  /** A page of revisions as revisionRows read it: those asked for, and whether there are more. */
  const revisionPage = (rows, limit = REVISIONS_PAGE) => ({ rows: rows.slice(0, limit), more: rows.length > limit });

  /** A revision's id from the API: a positive whole number, else not found (`code`). */
  function revisionNumber(n, code) {
    const number = Number(n);
    if (!Number.isSafeInteger(number) || number < 1) throw new HttpError(404, code);
    return number;
  }

  /** The project's documents, without their text: the page's list of Files. */
  async function listDocuments(c, project) {
    const { rows } = await c.query(
      `select id, name, description, folder, created, updated, octet_length(body) as size, signature, summary_of from app.documents
       where project_id = $1 and deleted_at is null order by lower(name)`,
      [project.uuid],
    );
    const advice = await documentAdvice(c, project);
    return rows.map((r) => ({ ...documentOut(r), ...(advice.has(r.id) ? { advice: advice.get(r.id) } : {}) }));
  }

  /**
   * The `max` embeddings of a project nearest `q` ({ kind, ref, score }, the nearest first), where its
   * owners turned the search by meaning on (`meaning` of the memory's assistant); null where it is off,
   * without the gateway, in a read-only workspace (MI-28: Mem-Island asks no model for it), or when it fails.
   */
  async function nearest(as, project, q, max) {
    if (!embedder || !project.memoryAssist?.meaning?.on || as.workspaceReadOnly) return null;
    try {
      const vector = await embedder.query(q, { tenant: as.tenantId });
      return await run(as, async (c) =>
        (
          await c.query(
            `select kind, ref, 1 - (embedding <=> $2::vector) as score from app.embeddings
             where project_id = $1 and model = $3 order by embedding <=> $2::vector limit $4`,
            [project.uuid, vectorText(vector), embedder.model, max],
          )
        ).rows,
      );
    } catch (err) {
      log(`search by meaning in ${project.id}: ${err.code ?? ''} ${err.message}`);
      return null;
    }
  }

  /**
   * The search by meaning (MI-23, `meaning` of the memory's assistant), where the project's owners
   * turned it on: the cards, documents, ADRs and entities nearest the question by their embeddings, past the
   * project's threshold, after those its words found (marked byMeaning, with how near). Only what
   * `kinds` holds (the search's own, with what the caller keeps out); without the gateway, or when
   * it fails, the words stand alone.
   */
  async function nearInMeaning(as, project, q, kinds, groups, limit) {
    const meaning = project.memoryAssist?.meaning;
    const near = await nearest(as, project, q, NEAR_MAX);
    if (!near) return;
    // An embedding's kind and ref, as the search's kinds name their items.
    const where = {
      card: ['cards', (ref) => (item) => item.key === `${project.prefix}-${ref}`],
      document: ['documents', (ref) => (item) => item.out.id === ref],
      adr: ['decisions', (ref) => (item) => item.key === `ADR-${ref}`],
      entity: ['entities', (ref) => (item) => item.out.id === ref],
    };
    for (const { kind, ref, score } of near) {
      if (score < meaning.threshold || !where[kind]) continue;
      const [group, is] = where[kind];
      const item = (kinds[group] ?? []).find(is(ref));
      if (!item) continue;
      const found = (groups[group] ??= { total: 0, items: [] });
      if (found.items.some((x) => (x.key ?? x.id) === (item.out.key ?? item.out.id))) continue;
      found.total += 1;
      if (found.items.length < limit) found.items.push({ ...item.out, byMeaning: true, score: Math.round(score * 100) / 100 });
    }
  }

  /** What the memory's assistant says, open, of each Memory document (MI-23): document id → [advice]. */
  async function documentAdvice(c, project) {
    const { rows } = await c.query(
      `select id, kind, document, source, score, model, at from app.memory_advice
       where project_id = $1 and closed_at is null and document is not null order by at desc`,
      [project.uuid],
    );
    const byDocument = new Map();
    for (const r of rows) {
      if (!byDocument.has(r.document)) byDocument.set(r.document, []);
      byDocument.get(r.document).push(adviceOut(r));
    }
    return byDocument;
  }

  /** The project's folders of Files, Memory first, then by name: { id, name }. */
  async function listFolders(c, project) {
    const { rows } = await c.query("select id, name from app.document_folders where project_id = $1 order by lower(name) <> 'memory', lower(name)", [
      project.uuid,
    ]);
    return rows.map((r) => ({ id: r.id, name: r.name }));
  }

  /**
   * The folder a document goes in: by id (`folder`, null for none), or by name (`folderName`,
   * "" for none; made when there is none of that name, as an agent names one). undefined when
   * the input says nothing of it.
   */
  async function folderOf(c, project, input) {
    if ('folderName' in input) {
      if (input.folderName === '' || input.folderName === null) return null;
      const name = folderName(input.folderName);
      const { rows } = await c.query('select id from app.document_folders where project_id = $1 and lower(name) = lower($2)', [project.uuid, name]);
      if (rows.length) return rows[0].id;
      const id = randomUUID();
      await c.query('insert into app.document_folders (tenant_id, project_id, id, name) values (app.tid(), $1, $2, $3)', [project.uuid, id, name]);
      return id;
    }
    if (!('folder' in input)) return undefined;
    if (input.folder === null || input.folder === '') return null;
    if (!UUID.test(input.folder ?? '')) throw new HttpError(404, 'folder_not_found');
    const { rows } = await c.query('select id from app.document_folders where project_id = $1 and id = $2', [project.uuid, input.folder]);
    if (!rows.length) throw new HttpError(404, 'folder_not_found');
    return rows[0].id;
  }

  async function documentRow(c, project, docId, lock = false) {
    if (!UUID.test(docId ?? '')) throw new HttpError(404, 'document_not_found');
    const { rows } = await c.query(
      `select id, name, description, folder, body, created, updated, signature, summary_of from app.documents
       where project_id = $1 and id = $2 and deleted_at is null${lock ? ' for update' : ''}`,
      [project.uuid, docId],
    );
    if (!rows.length) throw new HttpError(404, 'document_not_found');
    return rows[0];
  }

  /** Another live document of the project has that name (in any case). */
  /** Whether a live document of the folder (null: of none) has that name already. */
  /**
   * Current state is the present and nothing else (ADR-28, MI-153): an agent's write of it over its
   * limits is refused, saying by how much and where the rest goes. The owner's, on the page, is not.
   */
  async function checkBrief(c, as, project, name, folder, body) {
    if (!byAgent(as) || name.toLowerCase() !== CURRENT_STATE.name.toLowerCase()) return;
    const { rows } = await c.query('select app.is_memory_folder($1, $2) as yes', [project.uuid, folder]);
    if (!rows[0].yes) return;
    const problems = briefProblems(body);
    if (problems.length) {
      throw new HttpError(400, 'current_state_too_long', {
        problems,
        hint: 'Current state is the present only, rewritten and not added to: take out what is done (its card, its commits and the release notes keep it), give each line a card or a decision, and keep to Now, Next and Waiting on.',
      });
    }
  }

  async function nameTaken(c, project, name, except = null, folder = null) {
    const { rows } = await c.query(
      `select 1 from app.documents where project_id = $1 and lower(name) = lower($2) and deleted_at is null and id is distinct from $3
         and folder is not distinct from $4`,
      [project.uuid, name, except, folder],
    );
    return rows.length > 0;
  }

  /**
   * The card's latest version, which Postgres wrote as it changed (035_card_revisions.sql), signed
   * (app.sign): the change as `signed` shows it.
   */
  async function lastChange(c, project, number) {
    const { rows } = await c.query('select at, via, signature from app.card_revisions where project_id = $1 and number = $2 order by id desc limit 1', [
      project.uuid,
      number,
    ]);
    return rows.length ? changeOut(rows[0]) : null;
  }

  /** A new card of the project in this transaction: the next number, at the end of its column. */
  async function insertCard(c, as, project, fields) {
    const cards = await liveCards(c, project);
    const { rows } = await c.query('select app.next_card_number($1) as n', [project.uuid]);
    const number = rows[0].n;
    const status = fields.status ?? 'todo';
    const card = {
      title: fields.title,
      status,
      tag: fields.tag ?? '',
      group: fields.group ?? '',
      order: fields.order ?? orderAtEnd(cards, status),
      created: today(as.timeZone),
      started: startedOn({}, status, today(as.timeZone)),
      updated: now(),
      done: status === 'done' ? today(as.timeZone) : '',
      due: fields.due ?? '',
      repeat: fields.repeat ?? null,
      // An agent's card starts in Proposed, and with no line ticked (MI-83).
      criteria: ticked([], byAgent(as) ? (fields.criteria ?? []).map((line) => ({ ...line, done: false })) : (fields.criteria ?? []), as.via),
      body: fields.body ?? '',
      scope: fields.scope ?? [],
    };
    const { rows: saved } = await c.query(
      `insert into app.cards (tenant_id, project_id, number, title, status, tag, card_group, ord, created, started, updated, done, body, due, repeat, follows, criteria, scope, waiting_on)
       values (app.tid(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18) returning *`,
      [
        project.uuid,
        number,
        card.title,
        card.status,
        card.tag,
        card.group,
        card.order,
        card.created,
        card.started,
        card.updated,
        card.done,
        card.body,
        card.due,
        card.repeat ? JSON.stringify(card.repeat) : null,
        fields.follows ?? null,
        JSON.stringify(card.criteria),
        card.scope,
        status === 'waiting' ? (fields.waitingOn ?? null) : null,
      ],
    );
    if (saved[0].waiting_on) saved[0].waiting = await waitingRow(c, project, number);
    if (fields.follows) card.follows = `${project.prefix}-${fields.follows}`;
    // The entities it is about (MI-87): its first version has them (055_entity_refs.sql). Then the
    // fields of them it carries out (MI-89), which name their entity too.
    if (fields.entities) await entities.setCardEntities(c, as, project, number, fields.entities);
    const carriesOut = fields.carriesOut ? await entities.setCardFields(c, as, project, number, fields.carriesOut) : [];
    const named = fields.entities || fields.carriesOut ? await entities.cardEntities(c, project, number) : [];
    if (named.length) await c.query('set constraints app.card_entities_revision immediate');
    const signed = await lastChange(c, project, number);
    return { ...cardFromRow(saved[0], project), signed, ...(named.length ? { entities: named } : {}), ...(carriesOut.length ? { carriesOut } : {}) };
  }

  async function listFiles(c, project) {
    const { rows } = await c.query(
      'select id, name, octet_length(sealed) as size, added_at from app.inbox where project_id = $1 order by name, added_at',
      [project.uuid],
    );
    return rows.map((r) => ({ id: r.id, name: r.name, size: r.size, modified: r.added_at.toISOString(), sealed: true }));
  }

  async function memberCount(c, project) {
    const { rows } = await c.query('select count(*)::int as n from app.project_members where project_id = $1', [project.uuid]);
    return rows[0].n;
  }

  /** The project's live ADRs, or the one numbered `number` with its text. */
  async function adrRows(c, project, number = null) {
    const { rows } = await c.query(
      `select a.number, a.title, a.gist, a.status, a.no_cards, a.in_memory, a.supersedes, a.reason, a.advice, a.created, a.updated, a.decided_at,
         ${number === null ? '' : 'a.body,'}
         coalesce(nullif(d.name, ''), d.email) as decided_by,
         (select coalesce(json_agg(json_build_object('number', k.number, 'title', k.title, 'status', k.status, 'deleted', k.deleted_at is not null)
                   order by k.number), '[]')
            from app.adr_cards x join app.cards k on k.project_id = x.project_id and k.number = x.card
            where x.project_id = a.project_id and x.adr = a.number) as cards,
         (select coalesce(json_agg(json_build_object('id', e.id, 'name', e.name, 'kind', e.kind, 'line', e.line) order by lower(e.name), e.id), '[]')
            from app.adr_entities x join app.entities e on e.project_id = x.project_id and e.id = x.entity
            where x.project_id = a.project_id and x.adr = a.number and e.deleted_at is null) as entities,
         (select coalesce(json_agg(json_build_object('number', b.number, 'title', b.title, 'status', b.status) order by b.number), '[]')
            from app.adrs b where b.project_id = a.project_id and b.supersedes = a.number and b.deleted_at is null) as replacements,
         (select count(*)::int from app.adr_revisions r where r.project_id = a.project_id and r.number = a.number) as versions,
         (select json_build_object('at', v.at, 'via', v.via, 'signature', v.signature, 'name', u.name, 'email', u.email)
            from app.adr_revisions v left join app.users u on u.id = v.actor
            where v.project_id = a.project_id and v.number = a.number order by v.id desc limit 1) as last_change,
         exists (select 1 from app.adr_revisions r where r.project_id = a.project_id and r.number = a.number
                   and a.decided_at is not null and r.at > a.decided_at) as edited
       from app.adrs a left join app.users d on d.id = a.decided_by
       where a.project_id = $1 and a.deleted_at is null and ($2::int is null or a.number = $2)
       order by a.number`,
      [project.uuid, number],
    );
    return rows.map((row) => adrFromRow(row, project));
  }

  async function oneAdr(c, project, number) {
    const [adr] = await adrRows(c, project, number);
    if (!adr) throw new HttpError(404, 'adr_not_found');
    return adr;
  }

  /** The ADR's row as it is stored, or 404; `lock` holds it for the change that follows. */
  /** An owner's decision on an ADR as the page sends it: a status, a reason, and its two switches. */
  function decisionInput(input) {
    if (!input || typeof input !== 'object') throw new HttpError(400, 'invalid_body');
    const status = input.status;
    if (status !== undefined && !['accepted', 'rejected', 'proposed'].includes(status)) throw new HttpError(400, 'invalid_decision');
    if ('noCards' in input && typeof input.noCards !== 'boolean') throw new HttpError(400, 'invalid_decision');
    if ('inMemory' in input && typeof input.inMemory !== 'boolean') throw new HttpError(400, 'invalid_decision');
    return {
      status,
      reason: 'reason' in input ? oneLine(input.reason ?? '', 2000, 'invalid_reason') : null,
      ...('noCards' in input ? { noCards: input.noCards } : {}),
      ...('inMemory' in input ? { inMemory: input.inMemory } : {}),
    };
  }

  /**
   * The owner's decision on one ADR, in the transaction: accept or reject (with a reason) a
   * proposed one, propose a rejected one again, say whether it needs cards and whether it is
   * always in memory. Accepting one that supersedes an accepted ADR supersedes that one. An
   * agent's advice is done with once the status changes, or once what it advised is done.
   */
  async function applyDecision(c, project, number, { status, reason = null, ...switches }) {
    const row = await adrRow(c, project, number, true);
    const next = { status: row.status, noCards: row.no_cards, inMemory: row.in_memory, reason: row.reason };
    if (status !== undefined && status !== row.status) {
      const allowed = { proposed: ['accepted', 'rejected'], rejected: ['proposed'] }[row.status] ?? [];
      if (!allowed.includes(status)) throw new HttpError(409, 'invalid_decision', { status: row.status });
      next.status = status;
      next.reason = status === 'rejected' ? (reason ?? '') : '';
    } else if (reason !== null && row.status === 'rejected') {
      next.reason = reason;
    }
    if (next.status === 'rejected' && !next.reason) throw new HttpError(400, 'reason_required');
    if ('noCards' in switches) next.noCards = switches.noCards;
    if ('inMemory' in switches) next.inMemory = switches.inMemory;
    await c.query(
      `update app.adrs set advice = case when (status <> $3 and coalesce(advice->>'action', '') <> 'gist') or ($7 and advice->>'action' = 'memory') then null else advice end,
         status = $3, no_cards = $4, reason = $5, updated = $6, in_memory = $7
       where project_id = $1 and number = $2`,
      [project.uuid, number, next.status, next.noCards, next.reason, now(), next.inMemory],
    );
    if (next.status === 'accepted' && row.status !== 'accepted' && row.supersedes) {
      await c.query("update app.adrs set status = 'superseded', updated = $3 where project_id = $1 and number = $2 and status = 'accepted'", [
        project.uuid,
        row.supersedes,
        now(),
      ]);
    }
  }

  async function adrRow(c, project, number, lock = false) {
    const { rows } = await c.query(
      `select * from app.adrs where project_id = $1 and number = $2 and deleted_at is null${lock ? ' for update' : ''}`,
      [project.uuid, number],
    );
    if (!rows.length) throw new HttpError(404, 'adr_not_found');
    return rows[0];
  }

  /** The numbers of the project's live cards of those keys, or 404 naming the first missing. */
  async function liveCardNumbers(c, project, keys) {
    if (!keys.length) return [];
    const numbers = keys.map((key) => {
      try {
        return cardNumber(project, key);
      } catch {
        throw new HttpError(404, 'card_not_found', { key });
      }
    });
    const { rows } = await c.query('select number from app.cards where project_id = $1 and number = any($2::int[]) and deleted_at is null', [
      project.uuid,
      numbers,
    ]);
    const live = new Set(rows.map((r) => r.number));
    const missing = keys.find((_key, i) => !live.has(numbers[i]));
    if (missing) throw new HttpError(404, 'card_not_found', { key: missing });
    return numbers;
  }

  /**
   * The links of the same findings (migration 037) that touch a review (`number`), or every one of
   * the project's: each with where its earlier finding stands.
   */
  async function linkRows(c, project, number = null) {
    const { rows } = await c.query(
      `select l.*, e.title as earlier_title, e.state as earlier_state, e.reason as earlier_reason, e.card as earlier_card,
         k.status as earlier_card_status, k.deleted_at is not null as earlier_card_deleted
       from app.finding_links l
       join app.review_findings e on e.project_id = l.project_id and e.review = l.review and e.number = l.finding
       left join app.cards k on k.project_id = e.project_id and k.number = e.card
       where l.project_id = $1 and ($2::int is null or l.review = $2 or l.by_review = $2)
       order by l.id`,
      [project.uuid, number],
    );
    return rows;
  }

  /**
   * The project's live reviews, with how their findings stand; or the one numbered `number`
   * with its summary and every finding.
   */
  async function reviewRows(c, project, number = null, { withFindings = number !== null } = {}) {
    const { rows } = await c.query(
      `select r.*, coalesce(nullif(u.name, ''), u.email) as created_by_name,
         (select coalesce(json_agg(json_build_object('number', k.number, 'title', k.title, 'status', k.status, 'deleted', k.deleted_at is not null)
                   order by k.number), '[]')
            from app.review_cards x join app.cards k on k.project_id = x.project_id and k.number = x.card
            where x.project_id = r.project_id and x.review = r.number) as cards,
         (select coalesce(json_agg(x.card), '[]') from app.review_cards x
            where x.project_id = r.project_id and x.review = r.number and (
              exists (select 1 from app.card_workers w
                      where w.project_id = x.project_id and w.card = x.card and lower(w.model) = lower(r.model) and w.first_at <= r.created)
              or exists (select 1 from app.card_revisions v
                         where v.project_id = x.project_id and v.number = x.card and v.at <= r.created
                           and lower(v.signature #>> '{agent,model}') = lower(r.model)))) as same_model
       from app.reviews r left join app.users u on u.id = r.created_by
       where r.project_id = $1 and r.deleted_at is null and ($2::int is null or r.number = $2)
       order by r.number`,
      [project.uuid, number],
    );
    const { rows: found } = await c.query(
      `select f.*, k.status as card_status, k.title as card_title, k.deleted_at is not null as card_deleted, k.done as card_done,
         coalesce(nullif(t.name, ''), t.email) as triaged_by_name
       from app.review_findings f
       left join app.cards k on k.project_id = f.project_id and k.number = f.card
       left join app.users t on t.id = f.triaged_by
       where f.project_id = $1 and ($2::int is null or f.review = $2)
       order by f.review, f.number`,
      [project.uuid, number],
    );
    const { rows: opinions } = await c.query(
      `select o.*, coalesce(nullif(u.name, ''), u.email) as by_name, coalesce(nullif(d.name, ''), d.email) as dismissed_by_name
       from app.finding_opinions o left join app.users u on u.id = o.created_by left join app.users d on d.id = o.dismissed_by
       where o.project_id = $1 and ($2::int is null or o.review = $2)
       order by o.at, o.model`,
      [project.uuid, number],
    );
    const links = await linkRows(c, project, number);
    return rows.map((row) =>
      reviewFromRow(
        row,
        project,
        found.filter((f) => f.review === row.number),
        withFindings,
        opinions.filter((o) => o.review === row.number),
        links.filter((l) => l.review === row.number || l.by_review === row.number),
      ),
    );
  }

  /**
   * Every finding of the project's live reviews, the Findings table's rows: each with its review
   * (what was reviewed, by which model, when) and, once it is in a card, the harnesses and models
   * that worked on that card (`fixedBy`, from claim_card).
   */
  async function findingsOf(c, project) {
    const reviews = await reviewRows(c, project, null, { withFindings: true });
    const { rows: workers } = await c.query(
      'select card, harness, model, last_at from app.card_workers where project_id = $1 order by last_at',
      [project.uuid],
    );
    return reviews.flatMap((r) =>
      r.findings.map((f) => {
        const card = f.card ? cardNumber(project, f.card) : null;
        return {
          ...f,
          review: { key: r.key, number: r.number, title: r.title, repo: r.repo, pr: r.pr, branch: r.branch, commit: r.commit, harness: r.harness, model: r.model, created: r.created },
          fixedBy: workers.filter((w) => w.card === card).map((w) => ({ harness: w.harness, model: w.model, at: w.last_at.toISOString() })),
        };
      }),
    );
  }

  /**
   * The owner's triage of `groups` of findings ({ review, findings } from findingRows, of one
   * review or several): `new_card` makes one card of them all, `card` puts them in a live card,
   * `reject` sets them aside with its reason, and `untriage` takes a triage back.
   */
  async function triageGroups(c, as, project, groups, { action, card: key, title, reason }) {
    const all = groups.flatMap((g) => g.findings);
    const wrong = groups.flatMap((g) => g.findings.map((f) => ({ review: g.review.number, f }))).find(({ f }) => (action === 'untriage' ? f.state === 'untriaged' : f.state !== 'untriaged'));
    if (wrong) throw new HttpError(409, action === 'untriage' ? 'finding_untriaged' : 'finding_triaged', { finding: wrong.f.number, review: wrong.review });
    let card = null;
    if (action === 'new_card') {
      const made = await insertCard(c, as, project, {
        title: title || all[0].title,
        body: findingsCardBodyOf(groups.map((g) => ({ review: g.review, findings: g.findings.map((f) => ({ ...f, endLine: f.end_line })) }))),
      });
      card = cardNumber(project, made.key);
    } else if (action === 'card') {
      card = await oneLiveCard(c, project, String(key ?? ''));
    }
    const state = { reject: 'rejected', untriage: 'untriaged' }[action] ?? 'accepted';
    for (const g of groups) {
      await c.query(
        `update app.review_findings set state = $4, card = $5, reason = $6, advice = case when $4 = 'untriaged' then advice end
         where project_id = $1 and review = $2 and number = any($3::int[])`,
        [project.uuid, g.review.number, g.findings.map((f) => f.number), state, card, reason],
      );
    }
  }

  /** A triage's action, and its reason or title, as the page sends them. */
  function triageInput(input) {
    if (!input || typeof input !== 'object') throw new HttpError(400, 'invalid_body');
    const action = input.action;
    if (!['new_card', 'card', 'reject', 'untriage'].includes(action)) throw new HttpError(400, 'invalid_triage');
    const reason = action === 'reject' ? oneLine(input.reason ?? '', 2000, 'invalid_reason') : '';
    if (action === 'reject' && !reason) throw new HttpError(400, 'reason_required');
    const title = action === 'new_card' && input.title ? oneLine(input.title, 300, 'invalid_title') : '';
    return { action, card: input.card, title, reason };
  }

  /**
   * A name is once in a project, and a job extended once among the skills that are on: 409
   * names the skill that has it.
   */
  async function skillFree(c, project, fields, self = null) {
    const { rows } = await c.query(
      `select name, extends from app.skills where project_id = $1 and deleted_at is null and ($4::uuid is null or id <> $4)
         and (name = $2 or ($3 <> '' and $5 and enabled and extends = $3))`,
      [project.uuid, fields.name ?? '', fields.extends ?? '', self, fields.enabled !== false],
    );
    const taken = rows.find((r) => r.name === fields.name);
    if (taken) throw new HttpError(409, 'skill_name_taken');
    if (rows.length && fields.extends) throw new HttpError(409, 'skill_job_taken', { skill: rows[0].name });
  }

  /** Writes a skill's fields, the owner's own change: the guard sees to it that no other writes them. */
  async function writeSkill(c, project, skill, next) {
    await c.query('update app.skills set name = $3, description = $4, extends = $5, body = $6, enabled = $7, files = $8 where project_id = $1 and id = $2', [
      project.uuid,
      skill,
      next.name,
      next.description,
      next.extends,
      next.body,
      next.enabled,
      next.files ?? [],
    ]);
  }

  /** The documents a skill carries are live documents of its project: 400 names the first that is not. */
  async function skillFilesOf(c, project, files) {
    if (!files?.length) return;
    const { rows } = await c.query('select id from app.documents where project_id = $1 and id = any($2::uuid[]) and deleted_at is null', [project.uuid, files]);
    const found = new Set(rows.map((r) => r.id));
    const missing = files.find((f) => !found.has(f));
    if (missing) throw new HttpError(400, 'invalid_skill_files', { document: missing });
  }

  // Its documents changed since its owner accepted them (MI-165): served as they were, until accepted again.
  const SKILL_ROW = `select p.*, (select coalesce(nullif(u.name, ''), u.email) from app.skill_revisions r left join app.users u on u.id = r.actor
                       where r.project_id = p.project_id and r.skill = p.id order by r.id desc limit 1) as by_name,
                     array(select f from unnest(p.files) f
                           where not exists (select 1 from app.documents d where d.project_id = p.project_id and d.id = f and d.deleted_at is null
                                               and d.name = p.file_pins -> f::text ->> 'name' and d.body = p.file_pins -> f::text ->> 'body')) as changed_files
                     from app.skills p`;

  /** The project's live skills, by name; with `full`, their steps too. */
  async function skillRows(c, project, { full = false } = {}) {
    const { rows } = await c.query(`${SKILL_ROW} where p.project_id = $1 and p.deleted_at is null order by p.name`, [project.uuid]);
    return rows.map((r) => skillFromRow(r, full));
  }

  /** One live skill of the project, by its id or its name. */
  async function oneSkill(c, project, key) {
    const byId = UUID.test(String(key ?? ''));
    const { rows } = await c.query(
      `${SKILL_ROW} where p.project_id = $1 and p.deleted_at is null and ${byId ? 'p.id = $2::uuid' : 'p.name = lower($2)'}`,
      [project.uuid, String(key ?? '')],
    );
    if (!rows.length) throw new HttpError(404, 'skill_not_found');
    return skillFromRow(rows[0], true);
  }

  /** A proposed skill or version, as the page and agents know it. */
  async function proposalRows(c, project, { id = null, skill = null, status = null } = {}) {
    const { rows } = await c.query(
      `select x.*, s.name as skill_name, s.updated as skill_updated,
              coalesce(nullif(pu.name, ''), pu.email, '') as proposed_by_name, pu.email as proposed_by_email,
              coalesce(nullif(du.name, ''), du.email, '') as decided_by_name, du.email as decided_by_email
         from app.skill_proposals x
         left join app.skills s on s.project_id = x.project_id and s.id = x.skill
         left join app.users pu on pu.id = x.proposed_by
         left join app.users du on du.id = x.decided_by
        where x.project_id = $1 and ($2::uuid is null or x.id = $2) and ($3::uuid is null or x.skill = $3) and ($4::text is null or x.status = $4)
        order by x.created desc limit 200`,
      [project.uuid, id, skill, status],
    );
    return rows.map((r) => ({
      id: r.id,
      // The skill it changes, or none: a new skill.
      skill: r.skill ? { id: r.skill, name: r.skill_name } : null,
      name: r.name,
      description: r.description,
      extends: r.extends,
      body: r.body,
      files: r.files ?? [],
      note: r.note,
      base: r.base ? r.base.toISOString() : null,
      // Whether the skill changed since it was proposed: its owner then sees what it was against.
      behind: Boolean(r.skill && r.base && r.skill_updated && r.skill_updated.getTime() !== r.base.getTime()),
      status: r.status,
      reason: r.reason,
      created: r.created.toISOString(),
      signed: signedFrom({ at: r.created, via: r.via, signature: r.signature, name: r.proposed_by_name, email: r.proposed_by_email }),
      ...(r.decided
        ? { decided: r.decided.toISOString(), decidedBy: r.decided_by_name, decidedSigned: signedFrom({ at: r.decided, via: 'page', signature: r.decided_signature, name: r.decided_by_name, email: r.decided_by_email }) }
        : {}),
    }));
  }

  async function oneReview(c, project, number) {
    const [review] = await reviewRows(c, project, number);
    if (!review) throw new HttpError(404, 'review_not_found');
    return review;
  }

  /** The findings `numbers` of a live review, held for the change that follows. */
  async function findingRows(c, project, review, numbers) {
    if (!Array.isArray(numbers) || !numbers.length || numbers.length > 200 || !numbers.every((n) => Number.isInteger(n) && n > 0)) {
      throw new HttpError(400, 'invalid_findings');
    }
    const { rows: live } = await c.query('select title, commit_sha from app.reviews where project_id = $1 and number = $2 and deleted_at is null', [
      project.uuid,
      review,
    ]);
    if (!live.length) throw new HttpError(404, 'review_not_found');
    const { rows } = await c.query(
      'select * from app.review_findings where project_id = $1 and review = $2 and number = any($3::int[]) order by number for update',
      [project.uuid, review, numbers],
    );
    const missing = numbers.find((n) => !rows.some((r) => r.number === n));
    if (missing) throw new HttpError(404, 'finding_not_found', { finding: missing });
    return { review: { number: review, title: live[0].title, commit: live[0].commit_sha }, findings: rows };
  }

  /** The number of the project's live card of that key, or 404 naming it. */
  async function oneLiveCard(c, project, key) {
    const [number] = await liveCardNumbers(c, project, keysInput([key]));
    return number;
  }

  function linkCards(c, project, adr, numbers) {
    if (!numbers.length) return null;
    return c.query(
      `insert into app.adr_cards (tenant_id, project_id, adr, card, linked_by)
       select app.tid(), $1, $2, n, app.uid() from unnest($3::int[]) as n on conflict do nothing`,
      [project.uuid, adr, numbers],
    );
  }

  const publicProject = ({ uuid, problems, ...project }) => project;

  // Entities (ADR-7, MI-84), in a file of their own.
  const entities = entityStore({ run, projectBySlug, needWrite, signedFrom });
  // The categories of decisions (MI-93), the page's alone, likewise.
  const categories = categoryStore({ run, projectBySlug, needWrite });

  return {
    ...entities.methods,
    ...categories.methods,

    /** The ids of the projects the user reads in the request's workspace: MCP finds a project's workspace by them (MI-30). */
    async projectIds(as) {
      return run(as, async (c) => (await c.query('select slug from app.projects where tenant_id = app.tid() and app.can_read(id) order by slug')).rows.map((r) => r.slug));
    },

    async listProjects(as) {
      return run(as, async (c) => {
        const { rows } = await c.query(`
          select p.*, app.project_role(p.id) as role,
            (select count(*)::int from app.project_members m where m.project_id = p.id) as members,
            (select coalesce(jsonb_object_agg(s.status, s.n), '{}') from (
              select status, count(*)::int as n from app.cards c
              where c.project_id = p.id and c.deleted_at is null group by status) s) as counts,
            (select coalesce(jsonb_agg(r.repo order by r.repo), '[]') from app.project_repos r where r.project_id = p.id) as repos,
            -- When something of it last changed (MI-80): a card, a comment, a document, a decision or a review.
            (select max(x.at) from (
              select max(v.at) as at from app.card_revisions v where v.project_id = p.id
              union all select max(k.created) from app.card_comments k where k.project_id = p.id
              union all select max(d.at) from app.document_revisions d where d.project_id = p.id
              union all select max(a.at) from app.adr_revisions a where a.project_id = p.id
              union all select max(w.created) from app.reviews w where w.project_id = p.id) x) as last_change
          from app.projects p where p.tenant_id = app.tid()`);
        return rows
          .map((row) => {
            const project = projectFromRow(row);
            const statuses = statusesOf(project);
            const counts = Object.fromEntries(statuses.map((s) => [s, 0]));
            for (const [status, n] of Object.entries(row.counts)) counts[statuses.includes(status) ? status : 'todo'] += n;
            const { id, name, description, prefix, tags, columns, agentAccess, role } = project;
            // Its last change, for the page of every project (MI-80): its own start where nothing changed yet.
            const lastChange = (row.last_change ?? row.created_at)?.toISOString() ?? null;
            return { id, name, description, prefix, tags, columns, agentAccess, counts, problems: 0, role, members: row.members, repos: row.repos, lastChange };
          })
          .sort((a, b) => a.name.localeCompare(b.name));
      });
    },

    /**
     * What waits on the user, in every project of the tenant they see: in the ones they own, the
     * decisions to take and the findings to triage; in the ones whose cards they change, the
     * cards an agent spoke last on (its question), the cards in Waiting, the cards due within three
     * days or late, the cards agents proposed, the files waiting for the vault and what changed in
     * the memory since they last looked. Each the latest first, but the due ones.
     */
    /** The request's workspace's admins (MI-35): whom its people ask when it is read only. */
    async workspaceAdmins(as) {
      return run({ ...as, account: true }, async (c) => {
        const { rows } = await c.query(
          `select u.email, u.name from app.tenant_members m join app.users u on u.id = m.user_id
           where m.tenant_id = app.tid() and m.status = 'active' and m.role = 'admin' order by lower(u.email)`,
        );
        return rows.map((r) => ({ email: r.email, name: r.name ?? '' }));
      });
    },

    async inbox(as) {
      return run(as, async (c) => {
        const { rows: projects } = await c.query('select p.id, p.slug, p.prefix, app.project_role(p.id) as role from app.projects p where p.tenant_id = app.tid()');
        const byId = new Map(projects.map((p) => [p.id, p]));
        const owned = projects.filter((p) => p.role === 'owner').map((p) => p.id);
        const writable = projects.filter((p) => p.role === 'owner' || p.role === 'editor').map((p) => p.id);
        const slug = (id) => byId.get(id).slug;
        const cardKey = (id, number) => `${byId.get(id).prefix}-${number}`;
        const line = (text) => {
          const one = String(text ?? '').replace(/\s+/g, ' ').trim();
          return one.length > 200 ? `${one.slice(0, 199)}…` : one;
        };
        const { rows: adrs } = await c.query(
          `select project_id, number, title, gist, advice, left(body, 600) as opening, updated, created_by = app.uid() and via = 'page' as yours from app.adrs
           where project_id = any($1) and deleted_at is null
             and (status = 'proposed' or (status = 'accepted' and not in_memory and advice->>'action' = 'memory')
                  -- A gist an agent proposes (MI-157), on a decision of any status, while it has the gist the advice was written against.
                  or (advice->>'action' = 'gist' and gist = coalesce(advice->>'from', '')))
           order by updated desc`,
          [owned],
        );
        const { rows: reviews } = await c.query(
          `select r.project_id, r.number, r.title, r.created, count(*)::int as findings,
             count(*) filter (where f.severity = 'critical')::int as critical,
             count(*) filter (where f.severity = 'high')::int as high,
             count(*) filter (where f.advice is not null)::int as suggested,
             -- The open cards it keeps from Done until its findings are triaged (MI-48).
             (select coalesce(array_agg(x.card order by x.card), '{}') from app.review_cards x
                join app.cards k on k.project_id = x.project_id and k.number = x.card and k.deleted_at is null and k.status <> 'done'
              where x.project_id = r.project_id and x.review = r.number) as cards
           from app.reviews r join app.review_findings f on f.project_id = r.project_id and f.review = r.number
           where r.project_id = any($1) and r.deleted_at is null and f.state = 'untriaged'
           group by r.project_id, r.number, r.title, r.created order by r.created desc`,
          [owned],
        );
        const { rows: cards } = await c.query(
          `with last as (
             select distinct on (k.project_id, k.number) k.project_id, k.number, k.via, k.body, k.created
             from app.card_comments k where k.project_id = any($1) and k.deleted_at is null
             order by k.project_id, k.number, k.created desc)
           select c.project_id, c.number, c.title, c.status, c.updated, l.via, l.body, l.created, c.waiting_on = app.uid() as for_you,
             (select v.actor = app.uid() and v.via = 'page' from app.card_revisions v
              where v.project_id = c.project_id and v.number = c.number order by v.id desc limit 1) as yours
           from app.cards c left join last l on l.project_id = c.project_id and l.number = c.number
           where c.project_id = any($1) and c.deleted_at is null and c.status <> 'done' and (c.status = 'waiting' or l.via = 'mcp')
             -- A card that waits on a member goes to that member alone (ADR-4, MI-72); one that waits
             -- on nobody, or on someone who left the project, to every member who may write.
             and (c.waiting_on is null or c.waiting_on = app.uid()
                  or not exists (select 1 from app.project_members m where m.project_id = c.project_id and m.user_id = c.waiting_on))`,
          [writable],
        );
        // The comments that mention the user (MI-73), until they open the card: in every project they are a member of.
        const { rows: mentions } = await c.query(
          `select x.project_id, x.card, x.comment, k.body, k.via, k.created, c.title, coalesce(nullif(u.name, ''), u.email) as author
           from app.comment_mentions x
             join app.card_comments k on k.project_id = x.project_id and k.id = x.comment and k.deleted_at is null
             join app.cards c on c.project_id = x.project_id and c.number = x.card and c.deleted_at is null
             left join app.users u on u.id = k.author
           where x.project_id = any($1) and x.member = app.uid() and x.seen_at is null order by k.created`,
          [projects.filter((p) => p.role).map((p) => p.id)],
        );
        const { rows: files } = await c.query(
          'select project_id, count(*)::int as files, max(added_at) as added from app.inbox where project_id = any($1) group by project_id order by added desc',
          [writable],
        );
        // The cards agents proposed, a line a project: the latest one's title and when.
        const { rows: proposed } = await c.query(
          `select distinct on (project_id) project_id, count(*) over (partition by project_id)::int as cards, title, number, updated
           from app.cards where project_id = any($1) and deleted_at is null and status = 'proposed'
           order by project_id, number desc`,
          [writable],
        );
        // What changed in the memory since the user last looked (in the last two weeks, if they never
        // did), a line a project: their own changes on the page are not news.
        // The seen mark is the page's, to the millisecond, and a change's time is to the microsecond:
        // compared to the millisecond, the latest change seen is not news (MI-91).
        const { rows: memory } = await c.query(
          `select m.project_id, count(*)::int as changes, max(m.at) as at, bool_or(m.via = 'mcp') as agents,
             (array_agg(case when m.became_in or m.was is null then m.became ->> 'name' else m.was ->> 'name' end order by m.at desc))[1] as name
           from app.document_revisions m left join app.memory_seen s on s.project_id = m.project_id and s.user_id = app.uid()
           where m.project_id = any($1) and (date_trunc('milliseconds', m.at) > s.at or (s.at is null and m.at > now() - interval '14 days'))
             and app.memory_changed(m.was, m.was_in, m.became, m.became_in)
             and not (m.actor is not distinct from app.uid() and m.via = 'page')
           group by m.project_id order by max(m.at) desc`,
          [writable],
        );
        // What changed in its entities since the user last looked (MI-86), a line a project, likewise.
        const entityNews = await entities.entityNews(c, writable);
        // What the memory's assistant advises the owners (MI-23), open, the latest first.
        const { rows: advice } = await c.query(
          `select a.id, a.project_id, a.kind, a.document, a.entity, a.source, a.score, a.model, a.at, d.name as document_name, e.name as entity_name
           from app.memory_advice a left join app.documents d on d.project_id = a.project_id and d.id = a.document
             left join app.entities e on e.project_id = a.project_id and e.id = a.entity
           where a.project_id = any($1) and a.closed_at is null and (a.document is null or d.deleted_at is null) and (a.entity is null or e.deleted_at is null)
           order by a.at desc limit 100`,
          [owned],
        );
        // The skills and versions proposed for the owners to decide (ADR-9), the oldest first.
        const { rows: skills } = await c.query(
          `select x.project_id, x.id, x.name, x.note, x.via, x.created, x.skill is null as fresh, s.name as skill_name
           from app.skill_proposals x left join app.skills s on s.project_id = x.project_id and s.id = x.skill
           where x.project_id = any($1) and x.status = 'proposed' order by x.created`,
          [owned],
        );
        // Cards due within three days, or late: the latest due last.
        const soon = addRepeat(today(as.timeZone), { every: 3, unit: 'day' });
        const { rows: due } = await c.query(
          `select project_id, number, title, status, due from app.cards
           where project_id = any($1) and deleted_at is null and status <> 'done' and due <> '' and due <= $2 order by due, number`,
          [writable, soon],
        );
        // Cards whose work reached the default branch since they last changed, not done and held by
        // no session (MI-166): someone has to close them. A card's change after the merge (a move,
        // an edit) says it was seen. Waiting and Proposed are left alone: they wait on people already.
        const { rows: merged } = await c.query(
          `select c.project_id, c.number, c.title, c.status, l.kind, l.ref, l.title as link_title, l.url, l.merged_at
           from app.cards c
             join lateral (select l.kind, l.ref, l.title, l.url, l.merged_at from app.card_links l
                           where l.project_id = c.project_id and l.number = c.number and l.merged_at is not null
                           order by l.merged_at desc limit 1) l on true
           where c.project_id = any($1) and c.deleted_at is null and c.status not in ('done', 'waiting', 'proposed')
             and l.merged_at > coalesce((select max(v.at) from app.card_revisions v where v.project_id = c.project_id and v.number = c.number), '-infinity')
             and not exists (select 1 from app.card_claims q where q.project_id = c.project_id and q.number = c.number and q.at > now() - ${CLAIM_HOURS})
           order by l.merged_at`,
          [writable],
        );
        const card = (r) => ({
          project: slug(r.project_id),
          key: cardKey(r.project_id, r.number),
          title: r.title,
          status: r.status,
          ...(r.body ? { comment: { body: line(r.body), agent: r.via === 'mcp', at: r.created.toISOString() } } : {}),
          at: r.created ? r.created.toISOString() : r.updated,
          // The user's own change on the page: not news to them (cloud/notify.mjs).
          ...(r.yours ? { yours: true } : {}),
          // In Waiting, waiting on the user by name (MI-72).
          ...(r.for_you ? { waitingOnYou: true } : {}),
        });
        const latest = (a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0);
        return {
          decisions: adrs.map((r) => ({
            project: slug(r.project_id),
            number: r.number,
            key: `ADR-${r.number}`,
            title: r.title,
            ...(r.advice
              ? {
                  advice: {
                    action: r.advice.action,
                    ...(r.advice.noCards ? { noCards: true } : {}),
                    reason: line(r.advice.reason),
                    // The gist it proposes, and the one the decision has (MI-157).
                    ...(r.advice.action === 'gist' ? { gist: r.advice.gist, from: r.gist } : {}),
                  },
                }
              : {}),
            // Its first lines, for the owner who accepts it among several (MI-53).
            ...(r.advice?.action === 'accept' && r.opening ? { opening: line(r.opening) } : {}),
            at: r.updated,
            ...(r.yours ? { yours: true } : {}),
          })),
          triage: reviews.map((r) => ({
            project: slug(r.project_id),
            number: r.number,
            key: `CR-${r.number}`,
            title: r.title,
            findings: r.findings,
            critical: r.critical,
            high: r.high,
            suggested: r.suggested,
            cards: r.cards.map((n) => cardKey(r.project_id, n)),
            at: r.created.toISOString(),
          })),
          questions: cards.filter((r) => r.via === 'mcp').map(card).sort(latest),
          waiting: cards.filter((r) => r.via !== 'mcp' && r.status === 'waiting').map(card).sort(latest),
          // A mention that is the agent's question the user is told of already is that question.
          mentions: mentions
            .filter((r) => !cards.some((q) => q.via === 'mcp' && q.project_id === r.project_id && q.number === r.card && q.created?.getTime() === r.created.getTime()))
            .map((r) => ({
              project: slug(r.project_id),
              key: cardKey(r.project_id, r.card),
              title: r.title,
              comment: { id: r.comment, body: line(r.body), author: r.author ?? '', agent: r.via === 'mcp', at: r.created.toISOString() },
              at: r.created.toISOString(),
            }))
            .sort(latest),
          vault: files.map((r) => ({ project: slug(r.project_id), files: r.files, at: r.added.toISOString() })),
          proposed: proposed
            .map((r) => ({ project: slug(r.project_id), cards: r.cards, latest: { key: cardKey(r.project_id, r.number), title: r.title }, at: r.updated }))
            .sort(latest),
          due: due.map((r) => ({ project: slug(r.project_id), key: cardKey(r.project_id, r.number), title: r.title, status: r.status, due: r.due })),
          merged: merged.map((r) => ({
            project: slug(r.project_id),
            key: cardKey(r.project_id, r.number),
            title: r.title,
            status: r.status,
            link: { kind: r.kind, ref: r.ref, title: r.link_title, url: r.url },
            at: r.merged_at.toISOString(),
          })),
          skills: skills.map((r) => ({
            project: slug(r.project_id),
            id: r.id,
            name: r.name,
            ...(r.fresh ? { new: true } : { skill: r.skill_name }),
            ...(r.note ? { note: line(r.note) } : {}),
            ...(r.via === 'mcp' ? { agent: true } : {}),
            at: r.created.toISOString(),
          })),
          memory: memory.map((r) => ({ project: slug(r.project_id), changes: r.changes, latest: r.name, ...(r.agents ? { agents: true } : {}), at: r.at.toISOString() })),
          entities: entityNews.map((n) => ({ ...n, project: slug(n.project) })),
          advice: advice.map((r) => ({
            project: slug(r.project_id),
            ...adviceOut(r),
            ...(r.document ? { document: { id: r.document, name: r.document_name } } : {}),
            // About an entity (MI-90), not a document.
            ...(r.entity ? { entity: { id: r.entity, name: r.entity_name } } : {}),
          })),
        };
      });
    },

    /**
     * The agents at work in the projects the user sees, or in one of them (MI-172): the sessions
     * holding cards now, every session of the last `days` by what its signed changes say
     * (harness, model, session, link, repository, branch), with what it changed and on which
     * cards, and the cards each model worked on (claim_card) and how many of them are done.
     */
    async agents(as, { days = 30, project = null } = {}) {
      return run(as, async (c) => {
        const { rows: seen } = await c.query('select p.id, p.slug, p.prefix from app.projects p where p.tenant_id = app.tid()');
        // One project, when the page picks one: it must be one the user sees.
        const chosen = project ? seen.find((p) => p.slug === project) : null;
        if (project && !chosen) throw new HttpError(404, 'project_not_found', { project });
        const projects = chosen ? [chosen] : seen;
        const byId = new Map(projects.map((p) => [p.id, p]));
        const ids = projects.map((p) => p.id);
        const keyOf = (projectId, number) => `${byId.get(projectId).prefix}-${number}`;
        const { rows: claims } = await c.query(
          `select q.project_id, q.number, q.holder, q.note, q.branch, q.worktree, q.at, c.title, w.harness, w.model
           from app.card_claims q join app.cards c on c.project_id = q.project_id and c.number = q.number and c.deleted_at is null
           left join lateral (select harness, model from app.card_workers w where w.project_id = q.project_id and w.card = q.number and w.holder = q.holder
                              order by w.last_at desc limit 1) w on true
           where q.project_id = any($1) and q.at > now() - ${CLAIM_HOURS} order by q.at desc`,
          [ids],
        );
        // Every signed change of an agent: a card's version, a comment, an ADR's version, a review.
        const { rows: changes } = await c.query(
          `select 'card' as kind, v.project_id, v.number, v.at, v.signature from app.card_revisions v
             where v.project_id = any($1) and v.via = 'mcp' and v.at > now() - make_interval(days => $2) and v.signature ? 'agent'
           union all
           select 'comment', k.project_id, k.number, k.created, k.signature from app.card_comments k
             where k.project_id = any($1) and k.via = 'mcp' and k.created > now() - make_interval(days => $2) and k.signature ? 'agent'
           union all
           select 'adr', a.project_id, a.number, a.at, a.signature from app.adr_revisions a
             where a.project_id = any($1) and a.via = 'mcp' and a.at > now() - make_interval(days => $2) and a.signature ? 'agent'
           union all
           select 'review', r.project_id, r.number, r.created, r.signature from app.reviews r
             where r.project_id = any($1) and r.via = 'mcp' and r.created > now() - make_interval(days => $2) and r.signature ? 'agent'
           order by 4`,
          [ids, days],
        );
        const sessions = new Map();
        for (const ch of changes) {
          const agent = ch.signature.agent ?? {};
          const id = [agent.harness, agent.model, agent.session].join('|');
          if (!sessions.has(id)) {
            sessions.set(id, {
              harness: agent.harness ?? '',
              ...(agent.version ? { version: agent.version } : {}),
              model: agent.model ?? '',
              session: agent.session ?? '',
              projects: new Set(),
              cards: new Set(),
              changes: { card: 0, comment: 0, adr: 0, review: 0 },
              first: ch.at.toISOString(),
            });
          }
          const one = sessions.get(id);
          // What it says of itself, as it said it last.
          for (const field of ['sessionUrl', 'repo', 'branch', 'commit', 'runsOn', 'version']) if (agent[field]) one[field] = agent[field];
          one.projects.add(byId.get(ch.project_id).slug);
          if (ch.kind === 'card' || ch.kind === 'comment') one.cards.add(`${byId.get(ch.project_id).slug}/${keyOf(ch.project_id, ch.number)}`);
          one.changes[ch.kind] += 1;
          one.last = ch.at.toISOString();
        }
        const { rows: models } = await c.query(
          `select w.harness, w.model, count(*)::int as cards, count(*) filter (where c.status = 'done')::int as done, max(w.last_at) as last
           from app.card_workers w join app.cards c on c.project_id = w.project_id and c.number = w.card and c.deleted_at is null
           where w.project_id = any($1) group by w.harness, w.model order by done desc, cards desc, w.model`,
          [ids],
        );
        return {
          days,
          now: claims.map((q) => ({
            project: byId.get(q.project_id).slug,
            key: keyOf(q.project_id, q.number),
            title: q.title,
            holder: q.holder,
            ...(q.note ? { note: q.note } : {}),
            ...(q.branch ? { branch: q.branch } : {}),
            ...(q.worktree ? { worktree: q.worktree } : {}),
            ...(q.harness ? { harness: q.harness, model: q.model } : {}),
            since: q.at.toISOString(),
          })),
          sessions: [...sessions.values()]
            .map(({ projects: p, cards, ...one }) => ({
              ...one,
              projects: [...p].sort(),
              cards: [...cards].map((ref) => ({ project: ref.split('/')[0], key: ref.split('/')[1] })),
            }))
            .sort((a, b) => (a.last < b.last ? 1 : -1)),
          models: models.map((m) => ({ harness: m.harness, model: m.model, cards: m.cards, done: m.done, last: m.last.toISOString() })),
        };
      });
    },

    /**
     * One session's trail (MI-103, cloud/trail.mjs): every change it signed in the projects the
     * user sees, or in one of them (MI-172), over the last `days`, in order, each with its project.
     */
    async agentTrail(as, { harness, model, session }, { days = 30, project = null } = {}) {
      for (const [field, value, max] of [
        ['harness', harness, 40],
        ['model', model, 80],
        ['session', session, 80],
      ]) {
        if (typeof value !== 'string' || !value || value.length > max) throw new HttpError(400, `invalid_${field}`);
      }
      return run(as, async (c) => {
        const { rows: seen } = await c.query('select p.id, p.slug, p.prefix from app.projects p where p.tenant_id = app.tid()');
        // One project, when the page picks one: it must be one the user sees.
        const chosen = project ? seen.find((p) => p.slug === project) : null;
        if (project && !chosen) throw new HttpError(404, 'project_not_found', { project });
        const projects = chosen ? [chosen] : seen;
        const byId = new Map(projects.map((p) => [p.id, p]));
        const since = new Date(Date.now() - days * 24 * 3600 * 1000);
        const changes = await signedChanges(c, [...byId.keys()], { since, session: { harness, model, session } });
        const keyOf = (projectId, n) => `${byId.get(projectId).prefix}-${n}`;
        return { days, changes: changes.map((ch) => ({ project: byId.get(ch.project_id).slug, ...trailChange(ch, keyOf) })) };
      });
    },

    /**
     * Insights (MI-24, cloud/insights.mjs): the project's figures for each period, its days in the
     * user's time zone, from its cards with their versions and workers, its reviews with their
     * findings and Jev's links, and the changes of its memory, as its members read them.
     */
    async insights(as, id, periods) {
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        const zone = as.timeZone ?? 'UTC';
        const figures = [];
        for (const period of periods) {
          const args = [project.uuid, period.from, period.to];
          const { rows: done } = await c.query(
            `select c.number, c.done as day, case when c.started ~ '^\\d{4}-\\d{2}-\\d{2}$' then c.done::date - c.started::date end as days
             from app.cards c
             where c.project_id = $1 and c.deleted_at is null and c.status = 'done'
               and (case when c.done ~ '^\\d{4}-\\d{2}-\\d{2}$' then c.done::date end) between $2::date and $3::date`,
            args,
          );
          const numbers = done.map((d) => d.number);
          const { rows: workers } = await c.query('select card, harness, model from app.card_workers where project_id = $1 and card = any($2::int[])', [project.uuid, numbers]);
          // A card's moves from its versions: into Waiting (and until it left), and out of Done.
          const { rows: moves } = await c.query(
            `with r as (
               select v.id, v.number, v.at, v.card->>'status' as status, lag(v.card->>'status') over (partition by v.number order by v.id) as before
               from app.card_revisions v
               where v.project_id = $1 and exists (select 1 from app.cards c where c.project_id = v.project_id and c.number = v.number and c.deleted_at is null)
             ), m as (
               select number, at, status, before, lead(at) over (partition by number order by id) as until from r where status is distinct from before
             )
             select number, at, status, before, until, (at at time zone $4)::date::text as day from m
             where (status = 'waiting' or before = 'done') and (at at time zone $4)::date between $2::date and $3::date`,
            [...args, zone],
          );
          const { rows: reviews } = await c.query(
            `select number, harness, model, (created at time zone $4)::date::text as day from app.reviews
             where project_id = $1 and deleted_at is null and (created at time zone $4)::date between $2::date and $3::date`,
            [...args, zone],
          );
          const recorded = reviews.map((r) => r.number);
          const { rows: findings } = await c.query('select review, severity, state from app.review_findings where project_id = $1 and review = any($2::int[])', [project.uuid, recorded]);
          const { rows: links } = await c.query(
            "select count(distinct (by_review, by_finding))::int as n from app.finding_links where project_id = $1 and via = 'jev' and by_review = any($2::int[])",
            [project.uuid, recorded],
          );
          const { rows: memory } = await c.query(
            `select document, via, (at at time zone $4)::date::text as day from app.document_revisions
             where project_id = $1 and (was_in or became_in) and (at at time zone $4)::date between $2::date and $3::date`,
            [...args, zone],
          );
          // Of the cards done that an agent took since the calls are kept (MI-25): whether its session
          // called get_project first, the same session, or the same account within two hours where the
          // read named none; and the findings accepted in their reviews.
          const { rows: kept } = await c.query('select min(at) as since from app.mcp_calls where project_id = $1', [project.uuid]);
          const since = kept[0].since;
          const { rows: reads } = since
            ? await c.query(
                `select w.card,
                   exists (select 1 from app.mcp_calls m
                           where m.project_id = w.project_id and m.tool = 'get_project' and m.at <= w.first_at and m.at > w.first_at - interval '12 hours'
                             and ((m.session <> '' and m.session = w.holder and m.harness = w.harness and m.model = w.model)
                               or (m.session = '' and m.user_id = w.worked_by and m.at > w.first_at - interval '2 hours'))) as read_first,
                   -- Whether that session ran Mem-Island's hooks (MI-120): one of its calls carried them.
                   exists (select 1 from app.mcp_calls m
                           where m.project_id = w.project_id and m.hooks <> '' and m.session <> '' and m.session = w.holder
                             and m.harness = w.harness and m.model = w.model and m.at <= w.last_at + interval '1 hour') as hooks
                 from app.card_workers w where w.project_id = $1 and w.card = any($2::int[]) and w.first_at >= $3`,
                [project.uuid, numbers, since],
              )
            : { rows: [] };
          const { rows: accepted } = await c.query(
            `select rc.card, count(*) filter (where f.state = 'accepted')::int as accepted
             from app.review_cards rc
             join app.reviews r on r.project_id = rc.project_id and r.number = rc.review and r.deleted_at is null
             join app.review_findings f on f.project_id = rc.project_id and f.review = rc.review
             where rc.project_id = $1 and rc.card = any($2::int[]) group by rc.card`,
            [project.uuid, numbers],
          );
          figures.push(periodFigures(period, { done, workers, moves, reviews, findings, repeated: links[0].n, memory, since, reads, accepted, prefix: project.prefix }));
        }
        return figures;
      });
    },

    /**
     * An MCP call on a project, kept for Insights (MI-25, 041_mcp_calls.sql): its tool, the caller
     * and its credential, and the agent's harness, model and session when the call named them, with
     * the machine and the hooks that Mem-Island's hooks put in it (MI-120, 065_mcp_call_machine.sql).
     */
    async logCall(as, { project, tool, agent = null }) {
      if (!PROJECT_ID.test(project ?? '')) return;
      await run(as, (c) =>
        c.query(
          `insert into app.mcp_calls (tenant_id, project_id, tool, user_id, credential, harness, model, session, machine, machine_name, os, hooks)
           select p.tenant_id, p.id, $2, app.uid(), $3, $4, $5, $6, $7, $8, $9, $10 from app.projects p where p.tenant_id = app.tid() and p.slug = $1 and app.can_read(p.id)`,
          [project, tool, as.signature?.credential ?? null, agent?.harness ?? '', agent?.model ?? '', agent?.session ?? '',
           agent?.machine ?? '', agent?.machineName ?? '', agent?.os ?? '', agent?.hooks ?? ''],
        ),
      );
    },

    /**
     * What changed that concerns a session since the board last told it (ADR-29, MI-155,
     * cloud/changes.mjs), and its cursor moved on: { changes: [{ at, key, line }], more, first? }.
     */
    async sessionChanges(as, id, session, options = {}) {
      if (typeof session !== 'string' || !session.trim()) return { changes: [], more: 0 };
      return run(as, async (c) => sessionChanges(c, await projectBySlug(c, id), session.trim().slice(0, 80), options));
    },

    /** How many calls of a tool a session made on a project before (MI-122: get_project's offer of the hooks, once). */
    async sessionCalls(as, project, session, tool) {
      if (!PROJECT_ID.test(project ?? '')) return 0;
      return run(as, async (c) => {
        const { rows } = await c.query(
          `select count(*)::int as n from app.mcp_calls m join app.projects p on p.id = m.project_id
           where p.tenant_id = app.tid() and p.slug = $1 and m.session = $2 and m.tool = $3`,
          [project, session, tool],
        );
        return rows[0]?.n ?? 0;
      });
    },

    /** What the project's agents read (core/board.mjs, AGENT_PARTS): MCP asks before each tool. */
    /**
     * A project's export, for its owner to take it and leave (MI-9): its files (cloud/export.mjs)
     * in one .zip, under <project>/, as bin/import.mjs reads a folder of projects; and its name.
     */
    async exportProject(as, id) {
      const project = await run(as, async (c) => {
        const found = await projectBySlug(c, id);
        needOwner(found);
        return found;
      });
      const files = await exportProject(db, project.uuid);
      return { name: `${project.id}-${new Date().toISOString().slice(0, 10)}.zip`, data: zip(files) };
    },

    async agentAccess(as, id) {
      return run(as, async (c) => (await projectBySlug(c, id)).agentAccess);
    },

    /**
     * Refused (read_only) unless the user may change the project: asked before work that costs, a
     * model's summary. Gives back what that work needs of it: its language.
     */
    async needWrite(as, id) {
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        return { language: project.language };
      });
    },

    /** A project as the page reads it; with `page`, with what is the page's alone: its first hour's steps, and its decisions' categories (MI-93). */
    async getProject(as, id, { page = false } = {}) {
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        return {
          project: { ...publicProject(project), members: await memberCount(c, project), ...(page ? { start: await startOf(c, project) } : {}) },
          ...(page ? { adrCategories: await categories.adrCategories(c, project) } : {}),
          cards: await liveCards(c, project),
          files: await listFiles(c, project),
          documents: await listDocuments(c, project),
          folders: await listFolders(c, project),
          adrs: await adrRows(c, project),
          reviews: await reviewRows(c, project),
          skills: await skillRows(c, project),
          problems: [],
        };
      });
    },

    async createProject(as, input) {
      // A token for some projects makes no other (app.projects_create says so too).
      if (as.projects) throw new HttpError(403, 'token_limited');
      if (!input || typeof input !== 'object') throw new HttpError(400, 'invalid_body');
      const name = oneLine(input.name ?? '', 80, 'invalid_name');
      if (!name) throw new HttpError(400, 'invalid_name');
      const prefix = typeof input.prefix === 'string' ? input.prefix.trim().toUpperCase() : '';
      if (!PREFIX.test(prefix)) throw new HttpError(400, 'invalid_prefix');
      const id = typeof input.id === 'string' && input.id ? input.id : slug(name) || prefix.toLowerCase();
      if (!PROJECT_ID.test(id)) throw new HttpError(400, 'invalid_project_id');
      const project = {
        id,
        name,
        prefix,
        description: oneLine(input.description ?? '', 500, 'invalid_description'),
        tags: input.tags === undefined ? [] : tagsInput(input.tags),
        columns: input.columns === undefined ? defaultColumns() : columnsInput(input.columns),
        agentAccess: agentAccessInput(input.agentAccess ?? {}),
        // What agents write on its board is written in it (MI-21): the page proposes the browser's.
        language: input.language === undefined ? LANGUAGE : languageInput(input.language),
      };
      return run(as, async (c) => {
        const taken = await c.query('select 1 from app.projects where tenant_id = app.tid() and slug = $1', [id]);
        // A project the user cannot see may hold the name too: the unique key says so.
        if (taken.rows.length) throw new HttpError(409, 'project_exists');
        // The new row is not readable until its owner is a member: no RETURNING, the id is made here.
        const uuid = randomUUID();
        try {
          await c.query(
            `insert into app.projects (id, tenant_id, slug, name, prefix, description, tags, columns, agent_access, language)
             values ($1, app.tid(), $2, $3, $4, $5, $6, $7, $8, $9)`,
            [
              uuid,
              id,
              name,
              prefix,
              project.description,
              JSON.stringify(project.tags),
              JSON.stringify(columnsForFile(project.columns)),
              JSON.stringify(agentAccessForFile(project.agentAccess)),
              project.language,
            ],
          );
        } catch (err) {
          if (err.code === '23505') throw new HttpError(409, 'project_exists');
          throw err;
        }
        await c.query("insert into app.project_members (tenant_id, project_id, user_id, role) values (app.tid(), $1, app.uid(), 'owner')", [uuid]);
        return project;
      });
    },

    /**
     * Deletes the project and everything of it (MI-40): one of its owners, on the page alone, naming it
     * again (`confirm`). In a read-only workspace too: what is theirs is theirs to erase.
     */
    async deleteProject(as, id, input) {
      if (as.via !== 'page') throw new HttpError(403, 'page_only');
      if (!input || typeof input !== 'object' || input.confirm !== id) throw new HttpError(400, 'confirm_project');
      return run({ ...as, account: true }, async (c) => {
        const project = await projectBySlug(c, id);
        needOwner(project);
        // Its other members hear of it (MI-44), by the email they had in it.
        const { rows: members } = await c.query(
          'select u.email, u.name from app.project_members m join app.users u on u.id = m.user_id where m.project_id = $1 and m.user_id <> app.uid()',
          [project.uuid],
        );
        const { rows: about } = await c.query(
          'select (select name from app.tenants where id = app.tid()) as workspace, (select json_build_object(\'email\', email, \'name\', name) from app.users where id = app.uid()) as by',
        );
        await c.query('select app.delete_project($1)', [project.uuid]);
        return { deleted: project.id, told: { project: project.name, workspace: about[0].workspace, by: about[0].by, members } };
      });
    },

    /** Its owners close a project's Get started checklist before its steps are done (MI-46). */
    async closeGetStarted(as, id) {
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needOwner(project);
        await c.query("update app.projects set get_started = jsonb_build_object('closed', now(), 'by', app.uid()) where id = $1", [project.uuid]);
        return startOf(c, project);
      });
    },

    async updateProject(as, id, input) {
      if (!input || typeof input !== 'object') throw new HttpError(400, 'invalid_body');
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needOwner(project);
        if ('name' in input) {
          project.name = oneLine(input.name, 80, 'invalid_name');
          if (!project.name) throw new HttpError(400, 'invalid_name');
        }
        if ('description' in input) project.description = oneLine(input.description, 500, 'invalid_description');
        if ('tags' in input) project.tags = tagsInput(input.tags);
        if ('agentAccess' in input) project.agentAccess = agentAccessInput(input.agentAccess, project.agentAccess);
        if ('releaseNotes' in input) project.releaseNotes = releaseNotesInput(input.releaseNotes, project.releaseNotes);
        if ('related' in input) project.related = relatedInput(input.related, project.related);
        if ('reviewLinks' in input) project.reviewLinks = reviewLinksInput(input.reviewLinks, project.reviewLinks);
        if ('memoryAssist' in input) project.memoryAssist = memoryAssistInput(input.memoryAssist, project.memoryAssist);
        if ('language' in input) project.language = languageInput(input.language);
        if ('memory' in input) project.memory = memoryInput(input.memory, project.memory);
        if ('columns' in input) {
          const columns = columnsInput(input.columns, project.columns);
          const cards = await liveCards(c, project);
          for (const { card, change } of planColumnMoves(project, columns, input.moves, cards, today(as.timeZone))) {
            const number = cardNumber(project, card.key);
            const saved = { ...card, ...change, updated: now() };
            await c.query('update app.cards set status = $3, ord = $4, done = $5, updated = $6 where project_id = $1 and number = $2', [
              project.uuid,
              number,
              saved.status,
              saved.order,
              saved.done,
              saved.updated,
            ]);
          }
          project.columns = columns;
        }
        await c.query(
          'update app.projects set name = $2, description = $3, tags = $4, columns = $5, agent_access = $6, release_notes = $7, related = $8, memory = $9, review_links = $10, language = $11, memory_assist = $12 where id = $1',
          [
          project.uuid,
          project.name,
          project.description,
          JSON.stringify(project.tags),
          JSON.stringify(columnsForFile(project.columns)),
          JSON.stringify(agentAccessForFile(project.agentAccess)),
          JSON.stringify(releaseNotesForFile(project.releaseNotes)),
          JSON.stringify(relatedForFile(project.related)),
          JSON.stringify(memoryForFile(project.memory)),
          JSON.stringify(reviewLinksForFile(project.reviewLinks)),
          project.language,
          JSON.stringify(memoryAssistForFile(project.memoryAssist)),
        ]);
        const { role, ...saved } = publicProject(project);
        return saved;
      });
    },

    /** A new card; an agent's goes to Proposed, whatever column it named, for people to sort. */
    async createCard(as, id, input) {
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        const fields = cardInput(input, { partial: false, statuses: statusesOf(project) });
        if (byAgent(as)) fields.status = 'proposed';
        if ('entities' in input) fields.entities = input.entities;
        if ('carriesOut' in input) fields.carriesOut = input.carriesOut;
        // Whom it waits on, when it starts in Waiting (MI-72).
        if ('waitingOn' in input) fields.waitingOn = await memberOf(c, project, input.waitingOn);
        return insertCard(c, as, project, fields);
      });
    },

    /**
     * Changes a card. With `base` (the `updated` the page read), a card changed meanwhile,
     * by someone else or an agent, is not overwritten.
     */
    async updateCard(as, id, key, input) {
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        const number = cardNumber(project, key);
        const fields = cardInput(input, { partial: true, statuses: statusesOf(project) });
        const { rows } = await c.query(
          'select * from app.cards where project_id = $1 and number = $2 and deleted_at is null for update',
          [project.uuid, number],
        );
        if (!rows.length) throw new HttpError(404, 'card_not_found');
        const card = cardFromRow(rows[0], project);
        if (typeof input.base === 'string' && input.base !== rows[0].updated) throw new HttpError(409, 'card_changed');
        // Nothing of a card still proposed is called done by an agent (MI-83): people accept it first; the page ticks all the same.
        if (byAgent(as) && card.status === 'proposed' && (fields.criteria ?? []).some((line) => line.done && !card.criteria.some((b) => b.text === line.text && b.done))) {
          throw new HttpError(409, 'card_proposed', { hint: PROPOSED_TICK_HINT });
        }
        if ('criteria' in fields) fields.criteria = ticked(card.criteria, fields.criteria, as.via);
        // An agent does not finish a card while a line of what done means is open; the page does.
        if (byAgent(as) && fields.status === 'done' && card.status !== 'done') {
          const open = (fields.criteria ?? card.criteria).filter((c) => !c.done).map((c) => c.text);
          if (open.length) throw new HttpError(409, 'criteria_open', { open });
        }
        // Proposed is for people to sort: an agent moves no card into it or out of it.
        if (byAgent(as) && fields.status && fields.status !== card.status && (card.status === 'proposed' || fields.status === 'proposed')) {
          throw new HttpError(409, 'card_proposed', { hint: PROPOSED_HINT });
        }
        // An agent does not start or finish a card that waits on others; the page moves it all the same.
        if (byAgent(as) && (fields.status === 'doing' || fields.status === 'done') && fields.status !== card.status) {
          const waiting = await waitsOn(c, project, number);
          if (waiting.length) throw new HttpError(409, 'card_blocked', { waitsOn: waiting });
        }
        if (fields.status === 'done' && card.status !== 'done') {
          // A reviewed card waits for every finding of its reviews to be triaged (also app.cards_done_guard).
          const { rows: waiting } = await c.query(
            `select f.review, f.number from app.review_cards x
             join app.reviews r on r.project_id = x.project_id and r.number = x.review and r.deleted_at is null
             join app.review_findings f on f.project_id = r.project_id and f.review = r.number and f.state = 'untriaged'
             where x.project_id = $1 and x.card = $2 order by f.review, f.number`,
            [project.uuid, number],
          );
          if (waiting.length) throw new HttpError(409, 'findings_untriaged', { findings: waiting.map((f) => `CR-${f.review} #${f.number}`) });
        }
        if (fields.status && fields.status !== card.status && !('order' in fields)) {
          const others = (await liveCards(c, project)).filter((other) => other.key !== key);
          fields.order = orderAtEnd(others, fields.status);
        }
        if (fields.status && fields.status !== card.status) {
          fields.done = fields.status === 'done' ? today(as.timeZone) : '';
          fields.started = startedOn(card, fields.status, today(as.timeZone));
          // Done ends an agent's hold on it.
          if (fields.status === 'done') await c.query('delete from app.card_claims where project_id = $1 and number = $2', [project.uuid, number]);
        }
        // The entities it is about, the whole list (MI-87), before the card itself: its version has them (055_entity_refs.sql).
        if ('entities' in input) await entities.setCardEntities(c, as, project, number, input.entities);
        // The fields of them it carries out, the whole list (MI-89): an entity it names there is one it is about.
        const carriesOut = 'carriesOut' in input ? await entities.setCardFields(c, as, project, number, input.carriesOut) : null;
        // Its entities as they now are, when this change may have changed them: no longer about one, its fields went with it.
        const about = 'entities' in input || carriesOut ? { entities: await entities.cardEntities(c, project, number) } : null;
        if (about && !carriesOut) about.carriesOut = await entities.carriedOut(c, project, number);
        const next = { ...card, ...fields, updated: now() };
        // Whom it waits on (ADR-4, MI-72): as given; else, an agent's move into Waiting names the
        // person whose credential it works with; else as it was. Postgres forgets it out of Waiting.
        const waitingOn =
          'waitingOn' in input
            ? await memberOf(c, project, input.waitingOn)
            : as.via === 'mcp' && next.status === 'waiting' && card.status !== 'waiting' && as.userId
              ? as.userId
              : rows[0].waiting_on;
        const { rows: saved } = await c.query(
          `update app.cards set title = $3, status = $4, tag = $5, card_group = $6, ord = $7, done = $8, body = $9, updated = $10,
             started = $11, due = $12, repeat = $13, criteria = $14, scope = $15, waiting_on = $16
           where project_id = $1 and number = $2 returning *`,
          [
            project.uuid,
            number,
            next.title,
            next.status,
            next.tag,
            next.group,
            next.order,
            next.done,
            next.body,
            next.updated,
            next.started,
            next.due,
            next.repeat ? JSON.stringify(next.repeat) : null,
            JSON.stringify(next.criteria ?? []),
            next.scope ?? [],
            waitingOn ?? null,
          ],
        );
        if (saved[0].waiting_on) saved[0].waiting = await waitingRow(c, project, number);
        // A change of its entities alone is a version too: written now, so that the answer is signed with it.
        if (about) await c.query('set constraints app.card_entities_revision immediate');
        const signed = await lastChange(c, project, number);
        // Done, a repeating card makes the next one in To do, once: due a repeat after its due
        // day, or after today when it had none.
        if (next.repeat && next.status === 'done' && card.status !== 'done') {
          const { rows: made } = await c.query('select 1 from app.cards where project_id = $1 and follows = $2', [project.uuid, number]);
          if (!made.length) {
            await insertCard(c, as, project, {
              title: next.title,
              tag: next.tag,
              group: next.group,
              body: next.body,
              due: addRepeat(next.due || next.done, next.repeat),
              repeat: next.repeat,
              // Its criteria again, none ticked.
              criteria: (next.criteria ?? []).map((c) => ({ text: c.text, done: false })),
              follows: number,
              // About the same entities.
              entities: (
                await c.query(
                  `select x.entity from app.card_entities x join app.entities e on e.project_id = x.project_id and e.id = x.entity
                   where x.project_id = $1 and x.card = $2 and e.deleted_at is null`,
                  [project.uuid, number],
                )
              ).rows.map((r) => r.entity),
            });
          }
        }
        return { ...cardFromRow(saved[0], project), signed, ...(about ?? {}), ...(carriesOut ? { carriesOut } : {}) };
      });
    },

    /** Keeps the card, marked deleted, as the local board keeps it in deleted/. */
    async deleteCard(as, id, key) {
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        const number = cardNumber(project, key);
        const { rows } = await c.query(
          'update app.cards set deleted_at = now() where project_id = $1 and number = $2 and deleted_at is null returning *',
          [project.uuid, number],
        );
        if (!rows.length) throw new HttpError(404, 'card_not_found');
      });
    },

    // -----------------------------------------------------------------------
    // A card's thread, and an agent's hold on a card.

    async cardComments(as, id, key, limit = 200) {
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        const number = await liveCardNumber(c, project, key);
        const { rows } = await c.query(
          `select * from (
             select k.*, u.name as author_name, u.email as author_email, k.author = app.uid() as you
             from app.card_comments k left join app.users u on u.id = k.author
             where k.project_id = $1 and k.number = $2 and k.deleted_at is null order by k.created desc limit $3) latest
           order by created`,
          [project.uuid, number, limit],
        );
        return rows.map(commentFromRow);
      });
    },

    async addComment(as, id, key, input) {
      const body = typeof input?.body === 'string' ? input.body.replace(/\r\n?/g, '\n').trim() : '';
      if (!body) throw new HttpError(400, 'invalid_comment');
      if (Buffer.byteLength(body, 'utf8') > COMMENT_MAX) throw new HttpError(413, 'comment_too_large');
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        const number = await liveCardNumber(c, project, key);
        const commentId = randomUUID();
        const via = ['page', 'mcp', 'cli'].includes(as.via) ? as.via : 'cli';
        await c.query(
          'insert into app.card_comments (tenant_id, project_id, number, id, author, via, body) values (app.tid(), $1, $2, $3, app.uid(), $4, $5)',
          [project.uuid, number, commentId, via, body],
        );
        // The members it mentions (MI-73), but its author: each hears of it until they open the card.
        const { rows: members } = await c.query(
          'select u.id, u.name, u.email from app.project_members m join app.users u on u.id = m.user_id where m.project_id = $1',
          [project.uuid],
        );
        const mentioned = mentionsIn(body, members).filter((member) => member !== as.userId);
        if (mentioned.length) {
          await c.query(
            `insert into app.comment_mentions (tenant_id, project_id, card, comment, member, mentioned_by, via)
             select app.tid(), $1, $2, $3, unnest($4::uuid[]), app.uid(), $5`,
            [project.uuid, number, commentId, mentioned, via],
          );
        }
        const { rows } = await c.query(
          `select k.*, u.name as author_name, u.email as author_email, true as you
           from app.card_comments k left join app.users u on u.id = k.author where k.project_id = $1 and k.id = $2`,
          [project.uuid, commentId],
        );
        const named = members.filter((m) => mentioned.includes(m.id)).map((m) => m.name || m.email);
        return { ...commentFromRow(rows[0]), ...(named.length ? { mentions: named } : {}) };
      });
    },

    /** The user opened the card (MI-73): the comments that mention them leave their queue. */
    async cardSeen(as, id, key) {
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        const number = await liveCardNumber(c, project, key);
        const { rowCount } = await c.query(
          'update app.comment_mentions set seen_at = now() where project_id = $1 and card = $2 and member = app.uid() and seen_at is null',
          [project.uuid, number],
        );
        return { key, seen: rowCount };
      });
    },

    /** One's own comment only; it is kept, marked deleted. */
    async deleteComment(as, id, key, commentId) {
      if (!UUID.test(commentId ?? '')) throw new HttpError(404, 'comment_not_found');
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        const number = cardNumber(project, key);
        const { rowCount } = await c.query(
          'update app.card_comments set deleted_at = now() where project_id = $1 and number = $2 and id = $3 and author = app.uid() and deleted_at is null',
          [project.uuid, number, commentId],
        );
        if (!rowCount) throw new HttpError(404, 'comment_not_found');
      });
    },

    /**
     * An agent session takes the card: `holder` is the session's name for itself. Another
     * session's hold younger than four hours refuses it; the same holder's is renewed. With
     * its `harness` and `model`, the card keeps who worked on it (card_workers), so that a
     * review by the same model can say so.
     */
    /**
     * The cards a card waits on, all of them (`keys` replaces the list): live cards of its
     * project, never itself, and never one that waits on it (app.card_blockers_no_cycle). A
     * blocker deleted from the page is left as it is, to hold the card again if it comes back.
     */
    async setBlockers(as, id, key, keys) {
      if (!Array.isArray(keys) || keys.length > BLOCKERS_MAX || keys.some((k) => typeof k !== 'string')) throw new HttpError(400, 'invalid_blockers');
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        const number = await liveCardNumber(c, project, key);
        const wanted = new Set();
        for (const k of keys) {
          const blocker = cardNumber(project, k.trim().toUpperCase());
          if (blocker === number) throw new HttpError(400, 'invalid_blockers', { key: k });
          wanted.add(blocker);
        }
        if (wanted.size) {
          const { rows } = await c.query('select number from app.cards where project_id = $1 and number = any($2) and deleted_at is null', [project.uuid, [...wanted]]);
          const live = new Set(rows.map((r) => r.number));
          const missing = [...wanted].filter((n) => !live.has(n));
          if (missing.length) throw new HttpError(404, 'card_not_found', { keys: missing.map((n) => `${project.prefix}-${n}`) });
        }
        const { rows: had } = await c.query(
          `select b.blocker from app.card_blockers b join app.cards x on x.project_id = b.project_id and x.number = b.blocker
           where b.project_id = $1 and b.card = $2 and x.deleted_at is null`,
          [project.uuid, number],
        );
        const current = new Set(had.map((r) => r.blocker));
        const gone = [...current].filter((n) => !wanted.has(n));
        if (gone.length) await c.query('delete from app.card_blockers where project_id = $1 and card = $2 and blocker = any($3)', [project.uuid, number, gone]);
        for (const blocker of [...wanted].filter((n) => !current.has(n)).sort((a, b) => a - b)) {
          await c.query('insert into app.card_blockers (tenant_id, project_id, card, blocker, added_by, via) values (app.tid(), $1, $2, $3, app.uid(), $4)', [
            project.uuid,
            number,
            blocker,
            as.via,
          ]);
        }
        return (await liveCards(c, project)).find((card) => card.key === `${project.prefix}-${number}`);
      });
    },

    async claimCard(as, id, key, input) {
      const holder = oneLine(input?.holder ?? '', 80, 'invalid_holder');
      if (!holder) throw new HttpError(400, 'invalid_holder');
      const note = oneLine(input?.note ?? '', 200, 'invalid_note');
      const harness = oneLine(input?.harness ?? '', 40, 'invalid_harness');
      const model = oneLine(input?.model ?? '', 80, 'invalid_model');
      // Where it works (MI-109): its branch, and a worktree or sandbox when it has one.
      const branch = oneLine(input?.branch ?? '', 200, 'invalid_branch');
      const worktree = oneLine(input?.worktree ?? '', 200, 'invalid_worktree');
      if (harness && !model) throw new HttpError(400, 'invalid_model');
      if (model && !harness) throw new HttpError(400, 'invalid_harness');
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        const number = await liveCardNumber(c, project, key);
        const { rows } = await c.query(
          `select holder, at, at > now() - ${CLAIM_HOURS} as fresh from app.card_claims where project_id = $1 and number = $2 for update`,
          [project.uuid, number],
        );
        if (rows[0]?.fresh && rows[0].holder !== holder) {
          throw new HttpError(409, 'card_claimed', { holder: rows[0].holder, since: rows[0].at.toISOString() });
        }
        // Nobody takes a card that waits on others: they are done first.
        const waiting = await waitsOn(c, project, number);
        if (waiting.length) throw new HttpError(409, 'card_blocked', { waitsOn: waiting });
        // Nor one still proposed: people take it into To do first.
        const { rows: status } = await c.query('select status from app.cards where project_id = $1 and number = $2', [project.uuid, number]);
        if (status[0]?.status === 'proposed') throw new HttpError(409, 'card_proposed', { hint: PROPOSED_HINT });
        await c.query(
          `insert into app.card_claims (tenant_id, project_id, number, claimed_by, holder, note, branch, worktree)
           values (app.tid(), $1, $2, app.uid(), $3, $4, $5, $6)
           on conflict (project_id, number) do update set claimed_by = app.uid(), holder = excluded.holder, note = excluded.note,
             branch = excluded.branch, worktree = excluded.worktree, at = now()`,
          [project.uuid, number, holder, note, branch, worktree],
        );
        if (harness) {
          await c.query(
            `insert into app.card_workers (tenant_id, project_id, card, harness, model, holder, worked_by) values (app.tid(), $1, $2, $3, $4, $5, app.uid())
             on conflict (project_id, card, harness, model) do update set holder = excluded.holder, worked_by = app.uid(), last_at = now()`,
            [project.uuid, number, harness, model, holder],
          );
        }
        // The live cards that touch what this one touches (MI-110): a warning, never a refusal.
        const cards = await liveCards(c, project);
        const card = cards.find((k) => k.key === `${project.prefix}-${number}`);
        const overlaps = overlapsOf(card, cards);
        return {
          key,
          holder,
          note,
          ...(overlaps.length ? { overlaps } : {}),
          ...(card?.scope?.length ? {} : { noScope: NO_SCOPE }),
          ...(branch ? { branch } : {}),
          ...(worktree ? { worktree } : {}),
          ...(harness ? { harness, model } : {}),
          at: new Date().toISOString(),
        };
      });
    },

    /** Lets the card go: the holder's own, or anyone's when `holder` is not given (the page's Release). */
    async releaseCard(as, id, key, input = {}) {
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        const number = cardNumber(project, key);
        const holder = typeof input.holder === 'string' && input.holder.trim() ? input.holder.trim() : null;
        const { rowCount } = await c.query(
          `delete from app.card_claims where project_id = $1 and number = $2 and ($3::text is null or holder = $3 or at <= now() - ${CLAIM_HOURS})`,
          [project.uuid, number, holder],
        );
        if (!rowCount && holder) {
          const { rows } = await c.query('select holder from app.card_claims where project_id = $1 and number = $2', [project.uuid, number]);
          if (rows.length) throw new HttpError(409, 'card_claimed', { holder: rows[0].holder });
        }
        return { key, released: true };
      });
    },

    // -----------------------------------------------------------------------
    // Deleted cards, documents and entities, and bringing them back.

    async listDeleted(as, id) {
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        const { rows: cards } = await c.query(
          'select number, title, status, deleted_at from app.cards where project_id = $1 and deleted_at is not null order by deleted_at desc',
          [project.uuid],
        );
        const { rows: docs } = await c.query(
          'select id, name, deleted_at from app.documents where project_id = $1 and deleted_at is not null order by deleted_at desc',
          [project.uuid],
        );
        return {
          cards: cards.map((r) => ({ key: `${project.prefix}-${r.number}`, title: r.title, status: r.status, deleted: r.deleted_at.toISOString() })),
          documents: docs.map((r) => ({ id: r.id, name: r.name, deleted: r.deleted_at.toISOString() })),
          entities: await entities.deletedEntities(c, project),
        };
      });
    },

    /** A deleted card back on the board, where it was (a column gone sends it to To do). */
    async restoreCard(as, id, key) {
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        const number = cardNumber(project, key);
        const { rows } = await c.query('select * from app.cards where project_id = $1 and number = $2 and deleted_at is not null for update', [
          project.uuid,
          number,
        ]);
        if (!rows.length) throw new HttpError(404, 'card_not_found');
        const status = statusesOf(project).includes(rows[0].status) ? rows[0].status : 'todo';
        const others = await liveCards(c, project);
        const { rows: saved } = await c.query(
          'update app.cards set deleted_at = null, status = $3, ord = $4, updated = $5 where project_id = $1 and number = $2 returning *',
          [project.uuid, number, status, orderAtEnd(others, status), now()],
        );
        return { ...cardFromRow(saved[0], project), signed: await lastChange(c, project, number) };
      });
    },

    /**
     * A card's versions (035_card_revisions.sql), the latest first: each whole, with what it
     * changed from the one before it and how many lines of its text, a page of them (after the
     * version `before`, when given), and whether there are more.
     */
    async cardVersions(as, id, key, { before = null } = {}) {
      const after = before === null || before === '' ? null : revisionNumber(before, 'version_not_found');
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        const number = cardNumber(project, key);
        const { rows: found } = await c.query('select 1 from app.cards where project_id = $1 and number = $2', [project.uuid, number]);
        if (!found.length) throw new HttpError(404, 'card_not_found');
        const { rows, more } = revisionPage(
          (
            await c.query(
              `select * from (
                 select v.id, v.at, v.via, v.card, v.signature, lag(v.card) over (order by v.id) as was, u.name, u.email
                 from app.card_revisions v left join app.users u on u.id = v.actor
                 where v.project_id = $1 and v.number = $2) r
               where $3::bigint is null or r.id < $3 order by r.id desc limit $4`,
              [project.uuid, number, after, REVISIONS_PAGE + 1],
            )
          ).rows,
        );
        // Its entities by name, whatever became of them since.
        const names = await entities.entityNames(c, project, rows.flatMap((r) => [...(r.card?.entities ?? []), ...(r.was?.entities ?? [])]));
        return { versions: rows.map((r) => cardVersionOut(r, names)), more };
      });
    },

    /**
     * A card's trail (MI-100, cloud/trail.mjs): the agents' sessions that changed it, and what each
     * changed elsewhere in the project while it held the card. For the page alone: MCP's get_card
     * does not give it, so no agent reads through it a review or a part kept from agents.
     */
    async cardTrail(as, id, key) {
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        const number = cardNumber(project, key);
        const { rows } = await c.query(
          `select least((select min(at) from app.card_revisions where project_id = $1 and number = $2 and via = 'mcp'),
                        (select min(created) from app.card_comments where project_id = $1 and number = $2 and via = 'mcp')) as since,
                  exists (select 1 from app.cards where project_id = $1 and number = $2) as found`,
          [project.uuid, number],
        );
        if (!rows[0].found) throw new HttpError(404, 'card_not_found');
        if (!rows[0].since) return { sessions: [] };
        const changes = await signedChanges(c, [project.uuid], { since: rows[0].since });
        return { sessions: cardTrail(changes, project.uuid, number, (_, n) => `${project.prefix}-${n}`) };
      });
    },

    /**
     * Brings back a card's text as a version had it: its title, text, tag, group, due day, repeat
     * and criteria, and the entities it named that are still there (a version from before cards
     * named any leaves them as they are). It stays in its column, and the change is a version of
     * its own.
     */
    async restoreCardVersion(as, id, key, n) {
      const number = revisionNumber(n, 'version_not_found');
      const { card, live } = await run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        const { rows } = await c.query('select card from app.card_revisions where project_id = $1 and number = $2 and id = $3', [
          project.uuid,
          cardNumber(project, key),
          number,
        ]);
        if (!rows.length) throw new HttpError(404, 'version_not_found');
        const had = Array.isArray(rows[0].card.entities) ? rows[0].card.entities.filter((e) => UUID.test(e ?? '')) : null;
        const { rows: still } = had?.length
          ? await c.query('select id from app.entities where project_id = $1 and deleted_at is null and id = any ($2::uuid[])', [project.uuid, had])
          : { rows: [] };
        return { card: rows[0].card, live: had && still.map((e) => e.id) };
      });
      if (card.deleted) throw new HttpError(409, 'version_deleted');
      const fields = { title: card.title, body: card.body ?? '', tag: card.tag ?? '', group: card.group ?? '', due: card.due ?? '', repeat: card.repeat ?? null };
      if (Array.isArray(card.criteria)) fields.criteria = card.criteria.map((x) => ({ text: x.text, done: Boolean(x.done) }));
      // Its scope as that version had it (MI-110); none before the scope was kept.
      fields.scope = Array.isArray(card.scope) ? card.scope.filter((x) => typeof x === 'string') : [];
      if (live) fields.entities = live;
      return this.updateCard(as, id, key, fields);
    },

    /** A deleted document back in the Files; under "(restored)" when its name was taken since. */
    async restoreDocument(as, id, docId) {
      if (!UUID.test(docId ?? '')) throw new HttpError(404, 'document_not_found');
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        const { rows } = await c.query('select id, name, folder from app.documents where project_id = $1 and id = $2 and deleted_at is not null for update', [
          project.uuid,
          docId,
        ]);
        if (!rows.length) throw new HttpError(404, 'document_not_found');
        let name = rows[0].name;
        for (let n = 1; await nameTaken(c, project, name, docId, rows[0].folder); n += 1) name = `${rows[0].name} (restored${n > 1 ? ` ${n}` : ''})`.slice(0, 120);
        const updated = now();
        await c.query('update app.documents set deleted_at = null, name = $3, updated = $4 where project_id = $1 and id = $2', [project.uuid, docId, name, updated]);
        return { id: docId, name, updated };
      });
    },

    // -----------------------------------------------------------------------
    // Documents: the project's Markdown files.

    async listDocuments(as, id) {
      return run(as, async (c) => listDocuments(c, await projectBySlug(c, id)));
    },

    async listFolders(as, id) {
      return run(as, async (c) => listFolders(c, await projectBySlug(c, id)));
    },

    async getDocument(as, id, docId) {
      return run(as, async (c) => documentOut(await documentRow(c, await projectBySlug(c, id), docId)));
    },

    async createDocument(as, id, input) {
      if (!input || typeof input !== 'object') throw new HttpError(400, 'invalid_body');
      const name = documentName(input.name);
      const body = documentBody(input.body ?? '');
      const description = documentDescription(input.description);
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        const folder = (await folderOf(c, project, input)) ?? null;
        if (await nameTaken(c, project, name, null, folder)) throw new HttpError(409, 'document_exists');
        await checkBrief(c, as, project, name, folder, body);
        const doc = { id: randomUUID(), name, body, created: now(), updated: now() };
        await c.query(
          `insert into app.documents (tenant_id, project_id, id, name, body, created, updated, folder, description)
           values (app.tid(), $1, $2, $3, $4, $5, $6, $7, $8)`,
          [project.uuid, doc.id, doc.name, doc.body, doc.created, doc.updated, folder, description],
        );
        return documentOut(await documentRow(c, project, doc.id));
      });
    },

    /**
     * Renames a document or replaces its text. With `base` (the `updated` the page read), a
     * document changed meanwhile, in another window or by an agent, is not overwritten.
     */
    async updateDocument(as, id, docId, input) {
      if (!input || typeof input !== 'object') throw new HttpError(400, 'invalid_body');
      const name = 'name' in input ? documentName(input.name) : null;
      const body = 'body' in input ? documentBody(input.body) : null;
      const description = 'description' in input ? documentDescription(input.description) : null;
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        const doc = await documentRow(c, project, docId, true);
        if (typeof input.base === 'string' && input.base !== doc.updated) throw new HttpError(409, 'document_changed');
        const moved = await folderOf(c, project, input);
        const folder = moved === undefined ? doc.folder : moved;
        const renamed = name ?? doc.name;
        if ((renamed !== doc.name || folder !== doc.folder) && (await nameTaken(c, project, renamed, doc.id, folder))) throw new HttpError(409, 'document_exists');
        const next = { ...doc, name: renamed, folder, body: body ?? doc.body, updated: now() };
        // Only what is written now is held to it: a text it was already (renaming, moving) is not.
        if (body !== null) await checkBrief(c, as, project, next.name, next.folder, next.body);
        await c.query('update app.documents set name = $3, body = $4, updated = $5, folder = $6, description = $7 where project_id = $1 and id = $2', [
          project.uuid,
          doc.id,
          next.name,
          next.body,
          next.updated,
          next.folder,
          description ?? doc.description,
        ]);
        return documentOut(await documentRow(c, project, doc.id));
      });
    },

    /**
     * A summary in the project's memory (cloud/summary.mjs): the document of the folder Memory that
     * summarizes the source (`kind` "document" or "adr", its `id`), its text replaced if there is
     * one, else a new one named `name` (with a number if that name is taken). `updated` is the
     * source's when it was read, `model` the one that wrote it. A summary moved out of Memory names
     * its source no more (033_summaries_in_memory.sql), so the next one is written in Memory.
     */
    async writeSummary(as, id, { kind, id: sourceId, name, body, updated, model }) {
      const text = documentBody(body);
      const summaryOf = { kind, id: String(sourceId), updated: String(updated), model: String(model).slice(0, 120), at: new Date().toISOString() };
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        const { rows } = await c.query(
          `select id from app.documents where project_id = $1 and deleted_at is null and summary_of ->> 'kind' = $2 and summary_of ->> 'id' = $3 for update`,
          [project.uuid, kind, summaryOf.id],
        );
        if (rows.length) {
          await c.query('update app.documents set body = $3, summary_of = $4, updated = $5 where project_id = $1 and id = $2', [project.uuid, rows[0].id, text, summaryOf, now()]);
          return documentOut(await documentRow(c, project, rows[0].id));
        }
        const folder = await folderOf(c, project, { folderName: MEMORY_FOLDER });
        const base = documentName(String(name).slice(0, 120));
        let named = base;
        for (let n = 2; await nameTaken(c, project, named, null, folder); n += 1) named = `${base.slice(0, 115)} ${n}`;
        const doc = { id: randomUUID(), created: now() };
        await c.query(
          `insert into app.documents (tenant_id, project_id, id, name, body, created, updated, folder, summary_of)
           values (app.tid(), $1, $2, $3, $4, $5, $5, $6, $7)`,
          [project.uuid, doc.id, named, text, doc.created, folder, summaryOf],
        );
        return documentOut(await documentRow(c, project, doc.id));
      });
    },

    // Folders of Files: one level, each a thing of its own.

    async createFolder(as, id, input) {
      const name = folderName(input?.name);
      if (name.toLowerCase() === MEMORY_FOLDER.toLowerCase()) throw new HttpError(409, 'memory_folder');
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        const { rows: taken } = await c.query('select 1 from app.document_folders where project_id = $1 and lower(name) = lower($2)', [project.uuid, name]);
        if (taken.length) throw new HttpError(409, 'folder_exists');
        const folder = { id: randomUUID(), name };
        await c.query('insert into app.document_folders (tenant_id, project_id, id, name) values (app.tid(), $1, $2, $3)', [project.uuid, folder.id, name]);
        return folder;
      });
    },

    async renameFolder(as, id, folderId, input) {
      const name = folderName(input?.name);
      if (!UUID.test(folderId ?? '')) throw new HttpError(404, 'folder_not_found');
      if (name.toLowerCase() === MEMORY_FOLDER.toLowerCase()) throw new HttpError(409, 'memory_folder');
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        const { rows: taken } = await c.query('select 1 from app.document_folders where project_id = $1 and lower(name) = lower($2) and id <> $3', [
          project.uuid,
          name,
          folderId,
        ]);
        if (taken.length) throw new HttpError(409, 'folder_exists');
        const { rowCount } = await c.query('update app.document_folders set name = $3 where project_id = $1 and id = $2', [project.uuid, folderId, name]);
        if (!rowCount) throw new HttpError(404, 'folder_not_found');
        return { id: folderId, name };
      });
    },

    /**
     * Deletes a folder: its documents go out of it, to the Files in no folder; one whose name
     * is there already takes the folder's after it, "Notes (Reports)".
     */
    async deleteFolder(as, id, folderId) {
      if (!UUID.test(folderId ?? '')) throw new HttpError(404, 'folder_not_found');
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        const { rows } = await c.query('select id, name from app.document_folders where project_id = $1 and id = $2 for update', [project.uuid, folderId]);
        if (!rows.length) throw new HttpError(404, 'folder_not_found');
        if (rows[0].name.toLowerCase() === MEMORY_FOLDER.toLowerCase()) throw new HttpError(409, 'memory_folder');
        const { rows: docs } = await c.query('select id, name, deleted_at from app.documents where project_id = $1 and folder = $2 order by lower(name)', [
          project.uuid,
          folderId,
        ]);
        for (const doc of docs) {
          let name = doc.name;
          if (!doc.deleted_at) {
            for (let n = 1; await nameTaken(c, project, name, doc.id, null); n += 1) name = `${doc.name} (${rows[0].name}${n > 1 ? ` ${n}` : ''})`.slice(0, 120);
          }
          await c.query('update app.documents set folder = null, name = $3 where project_id = $1 and id = $2', [project.uuid, doc.id, name]);
        }
        await c.query('delete from app.document_folders where project_id = $1 and id = $2', [project.uuid, folderId]);
        return { deleted: folderId, moved: docs.filter((d) => !d.deleted_at).length };
      });
    },

    /** Keeps the document, marked deleted, as cards are kept. */
    async deleteDocument(as, id, docId) {
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        const doc = await documentRow(c, project, docId, true);
        await c.query('update app.documents set deleted_at = now() where project_id = $1 and id = $2', [project.uuid, doc.id]);
      });
    },

    // -----------------------------------------------------------------------
    // The memory's changes (migration 029): what changed in the documents of Memory, by whom,
    // and an undo.

    /**
     * The project's changes of the memory, the latest first, without their text, a page of them
     * (after the change `before`, when given) and whether there are more; and up to when the user
     * saw them.
     */
    async memoryChanges(as, id, { before = null } = {}) {
      const after = before === null || before === '' ? null : revisionNumber(before, 'memory_change_not_found');
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        const { rows, more } = revisionPage(await revisionRows(c, project, { memory: true, before: after }));
        const { rows: seen } = await c.query('select at from app.memory_seen where project_id = $1 and user_id = app.uid()', [project.uuid]);
        return { changes: rows.map((r) => memoryChangeOut(r)), seen: seen[0]?.at.toISOString() ?? null, more };
      });
    },

    /** One change of the memory, with the document's text as it was and became. */
    async memoryChange(as, id, n) {
      const number = revisionNumber(n, 'memory_change_not_found');
      return run(as, async (c) => {
        const [row] = await revisionRows(c, await projectBySlug(c, id), { memory: true, id: number, limit: 1 });
        if (!row) throw new HttpError(404, 'memory_change_not_found');
        return memoryChangeOut(row, { text: true });
      });
    },

    /**
     * A document's versions (migration 034): the revisions that made them, the latest first,
     * without their text, a page of them (after the revision `before`, when given) and whether
     * there are more. A deleted document keeps them, until it is deleted for good.
     */
    async documentVersions(as, id, docId, { before = null } = {}) {
      if (!UUID.test(docId ?? '')) throw new HttpError(404, 'document_not_found');
      const after = before === null || before === '' ? null : revisionNumber(before, 'version_not_found');
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        const { rows: found } = await c.query('select 1 from app.documents where project_id = $1 and id = $2', [project.uuid, docId]);
        if (!found.length) throw new HttpError(404, 'document_not_found');
        const { rows, more } = revisionPage(await revisionRows(c, project, { document: docId, before: after }));
        return { versions: rows.map((r) => versionOut(r)), more };
      });
    },

    /** One version of a document, with its text as it was and became. */
    async documentVersion(as, id, n) {
      const number = revisionNumber(n, 'version_not_found');
      return run(as, async (c) => {
        const [row] = await revisionRows(c, await projectBySlug(c, id), { id: number, limit: 1 });
        if (!row) throw new HttpError(404, 'version_not_found');
        return versionOut(row, { text: true });
      });
    },

    /**
     * Brings a document back as a version left it (`side` "became", the default), or as it was
     * before that version ("was"): its name, text and folder (none if that folder is gone), and its
     * source if it was a summary. A version that deleted it, or one the document is as already, is
     * not brought back. The restore is a version of its own.
     */
    async restoreVersion(as, id, n, input) {
      const number = revisionNumber(n, 'version_not_found');
      const side = input?.side ?? 'became';
      if (side !== 'became' && side !== 'was') throw new HttpError(400, 'invalid_side');
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        const [row] = await revisionRows(c, project, { id: number, limit: 1 });
        if (!row) throw new HttpError(404, 'version_not_found');
        const target = row[side];
        if (!target || target.deleted) throw new HttpError(409, 'version_deleted');
        const { rows: docs } = await c.query('select name, description, body, folder, deleted_at, summary_of from app.documents where project_id = $1 and id = $2 for update', [
          project.uuid,
          row.document,
        ]);
        const doc = docs[0];
        const { rows: folders } = target.folder
          ? await c.query('select id from app.document_folders where project_id = $1 and id = $2', [project.uuid, target.folder])
          : { rows: [] };
        const folder = folders[0]?.id ?? null;
        // A version from before descriptions were kept leaves the description as it is.
        const description = 'description' in target ? (target.description ?? '') : doc.description;
        if (doc.name === target.name && doc.body === target.body && (doc.folder ?? null) === folder && doc.description === description && !doc.deleted_at) {
          throw new HttpError(409, 'version_current');
        }
        if (await nameTaken(c, project, target.name, row.document, folder)) throw new HttpError(409, 'document_exists');
        await c.query(
          'update app.documents set name = $3, body = $4, folder = $5, summary_of = $6, description = $8, deleted_at = null, updated = $7 where project_id = $1 and id = $2',
          [project.uuid, row.document, target.name, target.body, folder, target.summaryOf ?? null, now(), description],
        );
        return documentOut(await documentRow(c, project, row.document));
      });
    },

    /** The user has seen the project's changes of the memory up to `at` (never past now). */
    async markMemorySeen(as, id, input) {
      const at = new Date(input?.at ?? '');
      if (typeof input?.at !== 'string' || Number.isNaN(at.getTime())) throw new HttpError(400, 'invalid_seen');
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        const { rows } = await c.query(
          `insert into app.memory_seen (tenant_id, project_id, user_id, at) values (app.tid(), $1, app.uid(), least($2::timestamptz, now()))
           on conflict (project_id, user_id) do update set at = greatest(app.memory_seen.at, excluded.at) returning at`,
          [project.uuid, at.toISOString()],
        );
        return { seen: rows[0].at.toISOString() };
      });
    },

    /**
     * Undoes a change of the memory: the document goes back as it was (a new one goes, kept as a
     * deleted document is; one moved into Memory goes back to its folder), while it is still as
     * the change left it. The undo is a change of its own, which names the one it undid.
     */
    /**
     * The owners close an advice of the memory's assistant (MI-23), on the page: `dismissed`, or for
     * a decision `added`, with the line it puts at the end of a Memory document (`document`, `text`),
     * a change of the owner's own. Gives back the advice closed, and the document when it changed.
     */
    async closeAdvice(as, id, n, input) {
      if (!input || typeof input !== 'object') throw new HttpError(400, 'invalid_body');
      const action = input.action;
      if (action !== 'dismiss' && action !== 'add') throw new HttpError(400, 'invalid_action', { actions: ['dismiss', 'add'] });
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needDecider(project, as);
        const { rows } = await c.query('select * from app.memory_advice where project_id = $1 and id = $2 for update', [project.uuid, Number(n) || 0]);
        const advice = rows[0];
        if (!advice) throw new HttpError(404, 'advice_not_found');
        if (advice.closed_at) throw new HttpError(409, 'advice_closed');
        let document = null;
        if (action === 'add') {
          if (advice.kind !== 'decision') throw new HttpError(400, 'invalid_action', { hint: 'Only a decision is added to the memory.' });
          const line = documentBody(String(input.text ?? '')).trim();
          if (!line) throw new HttpError(400, 'invalid_text');
          const doc = await documentRow(c, project, input.document, true);
          const { rows: inMemory } = await c.query('select app.is_memory_folder($1, $2) as yes', [project.uuid, doc.folder]);
          if (!inMemory[0].yes) throw new HttpError(400, 'not_memory', { hint: 'A decision goes in a document of the folder Memory.' });
          const body = `${doc.body.replace(/\s+$/, '')}${doc.body.trim() ? '\n\n' : ''}${line}\n`;
          await c.query('update app.documents set body = $3, updated = $4 where project_id = $1 and id = $2', [project.uuid, doc.id, documentBody(body), now()]);
          document = documentOut(await documentRow(c, project, doc.id));
        }
        const { rows: closed } = await c.query("update app.memory_advice set closed_as = $3 where project_id = $1 and id = $2 returning *", [
          project.uuid,
          advice.id,
          action === 'add' ? 'added' : 'dismissed',
        ]);
        return { advice: { ...adviceOut(closed[0]), closed: closed[0].closed_as }, ...(document ? { document } : {}) };
      });
    },

    async undoMemoryChange(as, id, n) {
      const number = Number(n);
      if (!Number.isSafeInteger(number) || number < 1) throw new HttpError(404, 'memory_change_not_found');
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        const { rows } = await c.query(
          `select m.document, m.was, m.became, exists (select 1 from app.document_revisions u where u.undoes = m.id) as undone
           from app.document_revisions m where m.project_id = $1 and m.id = $2 and app.memory_changed(m.was, m.was_in, m.became, m.became_in)`,
          [project.uuid, number],
        );
        if (!rows.length) throw new HttpError(404, 'memory_change_not_found');
        const { document, was, became, undone } = rows[0];
        if (undone) throw new HttpError(409, 'memory_undone_already');
        const { rows: docs } = await c.query('select name, description, body, folder, deleted_at from app.documents where project_id = $1 and id = $2 for update', [
          project.uuid,
          document,
        ]);
        const doc = docs[0];
        if (
          !doc ||
          doc.name !== became.name ||
          doc.body !== became.body ||
          (doc.folder ?? null) !== (became.folder ?? null) ||
          !sameDescription(doc.description, became) ||
          Boolean(doc.deleted_at) !== Boolean(became.deleted)
        ) {
          throw new HttpError(409, 'memory_changed_since');
        }
        await c.query("select set_config('app.undoing', $1, true)", [String(number)]);
        if (!was || was.deleted) {
          await c.query('update app.documents set deleted_at = now(), updated = $3 where project_id = $1 and id = $2', [project.uuid, document, now()]);
        } else {
          // Its folder, if it is still there.
          const { rows: folders } = was.folder
            ? await c.query('select id from app.document_folders where project_id = $1 and id = $2', [project.uuid, was.folder])
            : { rows: [] };
          const folder = folders[0]?.id ?? null;
          if (await nameTaken(c, project, was.name, document, folder)) throw new HttpError(409, 'document_exists');
          await c.query(
            'update app.documents set name = $3, body = $4, folder = $5, summary_of = $6, description = $8, deleted_at = null, updated = $7 where project_id = $1 and id = $2',
            [project.uuid, document, was.name, was.body, folder, was.summaryOf ?? null, now(), 'description' in was ? (was.description ?? '') : doc.description],
          );
        }
        await c.query("select set_config('app.undoing', '', true)");
        return { undone: number, document };
      });
    },

    // -----------------------------------------------------------------------
    // ADRs: the project's architectural decisions. Anyone who may write proposes and links
    // cards; the owner decides, on the page.

    async listAdrs(as, id) {
      return run(as, async (c) => adrRows(c, await projectBySlug(c, id)));
    },

    async getAdr(as, id, n) {
      const number = adrNumber(n);
      return run(as, async (c) => oneAdr(c, await projectBySlug(c, id), number));
    },

    /**
     * A new ADR, always proposed, with the cards that would carry it out: those that are there
     * (`cards`), and new ones made with it (`newCards`, MI-98), in Proposed, in one group (`group`,
     * else the ADR's title), each signed as a card of its own.
     */
    async createAdr(as, id, input) {
      if (!input || typeof input !== 'object') throw new HttpError(400, 'invalid_body');
      const title = adrTitle(input.title);
      const gist = adrGist(input.gist);
      const body = adrBody(input.body ?? '');
      const keys = keysInput(input.cards);
      const fresh = newCardsInput(input.newCards, input.group ?? title.slice(0, 120));
      const replaces = input.supersedes === undefined || input.supersedes === null || input.supersedes === '' ? null : input.supersedes;
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        let supersedes = null;
        if (replaces !== null) {
          // Only an accepted decision is superseded; a proposed one is changed instead.
          try {
            supersedes = adrNumber(replaces);
          } catch {
            throw new HttpError(400, 'invalid_supersedes');
          }
          const { rows } = await c.query('select status from app.adrs where project_id = $1 and number = $2 and deleted_at is null', [project.uuid, supersedes]);
          if (rows[0]?.status !== 'accepted') throw new HttpError(400, 'invalid_supersedes');
        }
        const numbers = await liveCardNumbers(c, project, keys);
        for (const card of fresh) {
          const made = await insertCard(c, as, project, { ...cardInput(card, { partial: false, statuses: statusesOf(project) }), status: 'proposed' });
          numbers.push(cardNumber(project, made.key));
        }
        const { rows } = await c.query('select app.next_adr_number($1) as n', [project.uuid]);
        const number = rows[0].n;
        const at = now();
        await c.query(
          `insert into app.adrs (tenant_id, project_id, number, title, gist, body, supersedes, created_by, via, created, updated)
           values (app.tid(), $1, $2, $3, $8, $4, $5, app.uid(), $6, $7, $7)`,
          [project.uuid, number, title, body, supersedes, viaOf(as), at, gist],
        );
        await linkCards(c, project, number, numbers);
        if ('entities' in input) await entities.setAdrEntities(c, as, project, number, input.entities);
        return oneAdr(c, project, number);
      });
    },

    /**
     * Changes an ADR's title or text. A proposed one, anyone who may write; a decided one, its
     * owner on the page (every version is kept). With `base`, a change made meanwhile is not
     * overwritten. With `entities`, the entities it is about become that list (MI-87): anyone who
     * may write names more, and off a decided one only its owner takes one, on the page, as with
     * its cards (linkAdr). The entities alone leave its text and its versions as they are.
     */
    async updateAdr(as, id, n, input) {
      if (!input || typeof input !== 'object') throw new HttpError(400, 'invalid_body');
      const number = adrNumber(n);
      const title = 'title' in input ? adrTitle(input.title) : null;
      const body = 'body' in input ? adrBody(input.body) : null;
      const gist = 'gist' in input ? adrGist(input.gist) : null;
      const text = 'title' in input || 'body' in input || 'gist' in input;
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        const row = await adrRow(c, project, number, true);
        if (typeof input.base === 'string' && input.base !== row.updated) throw new HttpError(409, 'adr_changed');
        if (row.status !== 'proposed' && (text || !('entities' in input))) needDecider(project, as);
        if ('entities' in input) {
          await entities.setAdrEntities(c, as, project, number, input.entities, () => {
            if (row.status !== 'proposed') needDecider(project, as);
          });
        }
        if (text || !('entities' in input)) {
          await c.query('update app.adrs set title = $3, body = $4, gist = $6, updated = $5 where project_id = $1 and number = $2', [
            project.uuid,
            number,
            title ?? row.title,
            body ?? row.body,
            now(),
            gist ?? row.gist,
          ]);
        }
        return oneAdr(c, project, number);
      });
    },

    /** The owner's decision on an ADR, on the page (applyDecision). */
    async decideAdr(as, id, n, input) {
      const number = adrNumber(n);
      const decision = decisionInput(input);
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needDecider(project, as);
        await applyDecision(c, project, number, decision);
        return oneAdr(c, project, number);
      });
    },

    /**
     * The owner confirms agents' advice on several ADRs at once, on the page: each as its advice
     * says (accept it, and say it needs no cards if the advice does; reject it with the advice's
     * reason; keep it always in memory). `adrs` lists them, each a number or `{ number, noCards }`,
     * the owner's own word on whether an ADR it accepts needs no cards. An advice that no longer
     * applies (decided meanwhile, or gone) is skipped, with why.
     */
    async confirmAdvice(as, id, input) {
      const items = Array.isArray(input?.adrs) ? input.adrs : null;
      if (!items || !items.length || items.length > 100) throw new HttpError(400, 'invalid_adrs');
      const asked = items.map((item) => {
        const one = typeof item === 'object' && item !== null ? item : { number: item };
        if ('noCards' in one && typeof one.noCards !== 'boolean') throw new HttpError(400, 'invalid_adrs');
        return { number: adrNumber(one.number), noCards: one.noCards };
      });
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needDecider(project, as);
        const confirmed = [];
        const skipped = [];
        for (const { number, noCards } of asked) {
          const { rows } = await c.query('select status, in_memory, gist, advice from app.adrs where project_id = $1 and number = $2 and deleted_at is null', [
            project.uuid,
            number,
          ]);
          const [row] = rows;
          const advice = row?.advice;
          // A gist (MI-157): written as the owner's change on the page, while the decision has the gist the advice was written against.
          if (advice?.action === 'gist') {
            if (row.gist !== (advice.from ?? '')) {
              skipped.push({ key: `ADR-${number}`, why: 'advice_stale' });
              continue;
            }
            await c.query('update app.adrs set gist = $3, advice = null, updated = $4 where project_id = $1 and number = $2', [project.uuid, number, adrGist(advice.gist), now()]);
            confirmed.push(`ADR-${number}`);
            continue;
          }
          const decision =
            advice?.action === 'accept' && row.status === 'proposed'
              ? { status: 'accepted', ...((noCards ?? advice.noCards) ? { noCards: true } : {}) }
              : advice?.action === 'reject' && row.status === 'proposed'
                ? { status: 'rejected', reason: advice.reason }
                : advice?.action === 'memory' && row.status === 'accepted' && !row.in_memory
                  ? { inMemory: true }
                  : null;
          if (!decision) {
            skipped.push({ key: `ADR-${number}`, why: !row ? 'adr_not_found' : !advice ? 'no_advice' : 'advice_stale' });
            continue;
          }
          await applyDecision(c, project, number, decision);
          confirmed.push(`ADR-${number}`);
        }
        return { confirmed, skipped };
      });
    },

    /** Links cards to an ADR (`add`) or takes them off (`remove`): off a decided one, only its owner on the page. */
    async linkAdr(as, id, n, input) {
      if (!input || typeof input !== 'object') throw new HttpError(400, 'invalid_body');
      const number = adrNumber(n);
      const add = keysInput(input.add);
      const remove = keysInput(input.remove);
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        const row = await adrRow(c, project, number);
        if (remove.length && row.status !== 'proposed') needDecider(project, as);
        await linkCards(c, project, number, await liveCardNumbers(c, project, add));
        if (remove.length) {
          const numbers = remove.map((key) => {
            try {
              return cardNumber(project, key);
            } catch {
              throw new HttpError(404, 'card_not_found', { key });
            }
          });
          await c.query('delete from app.adr_cards where project_id = $1 and adr = $2 and card = any($3::int[])', [project.uuid, number, numbers]);
        }
        return oneAdr(c, project, number);
      });
    },

    /**
     * An agent's advice, for the owner to confirm on the page: on a proposed ADR, accept it (and
     * that it needs no cards, when the code carries it out already), or reject it and why; on an
     * accepted one, keep it always in the project's memory.
     */
    /**
     * The owner sets an agent's advice on an ADR aside, on the page (MI-53): the decision stays as it
     * is, and the advice goes from the page and the Dashboard.
     */
    async setAdviceAside(as, id, n) {
      const number = adrNumber(n);
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needDecider(project, as);
        await adrRow(c, project, number, true);
        await c.query('update app.adrs set advice = null where project_id = $1 and number = $2', [project.uuid, number]);
        return oneAdr(c, project, number);
      });
    },

    async adviseAdr(as, id, n, input) {
      if (!input || typeof input !== 'object') throw new HttpError(400, 'invalid_body');
      const number = adrNumber(n);
      if (!['accept', 'reject', 'memory', 'gist'].includes(input.action)) throw new HttpError(400, 'invalid_advice');
      // A gist (MI-157): the rule the decision states, for the owner to write with a click; on a decision of any status.
      const gist = input.action === 'gist' ? adrGist(input.gist) : null;
      if (input.action === 'gist' && !gist) throw new HttpError(400, 'gist_required');
      if (input.action !== 'gist' && 'gist' in input) throw new HttpError(400, 'invalid_advice');
      // With accept: the code carries it out already, so it needs no cards.
      if ('noCards' in input && (typeof input.noCards !== 'boolean' || input.action !== 'accept')) throw new HttpError(400, 'invalid_advice');
      const reason = oneLine(input.reason ?? '', 2000, 'invalid_reason');
      if (input.action === 'reject' && !reason) throw new HttpError(400, 'reason_required');
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        const row = await adrRow(c, project, number, true);
        if (input.action === 'gist') {
          if (row.status === 'superseded' || row.status === 'rejected') throw new HttpError(409, 'adr_decided', { status: row.status });
          if (row.gist === gist) throw new HttpError(409, 'gist_same');
        } else if (input.action === 'memory') {
          if (row.status !== 'accepted') throw new HttpError(409, 'adr_not_accepted', { status: row.status });
          if (row.in_memory) throw new HttpError(409, 'adr_in_memory');
        } else if (row.status !== 'proposed') {
          throw new HttpError(409, 'adr_decided', { status: row.status });
        }
        const { rows } = await c.query("select coalesce(nullif(name, ''), email) as name from app.users where id = app.uid()");
        const advice = {
          action: input.action,
          ...(input.noCards ? { noCards: true } : {}),
          // The gist it proposes, and the one it was written against: a gist changed meanwhile leaves it behind.
          ...(gist ? { gist, from: row.gist } : {}),
          reason,
          by: rows[0]?.name ?? '',
          via: viaOf(as),
          at: now(),
          signature: as.signature ?? null,
        };
        await c.query('update app.adrs set advice = $3 where project_id = $1 and number = $2', [project.uuid, number, JSON.stringify(advice)]);
        return oneAdr(c, project, number);
      });
    },

    /** Keeps a proposed ADR, marked deleted; a decided one stays. */
    async deleteAdr(as, id, n) {
      const number = adrNumber(n);
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        const row = await adrRow(c, project, number, true);
        if (row.status !== 'proposed') throw new HttpError(409, 'adr_decided', { status: row.status });
        await c.query('update app.adrs set deleted_at = now() where project_id = $1 and number = $2', [project.uuid, number]);
      });
    },

    // Skills (ADR-9): the steps a project's owner keeps for a job, which an
    // agent takes when its work fits their description. Only the owner, on the page, writes them
    // (app.skills_guard); everyone who sees the project reads them, and agents only those that are
    // on. Who may write proposes a skill or a version of one (app.skill_proposals), and only the
    // owner, on the page, accepts it, which writes it to the skill, or rejects it.

    /** The project's skills, without their steps; with `full`, with them. */
    async listSkills(as, id, { full = false } = {}) {
      return run(as, async (c) => skillRows(c, await projectBySlug(c, id), { full }));
    },

    /** One skill, by its id or its name, with its steps. */
    async getSkill(as, id, key) {
      return run(as, async (c) => oneSkill(c, await projectBySlug(c, id), key));
    },

    async createSkill(as, id, input) {
      const fields = skillInput(input);
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needDecider(project, as);
        await skillFree(c, project, fields);
        await skillFilesOf(c, project, fields.files);
        const { rows } = await c.query(
          `insert into app.skills (tenant_id, project_id, name, description, extends, body, enabled, files, created_by)
           values (app.tid(), $1, $2, $3, $4, $5, $6, $7, app.uid()) returning id`,
          [project.uuid, fields.name, fields.description, fields.extends, fields.body, fields.enabled, fields.files],
        );
        return oneSkill(c, project, rows[0].id);
      });
    },

    /** Changes a skill. With `base` (the `updated` the page read), a change made meanwhile is not overwritten. */
    async updateSkill(as, id, key, input) {
      const fields = skillInput(input, { partial: true });
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needDecider(project, as);
        const current = await oneSkill(c, project, key);
        if (typeof input.base === 'string' && input.base !== current.updated) throw new HttpError(409, 'skill_changed');
        const next = { ...current, ...fields };
        await skillFree(c, project, next, current.id);
        if (fields.files) await skillFilesOf(c, project, fields.files);
        await writeSkill(c, project, current.id, next);
        return oneSkill(c, project, current.id);
      });
    },

    /** Deletes a skill; its versions stay, and so does the last one. Its proposals go with it. */
    async deleteSkill(as, id, key) {
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needDecider(project, as);
        const current = await oneSkill(c, project, key);
        await c.query('update app.skills set deleted_at = now() where project_id = $1 and id = $2', [project.uuid, current.id]);
        return { deleted: current.id };
      });
    },

    /**
     * A skill with the documents it carries that are still there, their text in full, for its
     * SKILL.md (MI-115): everyone who reads the project may take one.
     */
    async skillWithFiles(as, id, key) {
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        const skill = await oneSkill(c, project, key);
        const { rows } = await c.query(
          `select d.id, d.folder, d.summary_of, s.file_pins -> d.id::text as pin from app.documents d join app.skills s on s.project_id = d.project_id and s.id = $3
           where d.project_id = $1 and d.id = any($2::uuid[]) and d.deleted_at is null`,
          [project.uuid, skill.files, skill.id],
        );
        // Each as its owner accepted it (MI-165): its name and text then, never another's edit since.
        const byId = new Map(rows.filter((r) => r.pin).map((r) => [r.id, { id: r.id, name: r.pin.name, body: r.pin.body, folder: r.folder, summary_of: r.summary_of }]));
        return { skill, documents: skill.files.map((f) => byId.get(f)).filter(Boolean) };
      });
    },

    /** A skill's versions, the latest first. */
    async skillHistory(as, id, key) {
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        const current = await oneSkill(c, project, key);
        const { rows } = await c.query(
          `select r.id, r.at, r.via, r.version, r.signature, coalesce(nullif(u.name, ''), u.email, '') as by, u.name, u.email
           from app.skill_revisions r left join app.users u on u.id = r.actor
           where r.project_id = $1 and r.skill = $2 order by r.id desc limit 100`,
          [project.uuid, current.id],
        );
        return rows.map((r) => ({
          id: r.id,
          at: r.at.toISOString(),
          by: r.by,
          files: [],
          ...r.version,
          signed: signedFrom({ at: r.at, via: r.via, signature: r.signature, name: r.name, email: r.email }),
        }));
      });
    },

    /**
     * Proposes a skill (no `skill`) or a version of one (`skill`: its id or name), for the owner to
     * accept or reject on the page: anyone who may write, an agent through MCP above all. A version
     * is whole: the fields given over the skill as it is, and `base` (the `updated` it was read at)
     * refuses one written against a skill that changed meanwhile. `note` says why. A proposal of a
     * new skill takes a name no live skill has.
     */
    async proposeSkill(as, id, input) {
      if (!input || typeof input !== 'object' || Array.isArray(input)) throw new HttpError(400, 'invalid_body');
      const { enabled: _on, ...fields } = skillInput(input, { partial: input.skill != null });
      const note = oneLine(input.note ?? '', 2000, 'invalid_note');
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        let base = null;
        let next = fields;
        let skill = null;
        if (input.skill != null) {
          const current = await oneSkill(c, project, input.skill);
          if (typeof input.base === 'string' && input.base !== current.updated) throw new HttpError(409, 'skill_changed');
          next = { ...current, ...fields };
          await skillFree(c, project, { ...next, enabled: false }, current.id);
          ({ id: skill, updated: base } = current);
        } else {
          await skillFree(c, project, { ...next, enabled: false });
        }
        await skillFilesOf(c, project, fields.files);
        const { rows } = await c.query(
          `insert into app.skill_proposals (tenant_id, project_id, skill, name, description, extends, body, files, note, base, via)
           values (app.tid(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning id`,
          [project.uuid, skill, next.name, next.description, next.extends, next.body, next.files ?? [], note, base, viaOf(as)],
        );
        return (await proposalRows(c, project, { id: rows[0].id }))[0];
      });
    },

    /** The project's proposed skills and versions, the latest first: those waiting, or of `status`, or of one skill. */
    async skillProposals(as, id, { status = 'proposed', skill = null } = {}) {
      if (status !== null && !['proposed', 'accepted', 'rejected'].includes(status)) throw new HttpError(400, 'invalid_status');
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        const of = skill == null ? null : (await oneSkill(c, project, skill)).id;
        return proposalRows(c, project, { status, skill: of });
      });
    },

    /**
     * The owner, on the page, accepts a proposal (`accept: true`), which writes it to its skill, or
     * makes the skill, as a version of the owner's own; or rejects it, with a `reason`. One written
     * against a skill that changed since is refused (proposal_behind) unless `anyway`.
     */
    async decideSkillProposal(as, id, key, input) {
      if (!input || typeof input !== 'object' || typeof input.accept !== 'boolean') throw new HttpError(400, 'invalid_body');
      if (!UUID.test(String(key ?? ''))) throw new HttpError(404, 'proposal_not_found');
      const reason = oneLine(input.reason ?? '', 2000, 'invalid_reason');
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needDecider(project, as);
        const { rows: locked } = await c.query('select id from app.skill_proposals where project_id = $1 and id = $2 for update', [project.uuid, key]);
        if (!locked.length) throw new HttpError(404, 'proposal_not_found');
        const [proposal] = await proposalRows(c, project, { id: key });
        if (proposal.status !== 'proposed') throw new HttpError(409, 'proposal_decided', { status: proposal.status });
        if (input.accept) {
          const fields = { name: proposal.name, description: proposal.description, extends: proposal.extends, body: proposal.body, files: proposal.files };
          await skillFilesOf(c, project, fields.files);
          if (proposal.skill) {
            const current = await oneSkill(c, project, proposal.skill.id);
            if (proposal.behind && input.anyway !== true) throw new HttpError(409, 'proposal_behind', { updated: current.updated });
            const next = { ...current, ...fields };
            await skillFree(c, project, next, current.id);
            await writeSkill(c, project, current.id, next);
          } else {
            await skillFree(c, project, { ...fields, enabled: true });
            await c.query(
              `insert into app.skills (tenant_id, project_id, name, description, extends, body, enabled, files, created_by)
               values (app.tid(), $1, $2, $3, $4, $5, true, $6, app.uid())`,
              [project.uuid, fields.name, fields.description, fields.extends, fields.body, fields.files],
            );
          }
        }
        await c.query('update app.skill_proposals set status = $3, reason = $4 where project_id = $1 and id = $2', [
          project.uuid,
          key,
          input.accept ? 'accepted' : 'rejected',
          input.accept ? '' : reason,
        ]);
        return (await proposalRows(c, project, { id: key }))[0];
      });
    },

    // Skill templates: Mem-Island's (core/skills.mjs) and the account's own, which it writes on
    // the page alone (app.skill_templates_guard). A project takes a copy.

    /** Mem-Island's templates and the account's own, steps and all. */
    async listTemplates(as) {
      return run(as, async (c) => {
        const { rows } = await c.query('select * from app.skill_templates where user_id = app.uid() order by name');
        return { builtin: SKILL_TEMPLATES, mine: rows.map(templateFromRow) };
      });
    },

    async createTemplate(as, input) {
      if (as.via !== 'page') throw new HttpError(403, 'page_only');
      const { enabled: _on, files: _files, ...fields } = skillInput(input);
      return run(as, async (c) => {
        const { rows: taken } = await c.query('select 1 from app.skill_templates where user_id = app.uid() and name = $1', [fields.name]);
        if (taken.length) throw new HttpError(409, 'template_name_taken');
        const { rows } = await c.query(
          `insert into app.skill_templates (user_id, name, description, extends, body)
           values (app.uid(), $1, $2, $3, $4) returning *`,
          [fields.name, fields.description, fields.extends, fields.body],
        );
        return templateFromRow(rows[0]);
      });
    },

    /** Changes one of the account's templates; the copies projects took stay as they are. */
    async updateTemplate(as, key, input) {
      if (as.via !== 'page') throw new HttpError(403, 'page_only');
      if (!UUID.test(String(key ?? ''))) throw new HttpError(404, 'template_not_found');
      const { enabled: _on, files: _files, ...fields } = skillInput(input, { partial: true });
      return run(as, async (c) => {
        const { rows: found } = await c.query('select * from app.skill_templates where user_id = app.uid() and id = $1', [key]);
        if (!found.length) throw new HttpError(404, 'template_not_found');
        const next = { ...templateFromRow(found[0]), ...fields };
        const { rows: taken } = await c.query('select 1 from app.skill_templates where user_id = app.uid() and name = $1 and id <> $2', [next.name, key]);
        if (taken.length) throw new HttpError(409, 'template_name_taken');
        const { rows } = await c.query(
          'update app.skill_templates set name = $2, description = $3, extends = $4, body = $5 where id = $1 returning *',
          [key, next.name, next.description, next.extends, next.body],
        );
        return templateFromRow(rows[0]);
      });
    },

    async deleteTemplate(as, key) {
      if (as.via !== 'page') throw new HttpError(403, 'page_only');
      if (!UUID.test(String(key ?? ''))) throw new HttpError(404, 'template_not_found');
      return run(as, async (c) => {
        const { rowCount } = await c.query('delete from app.skill_templates where user_id = app.uid() and id = $1', [key]);
        if (!rowCount) throw new HttpError(404, 'template_not_found');
        return { deleted: key };
      });
    },

    /** Every version of an ADR, the latest first: who changed it, from where, and what it said. */
    async adrHistory(as, id, n) {
      const number = adrNumber(n);
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        await adrRow(c, project, number);
        const { rows } = await c.query(
          `select r.id, r.at, r.via, r.adr, r.signature, coalesce(nullif(u.name, ''), u.email, '') as by, u.name, u.email
           from app.adr_revisions r left join app.users u on u.id = r.actor
           where r.project_id = $1 and r.number = $2 order by r.id desc limit 100`,
          [project.uuid, number],
        );
        return rows.map((r) => ({
          id: r.id,
          at: r.at.toISOString(),
          by: r.by,
          via: r.via,
          title: r.adr.title,
          gist: r.adr.gist ?? '',
          status: r.adr.status,
          noCards: r.adr.no_cards,
          inMemory: r.adr.in_memory ?? false,
          reason: r.adr.reason,
          body: r.adr.body,
          signed: signedFrom({ at: r.at, via: r.via, signature: r.signature, name: r.name, email: r.email }),
        }));
      });
    },

    // -----------------------------------------------------------------------
    // Code reviews: recorded once by whoever may write (an agent, mostly); every finding
    // triaged by the owner, on the page.

    /** The project's live reviews, or with `card` (a key) those that looked at it. */
    async listReviews(as, id, { card = null } = {}) {
      return run(as, async (c) => {
        const reviews = await reviewRows(c, await projectBySlug(c, id));
        const key = card ? String(card).trim().toUpperCase() : null;
        return key ? reviews.filter((r) => r.cards.some((k) => k.key === key)) : reviews;
      });
    },

    async getReview(as, id, n) {
      const number = reviewNumber(n);
      return run(as, async (c) => oneReview(c, await projectBySlug(c, id), number));
    },

    /** A review in the common format (core reviewInput), with the cards it looked at; once. */
    async createReview(as, id, input) {
      const review = reviewInput(input);
      const keys = keysInput(input.cards);
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        const cards = await liveCardNumbers(c, project, keys);
        const { rows } = await c.query('select app.next_review_number($1) as n', [project.uuid]);
        const number = rows[0].n;
        await c.query(
          `insert into app.reviews (tenant_id, project_id, number, title, summary, repo, pr, branch, commit_sha, harness, model, created_by, via)
           values (app.tid(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, app.uid(), $11)`,
          [project.uuid, number, review.title, review.summary, review.repo, review.pr, review.branch, review.commit, review.harness, review.model, viaOf(as)],
        );
        if (cards.length) {
          await c.query('insert into app.review_cards (tenant_id, project_id, review, card) select app.tid(), $1, $2, n from unnest($3::int[]) as n', [
            project.uuid,
            number,
            cards,
          ]);
        }
        if (review.findings.length) {
          await c.query(
            `insert into app.review_findings (tenant_id, project_id, review, number, severity, category, file, line, end_line, title, body, scenario)
             select app.tid(), $1, $2, f.number, f.severity, f.category, f.file, f.line, f."endLine", f.title, f.body, f.scenario
             from jsonb_to_recordset($3::jsonb) as f(number int, severity text, category text, file text, line int, "endLine" int, title text, body text, scenario text)`,
            [project.uuid, number, JSON.stringify(review.findings)],
          );
        }
        return oneReview(c, project, number);
      });
    },

    /**
     * The owner's triage, on the page, of one or more findings: `new_card` makes one card of
     * them all, `card` puts them in a live card, `reject` sets them aside with its reason, and
     * `untriage` takes a triage back. Only untriaged findings are triaged.
     */
    async triageReview(as, id, n, input) {
      const number = reviewNumber(n);
      const triage = triageInput(input);
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needDecider(project, as);
        await triageGroups(c, as, project, [await findingRows(c, project, number, input.findings)], triage);
        return oneReview(c, project, number);
      });
    },

    /** Every finding of the project's reviews, for the Findings table and list_findings. */
    async listFindings(as, id) {
      return run(as, async (c) => findingsOf(c, await projectBySlug(c, id)));
    },

    /**
     * The page's search (its Spotlight) through a project's text: every live card with its
     * comments, document, entity (its name, kind, line and text, its fields and its links: MI-88),
     * ADR, review, finding and skill that holds every word of `q`,
     * whatever its case and accents (cloud/search.mjs). By kind, the surest first, `limit` of
     * each, with the line around the words. `keep`, when given, says which items an agent may
     * have: keep(kind, row) on the rows read, before the search, so that what it leaves out is
     * not counted either (cloud/mcp.mjs, search).
     */
    async search(as, id, q, { limit = KIND_MAX, keep = null } = {}) {
      const words = queryWords(q);
      if (!words.length) return { words, groups: {} };
      const rows = await run(as, async (c) => {
        const project = await projectBySlug(c, id);
        const p = project.uuid;
        const query = async (sql) => (await c.query(sql, [p])).rows;
        return {
          project,
          cards: await query(
            `select c.number, c.title, c.status, c.card_group, c.body,
               (select coalesce(string_agg(k.body, E'\\n\\n' order by k.created), '') from app.card_comments k
                  where k.project_id = c.project_id and k.number = c.number and k.deleted_at is null) as comments
             from app.cards c where c.project_id = $1 and c.deleted_at is null order by c.status = 'done', c.number desc`,
          ),
          documents: await query(
            `select d.id, d.name, coalesce(f.name, '') as folder, d.body, d.summary_of from app.documents d
               left join app.document_folders f on f.project_id = d.project_id and f.id = d.folder
             where d.project_id = $1 and d.deleted_at is null order by lower(d.name)`,
          ),
          adrs: await query('select number, title, gist, status, body, reason from app.adrs where project_id = $1 and deleted_at is null order by number desc'),
          reviews: await query('select number, title, summary from app.reviews where project_id = $1 and deleted_at is null order by number desc'),
          findings: await query(
            `select f.review, f.number, f.severity, f.category, f.file, f.title, f.body, f.scenario, f.state,
               k.status as card_status, k.deleted_at is not null as card_deleted
             from app.review_findings f join app.reviews r on r.project_id = f.project_id and r.number = f.review
               left join app.cards k on k.project_id = f.project_id and k.number = f.card
             where f.project_id = $1 and r.deleted_at is null order by f.review desc, f.number`,
          ),
          skills: await query('select id, name, description, enabled, body from app.skills where project_id = $1 and deleted_at is null order by name'),
          // An entity with its fields (each its name, then its text) and the links that go from it (label, the other's name, line).
          entities: await query(
            `select e.id, e.name, e.kind, e.line, e.body,
               (select coalesce(string_agg(f.name || E'\\n' || f.body, E'\\n\\n' order by f.position, f.created_at, f.id), '') from app.entity_fields f
                  where f.project_id = e.project_id and f.entity = e.id) as fields,
               (select coalesce(string_agg(concat_ws(' ', nullif(l.label, ''), o.name, nullif(l.note, '')), E'\\n' order by l.position, l.created_at, l.id), '')
                  from app.entity_links l join app.entities o on o.project_id = l.project_id and o.id = l.to_entity and o.deleted_at is null
                  where l.project_id = e.project_id and l.from_entity = e.id) as links
             from app.entities e where e.project_id = $1 and e.deleted_at is null order by lower(e.name), e.id`,
          ),
        };
      });
      const { project } = rows;
      if (keep) for (const kind of ['cards', 'documents', 'adrs', 'reviews', 'findings', 'skills', 'entities']) rows[kind] = rows[kind].filter((row) => keep(kind, row));
      const kinds = {
          cards: rows.cards.map((k) => {
            const key = `${project.prefix}-${k.number}`;
            return { key, title: k.title, texts: [k.card_group, k.body, k.comments], out: { key, title: k.title, status: k.status } };
          }),
          documents: rows.documents.map((d) => ({ title: d.name, texts: [d.body], out: { id: d.id, title: d.name, ...(d.folder ? { folder: d.folder } : {}) } })),
          // `entityKind` is its own kind (Entity, Module): a hit's `kind` says it is an entity.
          entities: rows.entities.map((e) => ({
            title: e.name,
            texts: [e.line, e.kind, e.fields, e.links, e.body],
            out: { id: e.id, title: e.name, ...(e.kind ? { entityKind: e.kind } : {}), ...(e.line ? { line: e.line } : {}) },
          })),
          decisions: rows.adrs.map((a) => ({
            key: `ADR-${a.number}`,
            title: a.title,
            // Its gist first: the rule it states (ADR-28, MI-159).
            texts: [a.gist, a.body, a.reason],
            out: { key: `ADR-${a.number}`, number: a.number, title: a.title, status: a.status },
          })),
          findings: rows.findings.map((f) => ({
            key: `CR-${f.review} #${f.number}`,
            title: f.title,
            texts: [f.body, f.scenario, f.file, f.category],
            out: {
              key: `CR-${f.review} #${f.number}`,
              review: f.review,
              number: f.number,
              title: f.title,
              severity: f.severity,
              status: findingStatus({ state: f.state, cardStatus: f.card_status, cardDeleted: f.card_deleted }),
            },
          })),
          reviews: rows.reviews.map((r) => ({ key: `CR-${r.number}`, title: r.title, texts: [r.summary], out: { key: `CR-${r.number}`, number: r.number, title: r.title } })),
          skills: rows.skills.map((b) => ({
            title: b.name,
            texts: [b.description, b.body],
            out: { id: b.id, title: b.name, ...(b.description ? { description: b.description } : {}), ...(b.enabled ? {} : { enabled: false }) },
          })),
        };
      const groups = searchItems(kinds, words, limit);
      await nearInMeaning(as, project, q, kinds, groups, limit);
      return { words, groups };
    },

    /**
     * What Related weighs of a project (cloud/related.mjs): its live ADRs, cards, findings,
     * documents, skills and entities, each with the start of its text (`TEXT_MAX` characters), the
     * board's links between them (`links`, pairs of `kind:ref`), and the project's settings. The parts it keeps from agents are left to the caller.
     */
    async relatedItems(as, id) {
      const TEXT_MAX = 6000;
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        const p = project.uuid;
        const { rows: adrs } = await c.query(
          'select number, title, status, left(body, $2) as body from app.adrs where project_id = $1 and deleted_at is null order by number',
          [p, TEXT_MAX],
        );
        const { rows: cards } = await c.query(
          `select number, title, status, tag, card_group, done, left(body, $2) as body from app.cards
           where project_id = $1 and deleted_at is null order by number`,
          [p, TEXT_MAX],
        );
        const { rows: findings } = await c.query(
          `select f.review, f.number, f.severity, f.category, f.file, f.title, left(f.body, $2) as body, f.state, f.card,
             k.status as card_status, k.deleted_at is not null as card_deleted
           from app.review_findings f join app.reviews r on r.project_id = f.project_id and r.number = f.review
             left join app.cards k on k.project_id = f.project_id and k.number = f.card
           where f.project_id = $1 and r.deleted_at is null order by f.review, f.number`,
          [p, TEXT_MAX],
        );
        const { rows: documents } = await c.query(
          `select d.id, d.name, coalesce(f.name, '') as folder, left(d.body, $2) as body, d.summary_of from app.documents d
             left join app.document_folders f on f.project_id = d.project_id and f.id = d.folder
           where d.project_id = $1 and d.deleted_at is null order by lower(d.name)`,
          [p, TEXT_MAX],
        );
        const { rows: skills } = await c.query(
          `select name, description, extends, enabled, left(body, $2) as body from app.skills
           where project_id = $1 and deleted_at is null order by name`,
          [p, TEXT_MAX],
        );
        // The board's links (MI-134), each between two items as Related names them (cloud/related.mjs, `near`).
        const { rows: links } = await c.query(
          `select 'card:' || card as a, 'entity:' || entity as b from app.card_entities where project_id = $1
           union all select 'adr:' || adr, 'entity:' || entity from app.adr_entities where project_id = $1
           union all select 'adr:' || adr, 'card:' || card from app.adr_cards where project_id = $1
           union all select 'entity:' || from_entity, 'entity:' || to_entity from app.entity_links where project_id = $1
           union all select 'card:' || card, 'card:' || blocker from app.card_blockers where project_id = $1
           union all select 'adr:' || number, 'adr:' || supersedes from app.adrs where project_id = $1 and supersedes is not null and deleted_at is null`,
          [p],
        );
        // An entity's fields, a line each, then its text.
        const { rows: entityRows } = await c.query(
          `select e.id, e.name, e.kind, e.line, left(e.body, $2) as body,
             (select coalesce(string_agg('- ' || f.name || ': ' || f.body, E'\\n' order by f.position, f.created_at, f.id), '') from app.entity_fields f
                where f.project_id = e.project_id and f.entity = e.id) as fields
           from app.entities e where e.project_id = $1 and e.deleted_at is null order by lower(e.name), e.id`,
          [p, TEXT_MAX],
        );
        return {
          project: {
            id: project.id,
            name: project.name,
            description: project.description,
            agentAccess: project.agentAccess,
            related: project.related,
            meaning: !!(embedder && project.memoryAssist?.meaning?.on && !as.workspaceReadOnly),
          },
          entities: entityRows.map((e) => ({ id: e.id, name: e.name, kind: e.kind, line: e.line, fields: e.fields.slice(0, TEXT_MAX), body: e.body })),
          adrs: adrs.map((a) => ({ key: `ADR-${a.number}`, number: a.number, title: a.title, status: a.status, body: a.body })),
          cards: cards.map((k) => ({
            key: `${project.prefix}-${k.number}`,
            title: k.title,
            status: k.status,
            ...(k.tag ? { tag: k.tag } : {}),
            ...(k.card_group ? { group: k.card_group } : {}),
            ...(k.done ? { done: k.done } : {}),
            body: k.body,
          })),
          findings: findings.map((f) => ({
            ref: `CR-${f.review} #${f.number}`,
            review: f.review,
            finding: f.number,
            severity: f.severity,
            ...(f.category ? { category: f.category } : {}),
            ...(f.file ? { file: f.file } : {}),
            title: f.title,
            status: findingStatus({ state: f.state, cardStatus: f.card_status, cardDeleted: f.card_deleted }),
            ...(f.card ? { card: `${project.prefix}-${f.card}` } : {}),
            body: f.body,
          })),
          documents: documents.map((d) => ({ id: d.id, name: d.name, ...(d.folder ? { folder: d.folder } : {}), ...(d.summary_of ? { summaryOf: d.summary_of } : {}), body: d.body })),
          skills: skills.map((b) => ({ name: b.name, description: b.description, ...(b.extends ? { extends: b.extends } : {}), enabled: b.enabled, body: b.body })),
          links: links.map((l) => [l.a, l.b]),
        };
      });
    },

    /**
     * Related's candidates by meaning (MI-133): the `max` items of a project nearest the subject, as
     * { kind, ref, score } (`card` by its number, `adr` by its number, `document` and `entity` by
     * their id), the nearest first; null where the search by meaning is off, as for the search.
     */
    async relatedNear(as, id, topic, max) {
      const project = await run(as, (c) => projectBySlug(c, id));
      return nearest(as, project, topic, max);
    },

    /**
     * The owner's triage, on the page, of findings of several reviews at once (the Findings
     * table: `findings` is [{ review, finding }]), as triageReview does for one: one new card for
     * them all, an existing card, or rejection and why. Gives back every finding.
     */
    async triageFindings(as, id, input) {
      const triage = triageInput(input);
      const picked = input.findings;
      if (
        !Array.isArray(picked) ||
        !picked.length ||
        picked.length > 200 ||
        !picked.every((p) => p && typeof p === 'object' && Number.isInteger(p.review) && p.review > 0 && Number.isInteger(p.finding) && p.finding > 0)
      ) {
        throw new HttpError(400, 'invalid_findings');
      }
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needDecider(project, as);
        const groups = [];
        for (const review of [...new Set(picked.map((p) => p.review))].sort((a, b) => a - b)) {
          groups.push(await findingRows(c, project, review, [...new Set(picked.filter((p) => p.review === review).map((p) => p.finding))]));
        }
        await triageGroups(c, as, project, groups, triage);
        return findingsOf(c, project);
      });
    },

    /**
     * An agent's suggestion for the owner's triage: for each group of findings, one new card,
     * an existing card, or rejection and why. The page shows it with a button that confirms it.
     */
    async suggestTriage(as, id, n, input) {
      const number = reviewNumber(n);
      const suggestions = input?.suggestions;
      if (!Array.isArray(suggestions) || !suggestions.length || suggestions.length > 200) throw new HttpError(400, 'invalid_suggestions');
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        const { rows: me } = await c.query("select coalesce(nullif(name, ''), email) as name from app.users where id = app.uid()");
        for (const s of suggestions) {
          if (!s || typeof s !== 'object' || !['new_card', 'card', 'reject'].includes(s.action)) throw new HttpError(400, 'invalid_suggestions');
          const reason = oneLine(s.reason ?? '', 2000, 'invalid_reason');
          if (s.action === 'reject' && !reason) throw new HttpError(400, 'reason_required');
          const { findings } = await findingRows(c, project, number, s.findings);
          const triaged = findings.find((f) => f.state !== 'untriaged');
          if (triaged) throw new HttpError(409, 'finding_triaged', { finding: triaged.number });
          const advice = {
            action: s.action,
            reason,
            group: Math.min(...findings.map((f) => f.number)),
            by: me[0]?.name ?? '',
            via: viaOf(as),
            at: now(),
            signature: as.signature ?? null,
          };
          if (s.action === 'card') {
            await oneLiveCard(c, project, String(s.card ?? ''));
            advice.card = String(s.card).trim().toUpperCase();
          }
          if (s.action === 'new_card' && s.title) advice.title = oneLine(s.title, 300, 'invalid_title');
          await c.query('update app.review_findings set advice = $4 where project_id = $1 and review = $2 and number = any($3::int[])', [
            project.uuid,
            number,
            findings.map((f) => f.number),
            JSON.stringify(advice),
          ]);
        }
        return oneReview(c, project, number);
      });
    },

    /**
     * What linking a review's findings weighs (cloud/links.mjs, MI-22): the project's settings,
     * the review, its findings, and the findings of the reviews before it, each with where it
     * stands. Refused (read_only) to who may not write: the links are written as them.
     */
    async linkWork(as, id, n) {
      const number = reviewNumber(n);
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        const { rows: reviews } = await c.query('select number, model, linked_at from app.reviews where project_id = $1 and number = $2 and deleted_at is null', [
          project.uuid,
          number,
        ]);
        if (!reviews.length) throw new HttpError(404, 'review_not_found');
        const { rows: findings } = await c.query(
          `select f.review, f.number, f.severity, f.category, f.file, f.title, f.body, f.scenario, f.state
           from app.review_findings f join app.reviews r on r.project_id = f.project_id and r.number = f.review and r.deleted_at is null
           where f.project_id = $1 and f.review <= $2 order by f.review, f.number`,
          [project.uuid, number],
        );
        return {
          project: { id: project.id, name: project.name, reviewLinks: project.reviewLinks },
          review: { number, model: reviews[0].model, linkedAt: reviews[0].linked_at ? reviews[0].linked_at.toISOString() : null },
          findings: findings.filter((f) => f.review === number),
          earlier: findings.filter((f) => f.review < number),
        };
      });
    },

    /**
     * Links a review's findings to the earlier ones Jev judged the same (`links`: { finding,
     * review, earlier, score }), and marks the review linked. A link there already stays.
     */
    async saveLinks(as, id, n, links) {
      const number = reviewNumber(n);
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        const { rows } = await c.query('select model from app.reviews where project_id = $1 and number = $2 and deleted_at is null', [project.uuid, number]);
        if (!rows.length) throw new HttpError(404, 'review_not_found');
        for (const l of links) {
          await c.query(
            `insert into app.finding_links (tenant_id, project_id, review, finding, by_review, by_finding, model, score, via)
             values (app.tid(), $1, $2, $3, $4, $5, $6, $7, 'jev') on conflict do nothing`,
            [project.uuid, l.review, l.earlier, number, l.finding, rows[0].model, l.score],
          );
        }
        await c.query('update app.reviews set linked_at = now() where project_id = $1 and number = $2', [project.uuid, number]);
        return oneReview(c, project, number);
      });
    },

    /** The owner, on the page, takes a link of the same findings away: it was not the same problem. */
    async removeLink(as, id, linkId) {
      const link = Number(linkId);
      if (!Number.isSafeInteger(link) || link < 1) throw new HttpError(404, 'link_not_found');
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needDecider(project, as);
        const { rows } = await c.query('delete from app.finding_links where project_id = $1 and id = $2 returning review, by_review', [project.uuid, link]);
        if (!rows.length) throw new HttpError(404, 'link_not_found');
        return { removed: link, review: rows[0].review, byReview: rows[0].by_review };
      });
    },


    /** Keeps a review, marked deleted, by its owner on the page; the cards it made stay. */
    async deleteReview(as, id, n) {
      const number = reviewNumber(n);
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needDecider(project, as);
        const { rowCount } = await c.query('update app.reviews set deleted_at = now() where project_id = $1 and number = $2 and deleted_at is null', [
          project.uuid,
          number,
        ]);
        if (!rowCount) throw new HttpError(404, 'review_not_found');
      });
    },

    async readEnv(as, id) {
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        const { rows } = await c.query('select env, updated, inbox_key from app.vaults where project_id = $1', [project.uuid]);
        if (!rows.length) return null;
        try {
          return { ...envInput(rows[0].env), updated: rows[0].updated, inboxKey: rows[0].inbox_key ?? null };
        } catch {
          throw new HttpError(500, 'env_file_invalid');
        }
      });
    },

    /**
     * Replaces the vault, unless it changed since the page read it (`base` is the `updated` it
     * read, null when there was none). `inboxKey` is the public key files are sealed to.
     */
    async writeEnv(as, id, input) {
      if (!input || typeof input !== 'object') throw new HttpError(400, 'invalid_body');
      const env = envInput(input.env, { write: true });
      const inboxKey = input.inboxKey;
      if (inboxKey !== undefined && inboxKey !== null && !(typeof inboxKey === 'string' && /^[A-Za-z0-9+/]{40,400}={0,2}$/.test(inboxKey))) {
        throw new HttpError(400, 'invalid_inbox_key');
      }
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        const { rows } = await c.query('select updated, inbox_key from app.vaults where project_id = $1 for update', [project.uuid]);
        if ((rows[0]?.updated ?? null) !== (input.base ?? null)) throw new HttpError(409, 'env_changed');
        const updated = now();
        const key = inboxKey === undefined ? (rows[0]?.inbox_key ?? null) : inboxKey;
        await c.query(
          `insert into app.vaults (tenant_id, project_id, env, updated, inbox_key) values (app.tid(), $1, $2, $3, $4)
           on conflict (project_id) do update set env = excluded.env, updated = excluded.updated, inbox_key = excluded.inbox_key`,
          [project.uuid, JSON.stringify(env), updated, key],
        );
        return { ...env, updated, inboxKey: key };
      });
    },

    async listBlobs(as, id) {
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        const { rows } = await c.query('select id from app.vault_blobs where project_id = $1 order by id', [project.uuid]);
        return rows.map((r) => r.id);
      });
    },

    async readBlob(as, id, blob) {
      if (!BLOB_ID.test(blob ?? '')) throw new HttpError(404, 'blob_not_found');
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        const { rows } = await c.query('select data from app.vault_blobs where project_id = $1 and id = $2', [project.uuid, blob]);
        if (!rows.length) throw new HttpError(404, 'blob_not_found');
        return rows[0].data;
      });
    },

    /** Keeps an encrypted file: its 12-byte IV, then the ciphertext and its 16-byte tag. */
    async writeBlob(as, id, blob, content) {
      if (!BLOB_ID.test(blob ?? '')) throw new HttpError(404, 'blob_not_found');
      if (content.length < 28) throw new HttpError(400, 'invalid_blob');
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        await c.query(
          `insert into app.vault_blobs (tenant_id, project_id, id, data) values (app.tid(), $1, $2, $3)
           on conflict (project_id, id) do update set data = excluded.data`,
          [project.uuid, blob, content],
        );
      });
    },

    async deleteBlob(as, id, blob) {
      if (!BLOB_ID.test(blob ?? '')) throw new HttpError(404, 'blob_not_found');
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        const { rowCount } = await c.query('delete from app.vault_blobs where project_id = $1 and id = $2', [project.uuid, blob]);
        if (!rowCount) throw new HttpError(404, 'blob_not_found');
      });
    },

    // Files waiting for the vault, sealed to its inbox key: never readable here.
    async listFiles(as, id) {
      return run(as, async (c) => listFiles(c, await projectBySlug(c, id)));
    },

    async readFile(as, id, fileId) {
      if (!UUID.test(fileId ?? '')) throw new HttpError(404, 'file_not_found');
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        const { rows } = await c.query('select sealed from app.inbox where project_id = $1 and id = $2', [project.uuid, fileId]);
        if (!rows.length) throw new HttpError(404, 'file_not_found');
        return rows[0].sealed;
      });
    },

    async addFile(as, id, name, sealed) {
      const fileName = fileNameInput(name);
      if (sealed.length < 100 || sealed.length > SEALED_MAX) throw new HttpError(400, 'invalid_sealed_file');
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        const { rows: vault } = await c.query('select inbox_key from app.vaults where project_id = $1', [project.uuid]);
        if (!vault[0]?.inbox_key) throw new HttpError(409, 'no_inbox_key');
        const { rows } = await c.query(
          `insert into app.inbox (tenant_id, project_id, name, sealed, added_by) values (app.tid(), $1, $2, $3, app.uid())
           returning id, name, octet_length(sealed) as size, added_at`,
          [project.uuid, fileName, sealed],
        );
        return { id: rows[0].id, name: rows[0].name, size: rows[0].size, modified: rows[0].added_at.toISOString(), sealed: true };
      });
    },

    async deleteFile(as, id, fileId) {
      if (!UUID.test(fileId ?? '')) throw new HttpError(404, 'file_not_found');
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needWrite(project);
        const { rowCount } = await c.query('delete from app.inbox where project_id = $1 and id = $2', [project.uuid, fileId]);
        if (!rowCount) throw new HttpError(404, 'file_not_found');
      });
    },

    async inboxKey(as, id) {
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        const { rows } = await c.query('select inbox_key from app.vaults where project_id = $1', [project.uuid]);
        return rows[0]?.inbox_key ?? null;
      });
    },

    // -------------------------------------------------------------------------
    // Members

    // -----------------------------------------------------------------------
    // GitHub: the repositories a project links, and what they bring its cards.

    async listRepos(as, id) {
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        const { rows } = await c.query(
          `select r.id, r.repo, r.created_at, r.last_delivery, r.last_event, r.installation_id, i.account
           from app.project_repos r left join app.github_installations i on i.id = r.installation_id
           where r.project_id = $1 order by r.repo`,
          [project.uuid],
        );
        return rows.map((r) => ({
          id: r.id,
          repo: r.repo,
          linked: r.created_at.toISOString(),
          lastDelivery: r.last_delivery?.toISOString() ?? null,
          lastEvent: r.last_event,
          // Through the GitHub App (and the account it is installed on, when this user may use
          // it), or the old way, a webhook of its own.
          via: r.installation_id ? 'app' : 'webhook',
          ...(r.account ? { account: r.account } : {}),
        }));
      });
    },

    /**
     * Links owner/name to the project. The old way, the answer holds the webhook's secret, shown
     * this once. Through the GitHub App (`installation`, which the API has asked GitHub covers the
     * repository), there is no secret; a repository linked the old way moves to the App.
     */
    async linkRepo(as, id, input) {
      const repo = repoName(input?.repo);
      if (!repo) throw new HttpError(400, 'invalid_repo');
      const installation = input?.installation == null ? null : Number(input.installation);
      if (installation !== null && !Number.isSafeInteger(installation)) throw new HttpError(400, 'invalid_installation');
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needOwner(project);
        if (installation !== null) {
          const { rows: mine } = await c.query('select app.github_installation_mine($1) as ok', [installation]);
          if (!mine[0].ok) throw new HttpError(403, 'not_your_installation');
        }
        const { rows: taken } = await c.query('select id, installation_id from app.project_repos where project_id = $1 and repo = $2', [project.uuid, repo]);
        if (taken.length && (installation === null || taken[0].installation_id)) throw new HttpError(409, 'repo_linked');
        if (taken.length) {
          await c.query('update app.project_repos set installation_id = $2 where id = $1', [taken[0].id, installation]);
          return { id: taken[0].id, repo, via: 'app', replaced: true };
        }
        const link = { id: randomUUID(), repo };
        await c.query('insert into app.project_repos (id, tenant_id, project_id, repo, installation_id) values ($1, app.tid(), $2, $3, $4)', [
          link.id,
          project.uuid,
          repo,
          installation,
        ]);
        if (installation !== null) return { ...link, via: 'app' };
        link.secret = randomBytes(24).toString('base64url');
        await c.query('select app.set_repo_secret($1, $2)', [link.id, link.secret]);
        return { ...link, via: 'webhook' };
      });
    },

    /** The GitHub App's installations this user may use: [{ id, account, type }]. */
    async githubInstallations(as) {
      return run(as, async (c) => {
        const { rows } = await c.query('select id, account, account_type from app.github_installations order by lower(account)');
        return rows.map((r) => ({ id: Number(r.id), account: r.account, type: r.account_type }));
      });
    },

    /** What GitHub said this user may use, in place of what it said before. */
    async setGithubInstallations(as, list) {
      return run(as, async (c) => {
        await c.query('select app.set_github_installations($1::jsonb)', [JSON.stringify(list)]);
        const { rows } = await c.query('select id, account, account_type from app.github_installations order by lower(account)');
        return rows.map((r) => ({ id: Number(r.id), account: r.account, type: r.account_type }));
      });
    },

    /** A new secret for the webhook, when the old one was lost or seen. */
    async newRepoSecret(as, id, repoId) {
      if (!UUID.test(repoId ?? '')) throw new HttpError(404, 'repo_not_found');
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needOwner(project);
        const { rows } = await c.query('select id, repo from app.project_repos where project_id = $1 and id = $2', [project.uuid, repoId]);
        if (!rows.length) throw new HttpError(404, 'repo_not_found');
        const secret = randomBytes(24).toString('base64url');
        await c.query('select app.set_repo_secret($1, $2)', [repoId, secret]);
        return { id: repoId, repo: rows[0].repo, secret };
      });
    },

    /** Unlinks the repository; what it brought the cards stays on them. */
    async unlinkRepo(as, id, repoId) {
      if (!UUID.test(repoId ?? '')) throw new HttpError(404, 'repo_not_found');
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needOwner(project);
        const { rowCount } = await c.query('delete from app.project_repos where project_id = $1 and id = $2', [project.uuid, repoId]);
        if (!rowCount) throw new HttpError(404, 'repo_not_found');
      });
    },

    /** A card's commits and pull requests, the latest first. */
    async cardLinks(as, id, key, limit = 100) {
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        const number = cardNumber(project, key);
        const { rows } = await c.query('select * from app.card_links where project_id = $1 and number = $2 order by at desc limit $3', [
          project.uuid,
          number,
          limit,
        ]);
        return rows.map(linkFromRow);
      });
    },

    /** Every card's links in the project, by key: for searching them. */
    async projectLinks(as, id) {
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        const { rows } = await c.query('select * from app.card_links where project_id = $1 order by at desc', [project.uuid]);
        const byKey = new Map();
        for (const r of rows) {
          const key = `${project.prefix}-${r.number}`;
          if (!byKey.has(key)) byKey.set(key, []);
          byKey.get(key).push(linkFromRow(r));
        }
        return byKey;
      });
    },

    async listMembers(as, id) {
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        const { rows } = await c.query(
          `select m.user_id, m.role, u.email, u.name from app.project_members m join app.users u on u.id = m.user_id
           where m.project_id = $1 order by (m.role = 'owner') desc, lower(u.email)`,
          [project.uuid],
        );
        const invitations =
          project.role === 'owner'
            ? (
                await c.query('select id, email, role, created_at from app.invitations where project_id = $1 order by email', [
                  project.uuid,
                ])
              ).rows.map((r) => ({ id: r.id, email: r.email, role: r.role, invited: r.created_at.toISOString() }))
            : [];
        return {
          role: project.role,
          members: rows.map((r) => ({ id: r.user_id, email: r.email, name: r.name, role: r.role, you: r.user_id === as.userId })),
          invitations,
        };
      });
    },

    /**
     * Shares the project: with someone of the tenant at once, or else by an invitation that
     * waits for them to sign in with that address.
     */
    async addMember(as, id, input) {
      const email = emailInput(input?.email);
      const role = ROLES.includes(input?.role) ? input.role : 'editor';
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needOwner(project);
        const { rows } = await c.query(
          `select u.id from app.users u join app.tenant_members t on t.user_id = u.id and t.tenant_id = app.tid() and t.status = 'active'
           where lower(u.email) = $1 and u.status = 'active'`,
          [email],
        );
        if (rows.length) {
          await c.query(
            `insert into app.project_members (tenant_id, project_id, user_id, role) values (app.tid(), $1, $2, $3)
             on conflict (project_id, user_id) do update set role = excluded.role`,
            [project.uuid, rows[0].id, role],
          );
          return { added: rows[0].id };
        }
        const { rows: invited } = await c.query(
          `insert into app.invitations (tenant_id, email, project_id, role, invited_by) values (app.tid(), $1, $2, $3, app.uid())
           on conflict (tenant_id, lower(email), coalesce(project_id, '00000000-0000-0000-0000-000000000000')) do update set role = excluded.role
           returning id`,
          [email, project.uuid, role],
        );
        // What the invitation's email says (MI-44): who asks, into which project of which workspace.
        const { rows: about } = await c.query(
          'select (select name from app.tenants where id = app.tid()) as workspace, (select json_build_object(\'email\', email, \'name\', name) from app.users where id = app.uid()) as inviter',
        );
        return { invited: invited[0].id, email, role, project: project.name, workspace: about[0].workspace, inviter: about[0].inviter };
      });
    },

    async updateMember(as, id, userId, input) {
      const role = input?.role;
      if (!ROLES.includes(role)) throw new HttpError(400, 'invalid_role');
      if (!UUID.test(userId ?? '')) throw new HttpError(404, 'member_not_found');
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needOwner(project);
        const { rows } = await c.query('select role from app.project_members where project_id = $1 and user_id = $2 for update', [project.uuid, userId]);
        if (!rows.length) throw new HttpError(404, 'member_not_found');
        if (rows[0].role === 'owner' && role !== 'owner') await keepAnOwner(c, project);
        await c.query('update app.project_members set role = $3 where project_id = $1 and user_id = $2', [project.uuid, userId, role]);
      });
    },

    async removeMember(as, id, userId) {
      if (!UUID.test(userId ?? '')) throw new HttpError(404, 'member_not_found');
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needOwner(project);
        const { rows } = await c.query('select role from app.project_members where project_id = $1 and user_id = $2 for update', [project.uuid, userId]);
        if (!rows.length) throw new HttpError(404, 'member_not_found');
        if (rows[0].role === 'owner') await keepAnOwner(c, project);
        await c.query('delete from app.project_members where project_id = $1 and user_id = $2', [project.uuid, userId]);
      });
    },

    async removeInvitation(as, id, invitationId) {
      if (!UUID.test(invitationId ?? '')) throw new HttpError(404, 'invitation_not_found');
      return run(as, async (c) => {
        const project = await projectBySlug(c, id);
        needOwner(project);
        const { rowCount } = await c.query('delete from app.invitations where project_id = $1 and id = $2', [project.uuid, invitationId]);
        if (!rowCount) throw new HttpError(404, 'invitation_not_found');
      });
    },

    // -------------------------------------------------------------------------
    // Following changes

    async latestChange(as) {
      return run(as, async (c) => (await c.query('select coalesce(max(id), 0) as id from app.changes')).rows[0].id);
    },

    /**
     * The projects (by id) that changed after `cursor`, the cursor to ask from next, and how many
     * projects the caller sees (`seen`): fewer, and one was deleted or the caller taken off it (MI-40).
     */
    async changesSince(as, cursor) {
      return run(as, async (c) => {
        const { rows } = await c.query(
          `select app.projects_seen() as seen, coalesce((select json_agg(x order by x.id) from (
             select max(ch.id) as id, p.slug from app.changes ch join app.projects p on p.id = ch.project_id
             where ch.id > $1 group by p.slug) x), '[]') as changed`,
          [cursor],
        );
        const { seen, changed } = rows[0];
        return { cursor: changed.length ? Math.max(cursor, ...changed.map((r) => Number(r.id))) : cursor, projects: changed.map((r) => r.slug), seen };
      });
    },
  };

  async function keepAnOwner(c, project) {
    const { rows } = await c.query("select count(*)::int as n from app.project_members where project_id = $1 and role = 'owner'", [project.uuid]);
    if (rows[0].n < 2) throw new HttpError(409, 'last_owner');
  }
}
