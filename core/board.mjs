// The board's rules: what a card file holds (the backup and bin/import.mjs use them), the
// standard columns, and the checks on what the page sends. No file or database access here.
// Every project has these columns, under these names. A project can add its own between them
// (`columns` in project.json), and order them all as it likes. Proposed holds the cards an agent
// makes: people take them into To do or set them aside; agents leave them there (cloud/store.mjs).
export const STANDARD_COLUMNS = [
  { id: 'proposed', label: 'Proposed', note: 'Suggested by an agent: take it into To do, or set it aside' },
  { id: 'todo', label: 'To do', note: 'Ready to pick up' },
  { id: 'doing', label: 'In progress', note: 'Started' },
  { id: 'waiting', label: 'Waiting', note: 'Blocked on someone or something else' },
  { id: 'done', label: 'Done', note: 'Finished' },
];
export const STATUSES = STANDARD_COLUMNS.map((c) => c.id);
const CUSTOM_COLUMNS_MAX = 12;
export const COLORS = ['blue', 'violet', 'amber', 'teal', 'rose', 'green', 'slate'];
const PROJECT_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const PREFIX = /^[A-Z][A-Z0-9]{0,5}$/;
const KEY = /^[A-Z][A-Z0-9]{0,5}-[1-9]\d{0,5}$/;
/**
 * The parts of a project its agents may read, through MCP: its Tasks (the cards), its
 * Decisions (ADRs), its Reviews, its Files (the documents), its Skills and its Entities. The
 * page always shows them all; a project's settings keep a part from its agents. Each is open to
 * them unless kept, so a part added later is open everywhere; project.json and the database name
 * only the ones kept.
 */
// The memory, the documents of the folder Memory, is a part of its own (MI-11): kept apart from Files.
// So are the entities (ADR-7, MI-84).
const AGENT_PARTS = ['tasks', 'decisions', 'reviews', 'files', 'memory', 'skills', 'entities'];
/**
 * The jobs Mem-Island gives steps for that a project's skill may extend, and the prompts each
 * covers: a skill that extends one adds its steps to those prompts' (cloud/mcp.mjs).
 */
const SKILL_JOBS = { review: ['review', 'review_card'], card: ['next_card', 'work_on'], wrap_up: ['wrap_up'], release_notes: ['release_notes'] };
const SKILL_NAME = /^[a-z0-9][a-z0-9-]{0,39}$/;
const SKILL_MAX = 200_000;
/** The documents a skill carries, at most (062_skills.sql). */
const SKILL_FILES = 20;
/** The page's colours an account may choose; the first is the default. */
const THEMES = ['ocean', 'forest', 'grape', 'sunset', 'contrast'];
/**
 * How a project's release notes go (its agents' settings): a release a month or a day, and how
 * each is named. A name's pattern takes YYYY, YY, MMM (Aug), MM, M, DD and D; text in [ ] stays
 * as it is: "[v ]YY.MM" names August 2026 "v 26.08".
 */
const RELEASE_NOTES = { by: 'month', month: 'YY.MM', day: 'YY.MM.DD' };
/**
 * Related (the related tool, cloud/related.mjs): whether a project's agents may ask Jev what on
 * its board is about a subject, and how sure Jev must be of an item for it to be given. Off
 * unless its owners turn it on, since the board's text goes to Jev's provider.
 */
const RELATED = { on: false, threshold: 0.5 };
const RELATED_THRESHOLD = { min: 0.05, max: 0.95 };
/**
 * Links of the same findings (cloud/links.mjs, MI-22): whether Mem-Island asks Jev, as a review is
 * recorded, which of its findings are the same problem as an earlier finding, and how sure Jev
 * must be (between RELATED_THRESHOLD's bounds). Off unless the owners turn it on, since the
 * findings' text goes to Jev's provider; a wrong link costs more than a missed one, so it is sure.
 */
const REVIEW_LINKS = { on: false, threshold: 0.85 };
/**
 * The memory's assistant (cloud/assist.mjs, MI-23): models inside Mem-Island where they pay for the
 * memory, each piece on its own, off unless the owners turn it on, since the board's text goes to
 * the model's provider. `stale`: Jev asks of each Memory document whether a card done, an ADR's new
 * status or a merged pull request left it out of date. `meaning`: search by meaning beside the
 * words, with embeddings (its threshold the least cosine similarity). `checks`: Jev weighs a Memory
 * document an agent writes against the accepted ADRs and the other Memory documents. `decisions`:
 * Jev finds a decision in a comment a person writes on the page. Advice, never an action.
 */
const MEMORY_ASSIST = {
  stale: { on: false, threshold: 0.7 },
  // A question against a whole card or document comes out less near than two texts do: 0.5 found
  // nothing on Mem-Island's own board, 0.4 what was meant (2026-11-07).
  meaning: { on: false, threshold: 0.4 },
  checks: { on: false, threshold: 0.8 },
  decisions: { on: false, threshold: 0.8 },
};
/**
 * A project's language (MI-21): what agents write on its board is written in it. A BCP 47 tag
 * (en, el, pt-BR); English for the projects made before it was asked.
 */
const LANGUAGE = 'en';

/** A language tag as a project keeps it: one Intl knows, in its canonical form; null otherwise. */
function languageTag(value) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8}){0,3}$/.test(text)) return null;
  try {
    return Intl.getCanonicalLocales(text)[0];
  } catch {
    return null;
  }
}

/** A language's name in English, as agents and the page read it: Greek for el. */
function languageName(tag) {
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(tag) ?? tag;
  } catch {
    return tag;
  }
}

/** A project's language from the API: a tag Intl knows, else refused. */
function languageInput(value) {
  const tag = languageTag(value);
  if (!tag) throw new HttpError(400, 'invalid_language');
  return tag;
}
/**
 * A project's memory as get_project gives it (cloud/mcp.mjs), in tiers with a limit each, in tokens
 * (ADR-28, MI-152): the brief (Current state), the index of every accepted decision, of the
 * entities, of the documents of Files and of the skills, and the core, the bodies its owners want
 * whole. A tier never takes room from another. The core is the documents of the folder Memory
 * and the accepted ADRs kept always in memory, in their owners' order, each in full up to the
 * budget (the core's limit, in tokens); what does not fit goes by name and its description, and
 * what comes after it still goes in full if it fits. The order names a document of Memory by id
 * (by name in project.json) and an ADR by key; what it does not name comes after, the documents
 * by name, then the ADRs.
 */
const MEMORY = { order: [], budget: 8_000 };
const TIERS = { brief: 4_000, decisions: 10_000, entities: 4_000, documents: 3_000, skills: 1_000 };

/**
 * What a text costs in tokens, as the board counts it: its own estimate, the same for every
 * model and every language, never a model's tokenizer. An ASCII character is a quarter of a
 * token, one of the Latin and Greek ranges (up to U+07FF) three fifths, anything else one.
 */
function countTokens(text) {
  let tokens = 0;
  for (const char of String(text ?? '')) {
    const code = char.codePointAt(0);
    tokens += code < 0x80 ? 0.25 : code < 0x800 ? 0.6 : 1;
  }
  return Math.ceil(tokens);
}

/** The items of a tier that fit its limit in tokens, in order: the rest are only counted (`more`). */
function withinTier(items, limit, cost) {
  const kept = [];
  let tokens = 0;
  for (const item of items) {
    const price = cost(item);
    if (tokens + price > limit) break;
    tokens += price;
    kept.push(item);
  }
  return { kept, more: items.length - kept.length, tokens };
}
const MEMORY_BUDGET = { min: 1_000, max: 100_000 };
const MEMORY_ORDER_MAX = 500;
const ADR_KEY = /^ADR-[1-9]\d{0,5}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TAG_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const FIELDS = ['title', 'status', 'tag', 'group', 'order', 'created', 'started', 'updated', 'done', 'due', 'repeat', 'follows', 'criteria', 'scope', 'waitingOn'];
// Whom a card in Waiting waits on (ADR-4, MI-72): a member, by email (waitingOn: ann@example.com).
const EMAIL = /^[^\s@]+@[^\s@]+$/;
// What a card touches in its repository (MI-110): up to 30 paths or globs (scope: web/Sidebar.jsx, cloud/migrations/**).
const SCOPE_MAX = 30;
// What done means for a card: up to 30 lines to tick (criteria: "- [x] Tests pass\n- [ ] Docs").
const CRITERIA_MAX = 30;
// How often a card repeats: done, it makes the next one (repeat: every 90 days).
const REPEAT_UNITS = ['day', 'week', 'month'];
const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
const IGNORED_FILE = /^\.|~$|\.(tmp|swp|swx)$/;
// A project's vault: env.json holds its variables, notes and the index of its files, each
// file encrypted on its own in vault/<id>. The page keeps a file to 5 MB.
const ENV_MAX_BYTES = 2_000_000;
const BLOB_ID = /^[0-9a-f]{32}$/;
const BLOB_MAX = 5 * 1024 * 1024 + 1024;

class HttpError extends Error {
  /** `details` go with the code in the answer: who holds a card, say. */
  constructor(status, code, details = null) {
    super(code);
    this.status = status;
    this.code = code;
    if (details) this.details = details;
  }
}

/** The calendar day, as YYYY-MM-DD: this machine's, or that of `timeZone` (an IANA name). */
const today = (timeZone) => {
  try {
    return new Date().toLocaleDateString('sv-SE', timeZone ? { timeZone } : {});
  } catch {
    return new Date().toLocaleDateString('sv-SE');
  }
};
const now = () => new Date().toISOString();
const keyNumber = (key) => Number(/-(\d+)$/.exec(key)?.[1] ?? 0);
const byOrder = (a, b) => a.order - b.order || keyNumber(a.key) - keyNumber(b.key);

// ---------------------------------------------------------------------------
// Card files

/**
 * Reads a card file: a `---` header of `name: value` lines, then the Markdown body.
 * It never fails: whatever cannot be understood falls back to a default and is listed in
 * `problems`, so the page can point at it. Unknown fields are kept in `extra`. `statuses` are
 * the ids of the project's columns.
 */
export function parseCard(key, text, statuses = STATUSES) {
  const src = text.replace(/\r\n?/g, '\n');
  const match = /^---\n([\s\S]*?)\n---(?:\n|$)([\s\S]*)$/.exec(src);
  const meta = {};
  const extra = {};
  const problems = [];
  let body = src;
  if (!match) {
    problems.push('No header: the file has to start with a --- header (see the README).');
  } else {
    body = match[2];
    match[1].split('\n').forEach((line, i) => {
      if (!line.trim()) return;
      const at = line.indexOf(':');
      if (at < 1) {
        problems.push(`Header line ${i + 2} cannot be read: write it as name: value.`);
        return;
      }
      const name = line.slice(0, at).trim();
      let value = line.slice(at + 1).trim();
      if (value.startsWith('"')) {
        try {
          value = String(JSON.parse(value));
        } catch {
          problems.push(`The value of "${name}" starts with a quote but does not end as quoted text.`);
        }
      }
      if (name in meta || name in extra) problems.push(`"${name}" appears twice; the last one counts.`);
      if (FIELDS.includes(name)) {
        meta[name] = value;
      } else {
        extra[name] = value;
        problems.push(`Unknown field "${name}": kept, but the board does not use it.`);
      }
    });
  }

  let status = meta.status;
  if (status === undefined) {
    if (match) problems.push('No status: shown in To do.');
    status = 'todo';
  } else if (!statuses.includes(status)) {
    const known = `${statuses.slice(0, -1).join(', ')} or ${statuses.at(-1)}`;
    problems.push(`Unknown status "${status}": use ${known}. Shown in To do.`);
    status = 'todo';
  }
  if (match && !meta.title) problems.push('No title.');
  let tag = meta.tag ?? '';
  if (tag && !TAG_ID.test(tag)) {
    problems.push(`"${tag}" is not a tag id: use lowercase letters, digits and dashes.`);
    tag = '';
  }
  let order = 0;
  if (meta.order !== undefined) {
    order = Number(meta.order);
    if (meta.order === '' || !Number.isFinite(order)) {
      problems.push(`Order "${meta.order}" is not a number.`);
      order = 0;
    }
  }
  for (const field of ['created', 'started', 'done']) {
    if (meta[field] && !DAY.test(meta[field])) {
      problems.push(`${field[0].toUpperCase()}${field.slice(1)} "${meta[field]}" is not a day (YYYY-MM-DD).`);
    }
  }
  if (meta.done && status !== 'done') problems.push('It has a done day but is not in Done.');
  let due = String(meta.due ?? '');
  if (due && !DAY.test(due)) {
    problems.push(`Due "${due}" is not a day (YYYY-MM-DD).`);
    due = '';
  }
  const repeat = meta.repeat ? parseRepeat(meta.repeat) : null;
  if (meta.repeat && !repeat) problems.push(`Repeat "${meta.repeat}" cannot be read: write it as every 90 days, every week or every 2 months.`);
  const criteria = meta.criteria ? parseCriteria(meta.criteria) : [];
  if (meta.criteria && !criteria.length) problems.push('Criteria cannot be read: write them as - [ ] lines.');
  const scope = meta.scope ? parseScope(meta.scope) : [];
  const waitingEmail = String(meta.waitingOn ?? '').trim();
  if (waitingEmail && !EMAIL.test(waitingEmail)) problems.push(`Waiting on "${waitingEmail}" is not an email address.`);
  let follows = String(meta.follows ?? '');
  if (follows && !KEY.test(follows)) {
    problems.push(`Follows "${follows}" is not a card key.`);
    follows = '';
  }
  if (meta.updated && Number.isNaN(Date.parse(meta.updated))) {
    problems.push(`Updated "${meta.updated}" is not a date and time.`);
  }

  return {
    key,
    title: String(meta.title || key),
    status,
    tag,
    group: String(meta.group ?? ''),
    order,
    created: String(meta.created ?? ''),
    started: String(meta.started ?? ''),
    updated: String(meta.updated ?? ''),
    done: String(meta.done ?? ''),
    due,
    repeat,
    follows,
    criteria,
    scope,
    ...(status === 'waiting' && EMAIL.test(waitingEmail) ? { waitingOn: { name: waitingEmail, email: waitingEmail } } : {}),
    body: body.replace(/^\n+/, '').trimEnd(),
    extra,
    problems,
  };
}

/** Adds the problems only the project can see: an unknown tag, a foreign prefix. */
function checkInProject(card, project) {
  if (card.tag && !project.tags.some((t) => t.id === card.tag)) {
    card.problems.push(`Tag "${card.tag}" is not one of this project's tags.`);
  }
  if (!card.key.startsWith(`${project.prefix}-`)) {
    card.problems.push(`The key's prefix is not this project's (${project.prefix}).`);
  }
  return card;
}

const statusesOf = (project) => project.columns.map((c) => c.id);

/** A card file read as its project shows it. */
const cardInProject = (project, key, text) => checkInProject(parseCard(key, text, statusesOf(project)), project);

function headerValue(value) {
  const text = String(value);
  return /^[\s"']|\s$|[\n\r]/.test(text) ? JSON.stringify(text) : text;
}

export function serializeCard(card) {
  const lines = ['---'];
  for (const field of FIELDS) {
    let value = field === 'repeat' && card.repeat ? repeatText(card.repeat) : card[field];
    if (field === 'criteria') value = card.criteria?.length ? criteriaText(card.criteria) : '';
    if (field === 'scope') value = card.scope?.length ? card.scope.join(', ') : '';
    if (field === 'waitingOn') value = card.status === 'waiting' ? (card.waitingOn?.email ?? '') : '';
    if (value === undefined || value === null || value === '') continue;
    lines.push(`${field}: ${headerValue(value)}`);
  }
  for (const [name, value] of Object.entries(card.extra ?? {})) {
    lines.push(`${name}: ${headerValue(value)}`);
  }
  lines.push('---');
  return `${lines.join('\n')}\n${card.body ? `\n${card.body.trimEnd()}\n` : ''}`;
}

// ---------------------------------------------------------------------------
// Input checks

function slug(text) {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');
}

function oneLine(value, max, code) {
  if (typeof value !== 'string') throw new HttpError(400, code);
  const text = value.replace(/\s+/g, ' ').trim();
  if (text.length > max) throw new HttpError(400, code);
  return text;
}

function cardInput(input, { partial, statuses }) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new HttpError(400, 'invalid_body');
  }
  const out = {};
  if (!partial || 'title' in input) {
    out.title = oneLine(input.title ?? '', 300, 'invalid_title');
    if (!out.title) throw new HttpError(400, 'invalid_title');
  }
  if ('status' in input) {
    if (!statuses.includes(input.status)) throw new HttpError(400, 'invalid_status');
    out.status = input.status;
  }
  if ('tag' in input) {
    if (input.tag !== '' && !(typeof input.tag === 'string' && TAG_ID.test(input.tag))) {
      throw new HttpError(400, 'invalid_tag');
    }
    out.tag = input.tag;
  }
  if ('group' in input) out.group = oneLine(input.group, 120, 'invalid_group');
  if ('order' in input) {
    if (typeof input.order !== 'number' || !Number.isFinite(input.order)) {
      throw new HttpError(400, 'invalid_order');
    }
    out.order = input.order;
  }
  if ('body' in input) {
    if (typeof input.body !== 'string' || input.body.length > 200_000) {
      throw new HttpError(400, 'invalid_body_text');
    }
    out.body = input.body.replace(/\r\n?/g, '\n').trim();
  }
  if ('due' in input) {
    if (input.due !== '' && !(typeof input.due === 'string' && DAY.test(input.due))) throw new HttpError(400, 'invalid_due');
    out.due = input.due;
  }
  if ('repeat' in input) out.repeat = repeatInput(input.repeat);
  if ('criteria' in input) out.criteria = criteriaInput(input.criteria);
  if ('scope' in input) out.scope = scopeInput(input.scope);
  return out;
}

/** A path or glob as a card's scope keeps it: no leading ./ or /, no spaces around it. */
const scopePath = (text) =>
  String(text)
    .trim()
    .replace(/^(\.\/|\/)+/, '');

/** A card file's scope, "a, b/**": the paths that can be read, up to SCOPE_MAX. */
function parseScope(text) {
  return [...new Set(String(text).split(',').map(scopePath).filter((p) => p && p.length <= 200))].slice(0, SCOPE_MAX);
}

/**
 * A card's scope from the API (MI-110): up to 30 paths or globs of its repository, each one line of
 * up to 200 characters with no comma; the same one twice is kept once.
 */
function scopeInput(value) {
  if (!Array.isArray(value) || value.length > SCOPE_MAX) throw new HttpError(400, 'invalid_scope');
  const out = [];
  for (const item of value) {
    if (typeof item !== 'string') throw new HttpError(400, 'invalid_scope');
    const path = scopePath(item);
    if (!path || path.length > 200 || /[\n\r,]/.test(path)) throw new HttpError(400, 'invalid_scope');
    if (!out.includes(path)) out.push(path);
  }
  return out;
}

const WILD = /[*?[{]/;

/**
 * Whether two paths or globs of a scope may name the same file: equal, one a folder of the other,
 * or the part of each before its first wildcard a start of the other's. It errs towards an overlap:
 * a warning, never a refusal.
 */
export function pathsOverlap(a, b) {
  const folder = (p) => p.replace(/\/+$/, '');
  if (!WILD.test(a) && !WILD.test(b)) {
    const x = folder(a);
    const y = folder(b);
    return x === y || y.startsWith(`${x}/`) || x.startsWith(`${y}/`);
  }
  const lead = (p) => (WILD.test(p) ? p.slice(0, p.search(WILD)) : `${folder(p)}/`);
  const x = lead(a);
  const y = lead(b);
  return x.startsWith(y) || y.startsWith(x);
}

/** A card is live while a session holds it or it is in Doing. */
export const liveCard = (card) => Boolean(card.claim) || card.status === 'doing';

/**
 * The live cards of `cards` whose scope or entities overlap `card`'s (MI-110), each with what of
 * them it shares: the paths of its own scope that overlap, and the entities both name.
 */
export function overlapsOf(card, cards) {
  const mine = card.scope ?? [];
  const named = new Map((card.entities ?? []).map((e) => [e.id, e.name]));
  const out = [];
  for (const other of cards) {
    if (other.key === card.key || !liveCard(other)) continue;
    const paths = (other.scope ?? []).filter((p) => mine.some((q) => pathsOverlap(p, q)));
    const entities = (other.entities ?? []).filter((e) => named.has(e.id)).map((e) => e.name);
    if (!paths.length && !entities.length) continue;
    out.push({
      key: other.key,
      title: other.title,
      ...(other.claim ? { holder: other.claim.holder, ...(other.claim.branch ? { branch: other.claim.branch } : {}) } : {}),
      ...(paths.length ? { paths } : {}),
      ...(entities.length ? { entities } : {}),
    });
  }
  return out;
}

/**
 * The members a comment mentions (ADR-4, MI-73): `@` and a member's email or name, whatever its
 * case, not in the middle of a word and not followed by more of one ("@ann" is not "@anna").
 * Where two names start at the same `@`, the longer one is meant ("@Ann Lee" over "@Ann"). What
 * matches no member stays text. `members` are `{ id, name, email }`; the ids, each once, in the text's order.
 */
export function mentionsIn(body, members) {
  const text = String(body ?? '');
  if (!text.includes('@')) return [];
  const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const found = [];
  for (const m of members) {
    for (const said of [m.email, m.name]) {
      const words = String(said ?? '').trim();
      if (!words) continue;
      const pattern = new RegExp(`(^|[^\\p{L}\\p{N}_@.])@(${escape(words).replace(/\s+/g, '\\s+')})(?![\\p{L}\\p{N}_@]|[.-][\\p{L}\\p{N}])`, 'giu');
      for (const hit of text.matchAll(pattern)) found.push({ at: hit.index + hit[1].length, length: hit[2].length, id: m.id });
    }
  }
  // The longest at each `@`, once a member, in the order the text names them.
  const taken = new Map();
  for (const hit of found.sort((a, b) => b.length - a.length)) if (!taken.has(hit.at)) taken.set(hit.at, hit.id);
  return [...new Set([...taken].sort((a, b) => a[0] - b[0]).map(([, id]) => id))];
}

/** Criteria as a card file keeps them, "- [x] text" lines; what is not one is left out. */
function parseCriteria(text) {
  return String(text ?? '')
    .split('\n')
    .map((line) => /^\s*- \[([ xX])\] (.+)$/.exec(line))
    .filter(Boolean)
    .slice(0, CRITERIA_MAX)
    .map((m) => ({ text: m[2].trim().slice(0, 300), done: m[1] !== ' ' }))
    .filter((c) => c.text);
}

function criteriaText(criteria) {
  return criteria.map((c) => `- [${c.done ? 'x' : ' '}] ${c.text}`).join('\n');
}

/**
 * Criteria from the API: [{ text, done }], up to 30, each text one line of up to 300
 * characters. `via` stays on a ticked one (who ticked it: page, mcp or cli), as the store sets it.
 */
function criteriaInput(value) {
  if (!Array.isArray(value) || value.length > CRITERIA_MAX) throw new HttpError(400, 'invalid_criteria');
  return value.map((c) => {
    if (!c || typeof c !== 'object' || typeof c.text !== 'string' || ('done' in c && typeof c.done !== 'boolean')) throw new HttpError(400, 'invalid_criteria');
    const text = c.text.replace(/\s+/g, ' ').trim();
    if (!text || text.length > 300) throw new HttpError(400, 'invalid_criteria');
    return { text, done: c.done === true };
  });
}

/** "every 90 days", "every week", "every 2 months" as { every, unit }; null when it is not one. */
function parseRepeat(text) {
  const m = /^every\s+(?:(\d{1,3})\s+)?(day|week|month)s?$/i.exec(String(text ?? '').trim());
  if (!m) return null;
  const every = m[1] ? Number(m[1]) : 1;
  return every >= 1 && every <= 365 ? { every, unit: m[2].toLowerCase() } : null;
}

/** A repeat in words, as a card file keeps it. */
function repeatText({ every, unit }) {
  return every === 1 ? `every ${unit}` : `every ${every} ${unit}s`;
}

/** A repeat from the API: { every, unit }, its words, or null for none. */
function repeatInput(value) {
  if (value === null || value === '') return null;
  if (typeof value === 'string') {
    const repeat = parseRepeat(value);
    if (!repeat) throw new HttpError(400, 'invalid_repeat');
    return repeat;
  }
  if (!value || typeof value !== 'object' || !Number.isInteger(value.every) || value.every < 1 || value.every > 365 || !REPEAT_UNITS.includes(value.unit)) {
    throw new HttpError(400, 'invalid_repeat');
  }
  return { every: value.every, unit: value.unit };
}

/** The day `repeat` after `day` (YYYY-MM-DD): a month later keeps its day, or the month's last. */
function addRepeat(day, { every, unit }) {
  const [y, m, d] = day.split('-').map(Number);
  let date;
  if (unit === 'month') {
    const first = new Date(Date.UTC(y, m - 1 + every, 1));
    const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
    date = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(d, last)));
  } else {
    date = new Date(Date.UTC(y, m - 1, d + every * (unit === 'week' ? 7 : 1)));
  }
  return date.toISOString().slice(0, 10);
}

function tagsInput(tags) {
  if (!Array.isArray(tags) || tags.length > 24) throw new HttpError(400, 'invalid_tags');
  const seen = new Set();
  return tags.map((tag, i) => {
    if (!tag || typeof tag !== 'object') throw new HttpError(400, 'invalid_tags');
    const label = oneLine(tag.label ?? '', 40, 'invalid_tags');
    if (!label) throw new HttpError(400, 'invalid_tags');
    const base = typeof tag.id === 'string' && TAG_ID.test(tag.id) ? tag.id : slug(label) || 'tag';
    let id = base;
    for (let n = 2; seen.has(id); n += 1) id = `${base.slice(0, 34)}-${n}`;
    seen.add(id);
    return { id, label, color: COLORS.includes(tag.color) ? tag.color : 'slate' };
  });
}

const standardColumn = (id) => {
  const column = STANDARD_COLUMNS.find((c) => c.id === id);
  return column && { ...column, standard: true };
};
const defaultColumns = () => STANDARD_COLUMNS.map((c) => standardColumn(c.id));

/**
 * Proposed came after the other standard columns: a project of before it (or a page that does
 * not know it) has it just before To do, a step from where its cards go. Not a problem to report.
 */
function withProposed(columns, proposed) {
  if (columns.some((c) => c?.id === 'proposed')) return columns;
  const todo = columns.findIndex((c) => c?.id === 'todo');
  return [...columns.slice(0, Math.max(todo, 0)), proposed, ...columns.slice(Math.max(todo, 0))];
}

/**
 * Checks the columns the page sends: all the standard ones, by id, and the project's own,
 * each with a label. A column the page read keeps its id; a new one gets one from its label
 * that no column has, nor had (`previous`), so that no card lands in it by mistake. A page of
 * before Proposed leaves it out: it goes just before To do.
 */
function columnsInput(columns, previous = []) {
  if (Array.isArray(columns)) columns = withProposed(columns, { id: 'proposed' });
  if (!Array.isArray(columns) || columns.length > STATUSES.length + CUSTOM_COLUMNS_MAX) {
    throw new HttpError(400, 'invalid_columns');
  }
  const validId = (id) => typeof id === 'string' && TAG_ID.test(id);
  const taken = new Set([...STATUSES, ...columns.map((c) => c?.id).filter(validId), ...previous.map((c) => c.id)]);
  const seen = new Set();
  const out = columns.map((column) => {
    if (!column || typeof column !== 'object') throw new HttpError(400, 'invalid_columns');
    const standard = standardColumn(column.id);
    if (standard) {
      if (seen.has(standard.id)) throw new HttpError(400, 'invalid_columns');
      seen.add(standard.id);
      return standard;
    }
    const label = oneLine(column.label ?? '', 40, 'invalid_columns');
    if (!label) throw new HttpError(400, 'invalid_columns');
    let id = column.id;
    if (!validId(id) || seen.has(id)) {
      const base = slug(label) || 'column';
      id = base;
      for (let n = 2; taken.has(id) || seen.has(id); n += 1) id = `${base.slice(0, 34)}-${n}`;
    }
    seen.add(id);
    return { id, label, note: oneLine(column.note ?? '', 120, 'invalid_columns'), standard: false };
  });
  if (STATUSES.some((s) => !seen.has(s))) throw new HttpError(400, 'invalid_columns');
  return out;
}

function base64Bytes(value, min, max) {
  if (typeof value !== 'string' || value.length % 4 || !BASE64.test(value)) return false;
  const bytes = Buffer.from(value, 'base64').length;
  return bytes >= min && bytes <= max;
}

/**
 * Checks a project's encrypted vault. The page encrypts it with the owner's passphrase before
 * it is sent, so the server only ever sees this envelope. Version 2 holds a data key wrapped
 * by the passphrase's key; version 1, without one, is still read but no longer written.
 */
function envInput(env, { write = false } = {}) {
  const kdf = env?.kdf;
  const version = env?.version;
  const valid =
    env &&
    typeof env === 'object' &&
    (version === 2 || (version === 1 && !write)) &&
    env.cipher === 'AES-256-GCM' &&
    kdf &&
    typeof kdf === 'object' &&
    kdf.name === 'PBKDF2' &&
    kdf.hash === 'SHA-256' &&
    Number.isInteger(kdf.iterations) &&
    kdf.iterations >= 100_000 &&
    kdf.iterations <= 10_000_000 &&
    base64Bytes(kdf.salt, 16, 64) &&
    (version === 1 || base64Bytes(env.key, 60, 60)) &&
    base64Bytes(env.iv, 12, 12) &&
    base64Bytes(env.data, 16, ENV_MAX_BYTES);
  if (!valid) throw new HttpError(400, 'invalid_env');
  const { name, hash, iterations, salt } = kdf;
  return {
    version,
    cipher: 'AES-256-GCM',
    kdf: { name, hash, iterations, salt },
    ...(version === 2 ? { key: env.key } : {}),
    iv: env.iv,
    data: env.data,
  };
}

/** Reads project.json leniently, listing in `problems` what it had to leave out or guess. */
function normalizeProject(id, raw) {
  const problems = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    problems.push('project.json does not hold an object.');
    raw = {};
  }
  if (!raw.name) problems.push('project.json has no name; the folder name is shown.');
  let prefix = raw.prefix;
  if (!PREFIX.test(prefix ?? '')) {
    prefix = id.replace(/[^a-z0-9]/g, '').slice(0, 3).toUpperCase() || 'P';
    if (!/^[A-Z]/.test(prefix)) prefix = `P${prefix}`.slice(0, 6);
    problems.push(
      `The key prefix "${raw.prefix ?? ''}" is not valid (1–6 capital letters or digits, starting with a letter); ${prefix} is used.`,
    );
  }
  const tags = [];
  if (raw.tags !== undefined && !Array.isArray(raw.tags)) problems.push('"tags" in project.json is not a list.');
  for (const tag of Array.isArray(raw.tags) ? raw.tags : []) {
    if (!tag || !TAG_ID.test(tag.id ?? '')) {
      problems.push(`A tag without a valid id is left out: ${JSON.stringify(tag)?.slice(0, 80)}.`);
      continue;
    }
    if (tags.some((t) => t.id === tag.id)) {
      problems.push(`Tag "${tag.id}" is listed twice; the first one counts.`);
      continue;
    }
    if (tag.color !== undefined && !COLORS.includes(tag.color)) {
      problems.push(`Tag "${tag.id}" has an unknown colour "${tag.color}"; slate is used.`);
    }
    tags.push({
      id: tag.id,
      label: String(tag.label || tag.id),
      color: COLORS.includes(tag.color) ? tag.color : 'slate',
    });
  }
  return {
    id,
    name: String(raw.name || id),
    description: String(raw.description || ''),
    prefix,
    tags,
    columns: normalizeColumns(raw.columns, problems),
    agentAccess: normalizeAgentAccess(raw.agentAccess, problems),
    releaseNotes: normalizeReleaseNotes(raw.releaseNotes, problems),
    related: normalizeRelated(raw.related, problems),
    reviewLinks: normalizeReviewLinks(raw.reviewLinks, problems),
    memoryAssist: normalizeMemoryAssist(raw.memoryAssist, problems),
    language: normalizeLanguage(raw.language, problems),
    memory: normalizeMemory(raw.memory, problems),
    problems,
  };
}

/** Each part open to agents (true) or kept from them (false); what `raw` does not keep is open. */
function normalizeAgentAccess(raw, problems = []) {
  const access = Object.fromEntries(AGENT_PARTS.map((part) => [part, true]));
  if (raw === undefined || raw === null) return access;
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    problems.push('"agentAccess" in project.json is not an object; agents read every part.');
    return access;
  }
  for (const part of AGENT_PARTS) if (raw[part] === false) access[part] = false;
  return access;
}

/** A change of what agents read, from the API ({"reviews": false}), over the project's own. */
function agentAccessInput(input, current = normalizeAgentAccess(undefined)) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new HttpError(400, 'invalid_agent_access');
  const access = { ...current };
  for (const [part, open] of Object.entries(input)) {
    if (!AGENT_PARTS.includes(part) || typeof open !== 'boolean') throw new HttpError(400, 'invalid_agent_access');
    access[part] = open;
  }
  return access;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const RELEASE_TOKENS = /\[[^\]]*\]|YYYY|YY|MMM|MM|M|DD|D/g;

/** A release's name: `day` (YYYY-MM-DD) written as `pattern` says. */
function releaseName(day, pattern) {
  const [y, m, d] = day.split('-');
  const parts = { YYYY: y, YY: y.slice(2), MMM: MONTHS[Number(m) - 1], MM: m, M: String(Number(m)), DD: d, D: String(Number(d)) };
  return pattern.replace(RELEASE_TOKENS, (token) => (token.startsWith('[') ? token.slice(1, -1) : parts[token]));
}

/** Whether a pattern names a month (a year and a month), or a day (and a day too). */
function releasePattern(pattern, by) {
  if (typeof pattern !== 'string' || !pattern.trim() || pattern.length > 40 || /[\u0000-\u001f\u007f]/.test(pattern)) return false;
  const tokens = (pattern.match(RELEASE_TOKENS) ?? []).filter((t) => !t.startsWith('['));
  const has = (...names) => tokens.some((t) => names.includes(t));
  return has('YYYY', 'YY') && has('MMM', 'MM', 'M') && (by === 'month' || has('DD', 'D'));
}

/** A project's release notes settings, the defaults for what it does not say. */
function normalizeReleaseNotes(raw, problems = []) {
  const notes = { ...RELEASE_NOTES };
  if (raw === undefined || raw === null) return notes;
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    problems.push('"releaseNotes" in project.json is not an object; the defaults are used.');
    return notes;
  }
  if (raw.by === 'month' || raw.by === 'day') notes.by = raw.by;
  for (const by of ['month', 'day']) {
    if (raw[by] === undefined) continue;
    if (releasePattern(raw[by], by)) notes[by] = raw[by];
    else problems.push(`The release notes' ${by} name "${raw[by]}" cannot name a ${by}; ${notes[by]} is used.`);
  }
  return notes;
}

/** A change of a project's release notes settings from the API, over its own. */
function releaseNotesInput(input, current = { ...RELEASE_NOTES }) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new HttpError(400, 'invalid_release_notes');
  const next = { ...current };
  if ('by' in input) {
    if (input.by !== 'month' && input.by !== 'day') throw new HttpError(400, 'invalid_release_notes');
    next.by = input.by;
  }
  for (const by of ['month', 'day']) {
    if (!(by in input)) continue;
    if (!releasePattern(input[by], by)) throw new HttpError(400, 'invalid_release_name', { by });
    next[by] = input[by].trim();
  }
  return next;
}

/** The settings as project.json and the database keep them: only what is not the default. */
function releaseNotesForFile(notes) {
  return Object.fromEntries(Object.entries(notes ?? {}).filter(([k, v]) => k in RELEASE_NOTES && v !== RELEASE_NOTES[k]));
}

/** A threshold Related takes: a probability between its bounds, to two places. */
function relatedThreshold(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < RELATED_THRESHOLD.min || value > RELATED_THRESHOLD.max) return null;
  return Math.round(value * 100) / 100;
}

/** A project's Related settings, the defaults for what it does not say. */
function normalizeRelated(raw, problems = []) {
  const related = { ...RELATED };
  if (raw === undefined || raw === null) return related;
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    problems.push('"related" in project.json is not an object; Related is off.');
    return related;
  }
  if (raw.on === true) related.on = true;
  if (raw.threshold !== undefined) {
    const threshold = relatedThreshold(raw.threshold);
    if (threshold === null) problems.push(`Related's threshold ${JSON.stringify(raw.threshold)} is not between ${RELATED_THRESHOLD.min} and ${RELATED_THRESHOLD.max}; ${RELATED.threshold} is used.`);
    else related.threshold = threshold;
  }
  return related;
}

/** A project's language as project.json says it, English when it says none or none Intl knows. */
function normalizeLanguage(raw, problems = []) {
  if (raw === undefined || raw === null) return LANGUAGE;
  const tag = languageTag(raw);
  if (!tag) problems.push(`"language" ${JSON.stringify(raw)} in project.json is no language tag; ${LANGUAGE} is used.`);
  return tag ?? LANGUAGE;
}

/** A project's settings for linking the same findings, the defaults for what it does not say. */
function normalizeReviewLinks(raw, problems = []) {
  const links = { ...REVIEW_LINKS };
  if (raw === undefined || raw === null) return links;
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    problems.push('"reviewLinks" in project.json is not an object; the same findings are not linked.');
    return links;
  }
  if (raw.on === true) links.on = true;
  if (raw.threshold !== undefined) {
    const threshold = relatedThreshold(raw.threshold);
    if (threshold === null) problems.push(`The links' threshold ${JSON.stringify(raw.threshold)} is not between ${RELATED_THRESHOLD.min} and ${RELATED_THRESHOLD.max}; ${REVIEW_LINKS.threshold} is used.`);
    else links.threshold = threshold;
  }
  return links;
}

/** A change of a project's settings for linking the same findings, from the API ({"on": true}). */
function reviewLinksInput(input, current = { ...REVIEW_LINKS }) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new HttpError(400, 'invalid_review_links');
  const next = { ...current };
  for (const [field, value] of Object.entries(input)) {
    if (field === 'on' && typeof value === 'boolean') next.on = value;
    else if (field === 'threshold' && relatedThreshold(value) !== null) next.threshold = relatedThreshold(value);
    else throw new HttpError(400, 'invalid_review_links', { field });
  }
  return next;
}

/** The settings as project.json and the database keep them: only what is not the default. */
function reviewLinksForFile(links) {
  return Object.fromEntries(Object.entries(links ?? {}).filter(([k, v]) => k in REVIEW_LINKS && v !== REVIEW_LINKS[k]));
}

/** A project's settings for the memory's assistant, piece by piece, the defaults for what it does not say. */
function normalizeMemoryAssist(raw, problems = []) {
  const assist = Object.fromEntries(Object.entries(MEMORY_ASSIST).map(([piece, d]) => [piece, { ...d }]));
  if (raw === undefined || raw === null) return assist;
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    problems.push('"memoryAssist" in project.json is not an object; the memory\'s assistant is off.');
    return assist;
  }
  for (const [piece, given] of Object.entries(raw)) {
    if (!(piece in MEMORY_ASSIST) || !given || typeof given !== 'object' || Array.isArray(given)) {
      problems.push(`"memoryAssist.${piece}" in project.json is not a piece of the memory's assistant; it is left out.`);
      continue;
    }
    if (given.on === true) assist[piece].on = true;
    if (given.threshold !== undefined) {
      const threshold = relatedThreshold(given.threshold);
      if (threshold === null) problems.push(`The threshold of "memoryAssist.${piece}" ${JSON.stringify(given.threshold)} is not between ${RELATED_THRESHOLD.min} and ${RELATED_THRESHOLD.max}; ${MEMORY_ASSIST[piece].threshold} is used.`);
      else assist[piece].threshold = threshold;
    }
  }
  return assist;
}

/** A change of the memory's assistant from the API ({"stale": {"on": true}}), over the project's own. */
function memoryAssistInput(input, current = normalizeMemoryAssist(undefined)) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new HttpError(400, 'invalid_memory_assist');
  const next = Object.fromEntries(Object.entries(current).map(([piece, s]) => [piece, { ...s }]));
  for (const [piece, change] of Object.entries(input)) {
    if (!(piece in MEMORY_ASSIST) || !change || typeof change !== 'object' || Array.isArray(change)) throw new HttpError(400, 'invalid_memory_assist', { field: piece });
    for (const [field, value] of Object.entries(change)) {
      if (field === 'on' && typeof value === 'boolean') next[piece].on = value;
      else if (field === 'threshold' && relatedThreshold(value) !== null) next[piece].threshold = relatedThreshold(value);
      else throw new HttpError(400, 'invalid_memory_assist', { field: `${piece}.${field}` });
    }
  }
  return next;
}

/** The memory's assistant as project.json and the database keep it: only what is not the default. */
function memoryAssistForFile(assist) {
  const out = {};
  for (const [piece, d] of Object.entries(MEMORY_ASSIST)) {
    const kept = Object.fromEntries(Object.entries(assist?.[piece] ?? {}).filter(([k, v]) => k in d && v !== d[k]));
    if (Object.keys(kept).length) out[piece] = kept;
  }
  return out;
}

/** A change of a project's Related settings from the API ({"on": true}), over its own. */
function relatedInput(input, current = { ...RELATED }) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new HttpError(400, 'invalid_related');
  const next = { ...current };
  for (const [field, value] of Object.entries(input)) {
    if (field === 'on' && typeof value === 'boolean') next.on = value;
    else if (field === 'threshold' && relatedThreshold(value) !== null) next.threshold = relatedThreshold(value);
    else throw new HttpError(400, 'invalid_related', { field });
  }
  return next;
}

/** The Related settings as project.json and the database keep them: only what is not the default. */
function relatedForFile(related) {
  return Object.fromEntries(Object.entries(related ?? {}).filter(([k, v]) => k in RELATED && v !== RELATED[k]));
}

/** A budget the memory's core takes: a whole number of tokens between its bounds. */
const memoryBudget = (value) => (Number.isInteger(value) && value >= MEMORY_BUDGET.min && value <= MEMORY_BUDGET.max ? value : null);

/** A project's memory settings, the defaults for what it does not say; its order read leniently. */
function normalizeMemory(raw, problems = []) {
  const memory = { order: [], budget: MEMORY.budget };
  if (raw === undefined || raw === null) return memory;
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    problems.push('"memory" in project.json is not an object; the memory goes by name, up to the default budget.');
    return memory;
  }
  if (raw.order !== undefined) {
    if (!Array.isArray(raw.order)) problems.push('The memory\'s "order" in project.json is not a list; the memory goes by name.');
    else memory.order = [...new Set(raw.order.filter((x) => typeof x === 'string' && x.trim() && x.length <= 200))].slice(0, MEMORY_ORDER_MAX);
  }
  if (raw.budget !== undefined) {
    if (memoryBudget(raw.budget) === null) {
      problems.push(`The memory's budget ${JSON.stringify(raw.budget)} is not between ${MEMORY_BUDGET.min} and ${MEMORY_BUDGET.max}; ${MEMORY.budget} is used.`);
    } else memory.budget = raw.budget;
  }
  return memory;
}

/** How the memory's order names an item: a document by its id, an ADR by its key. */
const memoryRef = (x) => typeof x === 'string' && (UUID.test(x) || ADR_KEY.test(x));

/** A change of a project's memory settings from the API ({"order": [id, "ADR-3"]}), over its own. */
function memoryInput(input, current = MEMORY) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new HttpError(400, 'invalid_memory');
  const next = { ...current };
  for (const [field, value] of Object.entries(input)) {
    if (field === 'budget' && memoryBudget(value) !== null) next.budget = value;
    else if (field === 'order' && Array.isArray(value) && value.length <= MEMORY_ORDER_MAX && value.every(memoryRef)) {
      next.order = [...new Set(value.map((x) => (UUID.test(x) ? x.toLowerCase() : x)))];
    } else throw new HttpError(400, 'invalid_memory', { field });
  }
  return next;
}

/** The memory settings as project.json and the database keep them: only what is not the default. */
function memoryForFile(memory) {
  return {
    ...(memory?.order?.length ? { order: memory.order } : {}),
    ...(memory?.budget !== undefined && memory.budget !== MEMORY.budget ? { budget: memory.budget } : {}),
  };
}

/** What agents read, as project.json and the database keep it: only the parts kept from them. */
function agentAccessForFile(access) {
  return Object.fromEntries(AGENT_PARTS.filter((part) => access?.[part] === false).map((part) => [part, false]));
}

/** The project's columns in their order. Without `columns`, the four standard ones. */
function normalizeColumns(raw, problems) {
  const columns = [];
  if (raw !== undefined && !Array.isArray(raw)) problems.push('"columns" in project.json is not a list.');
  for (const column of Array.isArray(raw) ? raw : []) {
    const id = column?.id;
    if (typeof id !== 'string' || !TAG_ID.test(id)) {
      problems.push(`A column without a valid id is left out: ${JSON.stringify(column)?.slice(0, 80)}.`);
      continue;
    }
    if (columns.some((c) => c.id === id)) {
      problems.push(`Column "${id}" is listed twice; the first one counts.`);
      continue;
    }
    const standard = standardColumn(id);
    if (standard && (column.label !== undefined || column.note !== undefined)) {
      problems.push(`Column "${id}" is a standard one: its label and note cannot change.`);
    }
    columns.push(standard ?? { id, label: String(column.label || id), note: String(column.note ?? ''), standard: false });
  }
  // The standard columns are always there: one left out comes back after the one before it.
  STANDARD_COLUMNS.forEach(({ id }, i) => {
    if (id === 'proposed' || columns.some((c) => c.id === id)) return;
    if (Array.isArray(raw)) problems.push(`The standard column "${id}" is missing from "columns"; it is added.`);
    const before = STATUSES.slice(0, i);
    columns.splice(columns.findLastIndex((c) => before.includes(c.id)) + 1, 0, standardColumn(id));
  });
  return withProposed(columns, standardColumn('proposed'));
}

/**
 * The day a card started: the first day it left To do (or Proposed), kept from then on (back in
 * To do included). Moved by the removal of its column, it has not started anything.
 */
const startedOn = (card, status, day) => card.started || (status !== 'todo' && status !== 'proposed' ? day : '');

// A project's documents: Markdown, up to 1 MB each, under a name that is a file name on every
// system (the backup keeps them as docs/<name>.md).
const DOCUMENT_MAX = 1_000_000;
// A project's memory: the documents of its folder of this name (in any case), what the next
// session needs to know, which agents read first (get_project gives them in full).
const MEMORY_FOLDER = 'Memory';
/**
 * The memory's brief (MI-12): a document of Memory every new project starts with, what matters
 * now, given first unless its owners order it otherwise. Its text is the template that
 * 036_current_state.sql writes too.
 */
const CURRENT_STATE = {
  name: 'Current state',
  body: 'The present, and nothing else: what is in progress, what comes next, and what waits on whom. Every session reads it first. Each line names a card or a decision (`MI-12: what it is now`); when it is done, take the line out: its card, its commits and the release notes keep it.\n\n## Now\n\n## Next\n\n## Waiting on\n',
};

/**
 * What Current state holds at most (ADR-28, MI-153): three sections, each of so many tokens and so many
 * lines, and the brief's tier in all (TIERS.brief). Agents' writes over it are refused, saying by
 * how much; the owner's, on the page, are not (a person writing is not cut off).
 */
const BRIEF = { sections: ['Now', 'Next', 'Waiting on'], sectionTokens: 1_200, sectionLines: 8 };

/** What is wrong with a text as Current state, in words an agent can act on; none when it is within the limits. */
function briefProblems(body) {
  const text = String(body ?? '');
  const problems = [];
  const total = countTokens(text);
  if (total > TIERS.brief) problems.push(`It is ${total} tokens, ${total - TIERS.brief} over its limit of ${TIERS.brief}.`);
  const sections = new Map();
  let current = null;
  for (const line of text.split('\n')) {
    const heading = /^##\s+(.*?)\s*$/.exec(line);
    if (heading) {
      current = BRIEF.sections.find((name) => name.toLowerCase() === heading[1].toLowerCase()) ?? null;
      if (!current) problems.push(`The section "${heading[1]}" is not one of ${BRIEF.sections.join(', ')}: Current state has those alone.`);
      else sections.set(current, { lines: 0, text: '' });
    } else if (current && line.trim()) {
      const section = sections.get(current);
      section.lines += 1;
      section.text += `${line}\n`;
    }
  }
  for (const [name, { lines, text: sectionText }] of sections) {
    const tokens = countTokens(sectionText);
    if (lines > BRIEF.sectionLines) problems.push(`${name} has ${lines} lines, ${lines - BRIEF.sectionLines} over its ${BRIEF.sectionLines}.`);
    if (tokens > BRIEF.sectionTokens) problems.push(`${name} is ${tokens} tokens, ${tokens - BRIEF.sectionTokens} over its ${BRIEF.sectionTokens}.`);
  }
  return problems;
}

/** A document's description (ADR-28, MI-151): one line on what it holds; '' for none. */
const DOCUMENT_DESCRIPTION_MAX = 200;
function documentDescription(value) {
  if (value === undefined || value === null) return '';
  return oneLine(value, DOCUMENT_DESCRIPTION_MAX, 'invalid_description');
}

function documentName(value) {
  let name = typeof value === 'string' ? value.normalize('NFC').trim() : '';
  name = name.replace(/\.(md|markdown)$/i, '').trim();
  if (!name || name.length > 120 || /^\.|\.$|[<>:"/\\|?*\u0000-\u001f\u007f]/.test(name)) throw new HttpError(400, 'invalid_document_name');
  return name;
}

/** A folder of Files: one line of up to 80 characters, as a document's name allows them. */
function folderName(value) {
  const name = typeof value === 'string' ? value.normalize('NFC').replace(/\s+/g, ' ').trim() : '';
  if (!name || name.length > 80 || /^\.|\.$|[<>:"/\\|?*\u0000-\u001f\u007f]/.test(name)) throw new HttpError(400, 'invalid_folder_name');
  return name;
}

// A project's categories of decisions (MI-93): a tree of this many levels, for the Decisions page.
const ADR_CATEGORY_DEPTH = 3;

/** A category of decisions: one line of up to 80 characters. */
function categoryName(value) {
  const name = typeof value === 'string' ? value.normalize('NFC').replace(/\s+/g, ' ').trim() : '';
  if (!name || name.length > 80 || /[\u0000-\u001f\u007f]/.test(name)) throw new HttpError(400, 'invalid_category_name');
  return name;
}

function documentBody(value) {
  if (typeof value !== 'string') throw new HttpError(400, 'invalid_document');
  if (Buffer.byteLength(value, 'utf8') > DOCUMENT_MAX) throw new HttpError(413, 'document_too_large');
  return value.replace(/\r\n?/g, '\n');
}

// ---------------------------------------------------------------------------
// Entities (ADR-7, MI-84): a project's concepts. Each has a name (once in its project), a kind (a
// short label: Entity, Module, Service), a line that says what it is, a Markdown text, fields (a
// name and a text each, in an order: a requirement or a rule, with no type) and links to other
// entities of the project (a label and a line of explanation each). An entity says the least that
// holds of its concept, never all there is. The export keeps each in entities/<name>.md: a header,
// then its text.

const ENTITY_MAX = 200_000;
const ENTITY_FIELDS_MAX = 200;
const ENTITY_LINKS_MAX = 200;
const FIELD_TEXT_MAX = 2000;
const CONTROL = /[\u0000-\u001f\u007f]/;

/** One line of an entity (its name, kind or line; a field's name; a link's label or note), up to `max` characters. */
function entityText(value, max, code, required = false) {
  const text = typeof value === 'string' ? oneLine(value.normalize('NFC'), max, code) : null;
  if (text === null || CONTROL.test(text) || (required && !text)) throw new HttpError(400, code);
  return text;
}

const entityName = (value) => entityText(value, 120, 'invalid_entity_name', true);
const entityKind = (value) => entityText(value, 40, 'invalid_entity_kind');
const entityLine = (value) => entityText(value, 200, 'invalid_entity_line');
const fieldName = (value) => entityText(value, 120, 'invalid_field_name', true);
const linkLabel = (value) => entityText(value, 80, 'invalid_link_label');
const linkNote = (value) => entityText(value, 300, 'invalid_link_note');

function entityBody(value) {
  if (typeof value !== 'string' || value.includes('\u0000')) throw new HttpError(400, 'invalid_entity');
  if (Buffer.byteLength(value, 'utf8') > ENTITY_MAX) throw new HttpError(413, 'entity_too_large');
  return value.replace(/\r\n?/g, '\n');
}

/** A field's text: the requirement or the rule, a few lines at most. */
function fieldText(value) {
  if (typeof value !== 'string' || value.includes('\u0000')) throw new HttpError(400, 'invalid_field');
  const text = value.normalize('NFC').replace(/\r\n?/g, '\n').trim();
  if (text.length > FIELD_TEXT_MAX) throw new HttpError(400, 'invalid_field');
  return text;
}

/**
 * An entity's fields from the API, in their order: [{ id?, name, text }], a name once whatever its
 * case. A field that is there already comes with its id, and keeps it.
 */
function entityFieldsInput(value) {
  if (!Array.isArray(value) || value.length > ENTITY_FIELDS_MAX) throw new HttpError(400, 'invalid_fields');
  const names = new Set();
  const ids = new Set();
  return value.map((field) => {
    if (!field || typeof field !== 'object' || Array.isArray(field)) throw new HttpError(400, 'invalid_fields');
    const name = fieldName(field.name);
    if (names.has(name.toLowerCase())) throw new HttpError(409, 'field_exists', { name });
    names.add(name.toLowerCase());
    const id = typeof field.id === 'string' && UUID.test(field.id) ? field.id.toLowerCase() : null;
    if (field.id !== undefined && field.id !== null && (!id || ids.has(id))) throw new HttpError(400, 'invalid_fields');
    if (id) ids.add(id);
    return { ...(id ? { id } : {}), name, text: fieldText(field.text ?? '') };
  });
}

/** An entity's links from the API: [{ to, label?, note? }], `to` another entity's id; the same one with the same label once. */
function entityLinksInput(value) {
  if (!Array.isArray(value) || value.length > ENTITY_LINKS_MAX) throw new HttpError(400, 'invalid_links');
  const seen = new Set();
  return value.map((link) => {
    if (!link || typeof link !== 'object' || Array.isArray(link) || typeof link.to !== 'string' || !UUID.test(link.to)) throw new HttpError(400, 'invalid_links');
    const next = { to: link.to.toLowerCase(), label: linkLabel(link.label ?? ''), note: linkNote(link.note ?? '') };
    const pair = `${next.to} ${next.label.toLowerCase()}`;
    if (seen.has(pair)) throw new HttpError(409, 'link_exists');
    seen.add(pair);
    return next;
  });
}

/** The file an entity goes in, in the export: its name as a file name on every system, each once whatever its case. */
function entityFileName(name, taken = new Set()) {
  const base = String(name).replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, '-').replace(/^[.\s]+|[.\s]+$/g, '').slice(0, 100) || 'entity';
  let file = base;
  for (let n = 2; taken.has(file.toLowerCase()); n += 1) file = `${base} (${n})`;
  taken.add(file.toLowerCase());
  return file;
}

/**
 * An entity as entities/<name>.md keeps it: a header (its id, name, kind, line, when it was made
 * and last changed, and its fields and links, each list as one line of JSON, so that they read
 * back as they were), then its text. A link names the entity it goes to by id, and by name for
 * whoever reads the file.
 */
function serializeEntity(entity) {
  const lines = ['---', `id: ${entity.id}`, `name: ${headerValue(entity.name)}`];
  for (const key of ['kind', 'line', 'created', 'updated']) if (entity[key]) lines.push(`${key}: ${headerValue(entity[key])}`);
  if (entity.fields?.length) lines.push(`fields: ${JSON.stringify(entity.fields.map(({ id, name, text }) => ({ id, name, text })))}`);
  if (entity.links?.length) {
    lines.push(`links: ${JSON.stringify(entity.links.map(({ id, to, toName, label, note }) => ({ id, to, ...(toName ? { toName } : {}), label, note })))}`);
  }
  lines.push('---');
  return `${lines.join('\n')}\n${entity.body ? `\n${entity.body}` : ''}`;
}

/**
 * Reads entities/<name>.md leniently: the entity, or null when it has no header or no name it can
 * keep; what it cannot use of its fields and links is left out and said in `problems`.
 */
function parseEntity(text) {
  const found = /^---\n([\s\S]*?)\n---\n(?:\n([\s\S]*))?$/.exec(String(text).replace(/\r\n?/g, '\n'));
  if (!found) return { entity: null, problems: ['No header: left out.'] };
  const problems = [];
  const head = {};
  for (const row of found[1].split('\n')) {
    // The rest of the row whole: JSON keeps U+2028 as it is, which a dot would stop at.
    const match = /^([a-z]+): ?([\s\S]*)$/.exec(row);
    if (match) head[match[1]] = match[2];
  }
  const scalar = (value) => {
    if (typeof value !== 'string') return '';
    if (!value.startsWith('"')) return value.trim();
    try {
      return String(JSON.parse(value));
    } catch {
      return value;
    }
  };
  const list = (name) => {
    if (head[name] === undefined) return [];
    try {
      const value = JSON.parse(head[name]);
      if (Array.isArray(value)) return value;
    } catch {
      // Said below.
    }
    problems.push(`Its ${name} cannot be read: left out.`);
    return [];
  };
  const id = (value) => (typeof value === 'string' && UUID.test(value) ? value.toLowerCase() : null);
  let entity;
  try {
    entity = {
      id: id(scalar(head.id)),
      name: entityName(scalar(head.name)),
      kind: entityKind(scalar(head.kind)),
      line: entityLine(scalar(head.line)),
      created: scalar(head.created),
      updated: scalar(head.updated),
      body: entityBody(found[2] ?? ''),
      fields: [],
      links: [],
    };
  } catch (err) {
    return { entity: null, problems: [`${err.message}: left out.`] };
  }
  const names = new Set();
  for (const field of list('fields').slice(0, ENTITY_FIELDS_MAX)) {
    try {
      const next = { id: id(field?.id), name: fieldName(field?.name), text: fieldText(field?.text ?? '') };
      if (names.has(next.name.toLowerCase())) throw new HttpError(409, 'field_exists');
      names.add(next.name.toLowerCase());
      entity.fields.push(next);
    } catch (err) {
      problems.push(`A field left out (${err.message}).`);
    }
  }
  for (const link of list('links').slice(0, ENTITY_LINKS_MAX)) {
    try {
      if (!id(link?.to)) throw new HttpError(400, 'invalid_links');
      entity.links.push({ id: id(link.id), to: id(link.to), label: linkLabel(link.label ?? ''), note: linkNote(link.note ?? '') });
    } catch (err) {
      problems.push(`A link left out (${err.message}).`);
    }
  }
  return { entity, problems };
}

// ---------------------------------------------------------------------------
// Architectural decisions (ADRs): a project's own, numbered on their own (ADR-3), each linked
// to the cards that carry it out. The decision is the owner's; how far it is carried out comes
// from its cards. The backup keeps each in adrs/ADR-3.md: a header as a card's, then its text.

const ADR_STATUSES = ['proposed', 'accepted', 'rejected', 'superseded'];
const ADR_FIELDS = ['title', 'status', 'gist', 'supersedes', 'cards', 'no-cards', 'in-memory', 'reason', 'decided', 'decided-by', 'created', 'updated', 'deleted'];
const ADR_MAX = 1_000_000;

/** An ADR's number, from 3, "3" or "ADR-3". */
function adrNumber(value) {
  const match = /^(?:ADR-)?([1-9]\d{0,5})$/i.exec(String(value ?? '').trim());
  if (!match) throw new HttpError(404, 'adr_not_found');
  return Number(match[1]);
}

function adrTitle(value) {
  const title = oneLine(value ?? '', 200, 'invalid_adr_title');
  if (!title) throw new HttpError(400, 'invalid_adr_title');
  return title;
}

/** The gist of a decision (ADR-28, MI-149): the rule it states in one sentence; '' for none. */
const ADR_GIST_MAX = 200;
function adrGist(value) {
  if (value === undefined || value === null) return '';
  return oneLine(value, ADR_GIST_MAX, 'invalid_adr_gist');
}

function adrBody(value) {
  if (typeof value !== 'string') throw new HttpError(400, 'invalid_adr');
  if (Buffer.byteLength(value, 'utf8') > ADR_MAX) throw new HttpError(413, 'adr_too_large');
  return value.replace(/\r\n?/g, '\n').trim();
}

/**
 * Where an ADR stands: its decision, and once accepted how far its cards carry it out.
 * `cards` are its linked cards ({ status, deleted }); deleted ones do not count, but are told.
 *   state: proposed, rejected, superseded, or for an accepted one needs-cards, in-progress or
 *   implemented (all its cards done, or the owner said it needs none).
 */
function adrProgress(adr, cards) {
  const live = cards.filter((c) => !c.deleted);
  const progress = { done: live.filter((c) => c.status === 'done').length, total: live.length, deleted: cards.length - live.length };
  let state = adr.status;
  if (adr.status === 'accepted') {
    if (adr.noCards) state = 'implemented';
    else if (!progress.total) state = 'needs-cards';
    else state = progress.done === progress.total ? 'implemented' : 'in-progress';
  }
  return { progress, state, implemented: state === 'implemented' };
}

/** An ADR as adrs/ADR-<n>.md keeps it; `cards` are its cards' keys, `decidedBy` an address. */
function serializeAdr(adr) {
  const values = {
    title: adr.title,
    status: adr.status,
    gist: adr.gist ?? '',
    supersedes: adr.supersedes ? `ADR-${adr.supersedes}` : '',
    cards: (adr.cards ?? []).join(' '),
    'no-cards': adr.noCards ? 'true' : '',
    'in-memory': adr.inMemory ? 'true' : '',
    reason: adr.reason,
    decided: adr.decided,
    'decided-by': adr.decidedBy,
    created: adr.created,
    updated: adr.updated,
    deleted: adr.deleted,
  };
  const lines = ['---'];
  for (const field of ADR_FIELDS) {
    const value = values[field];
    if (value === undefined || value === null || value === '') continue;
    lines.push(`${field}: ${headerValue(value)}`);
  }
  lines.push('---');
  return `${lines.join('\n')}\n${adr.body ? `\n${adr.body.trimEnd()}\n` : ''}`;
}

/** Reads adrs/ADR-<n>.md leniently, as a card file is read: what it cannot use is in `problems`. */
function parseAdr(number, text) {
  // A card's reading, with an ADR's statuses; the fields a card does not know are in `extra`.
  const card = parseCard(`ADR-${number}`, text, ADR_STATUSES);
  const meta = card.extra;
  // An ADR's created is a time, not a card's day.
  const problems = card.problems.filter((p) => !/^Unknown field|^No status|^Unknown status|^Created "/.test(p));
  if (card.created && Number.isNaN(Date.parse(card.created))) problems.push(`created "${card.created}" is not a date and time.`);
  const status = ADR_STATUSES.includes(card.status) ? card.status : null;
  if (!status) problems.push('No known status (proposed, accepted, rejected or superseded): read as proposed.');
  for (const name of Object.keys(card.extra)) {
    if (!ADR_FIELDS.includes(name)) problems.push(`Unknown field "${name}": left out.`);
  }
  const supersedes = /^ADR-([1-9]\d{0,5})$/.exec(meta.supersedes ?? '');
  if (meta.supersedes && !supersedes) problems.push(`Supersedes "${meta.supersedes}" is not an ADR (ADR-3).`);
  const cards = String(meta.cards ?? '').split(/[\s,]+/).filter(Boolean);
  for (const key of cards) if (!KEY.test(key)) problems.push(`"${key}" is not a card key.`);
  for (const field of ['decided', 'deleted']) {
    if (meta[field] && Number.isNaN(Date.parse(meta[field]))) problems.push(`${field} "${meta[field]}" is not a date and time.`);
  }
  return {
    number,
    title: card.title,
    status: status ?? 'proposed',
    gist: String(meta.gist ?? '').replace(/\s+/g, ' ').trim().slice(0, 300),
    supersedes: supersedes ? Number(supersedes[1]) : null,
    cards: cards.filter((key) => KEY.test(key)),
    noCards: meta['no-cards'] === 'true',
    inMemory: meta['in-memory'] === 'true',
    reason: String(meta.reason ?? ''),
    decided: meta.decided && !Number.isNaN(Date.parse(meta.decided)) ? meta.decided : '',
    decidedBy: String(meta['decided-by'] ?? ''),
    created: card.created,
    updated: card.updated,
    deleted: meta.deleted && !Number.isNaN(Date.parse(meta.deleted)) ? meta.deleted : '',
    body: card.body,
    problems,
  };
}

// ---------------------------------------------------------------------------
// Code reviews: a project's own, numbered on their own (CR-7), each with its findings, every
// one triaged by the project's owner into a card or rejected with a reason. Agents of any
// harness record them in one common format; the backup keeps each as reviews/CR-7.json.

const SEVERITIES = ['critical', 'high', 'medium', 'low'];
// Other tools' priorities, in the same order.
const PRIORITIES = { p0: 'critical', p1: 'high', p2: 'medium', p3: 'low' };
const REVIEW_FINDINGS_MAX = 200;
const REVIEW_MAX = 2_000_000;
const SHA = /^[0-9a-f]{7,40}$/;

/** A review's number, from 7, "7" or "CR-7". */
function reviewNumber(value) {
  const match = /^(?:CR-)?([1-9]\d{0,5})$/i.exec(String(value ?? '').trim());
  if (!match) throw new HttpError(404, 'review_not_found');
  return Number(match[1]);
}

/** A GitHub repository as owner/name, from that or its address; '' for none. */
function repoName(value, code = 'invalid_repo') {
  const repo = String(value ?? '')
    .trim()
    .replace(/^https:\/\/github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/\/+$/, '')
    .toLowerCase();
  if (repo && !/^[a-z0-9_.-]{1,100}\/[a-z0-9_.-]{1,100}$/.test(repo)) throw new HttpError(400, code);
  return repo;
}

/** Text of several lines, its line ends made \n, up to `max` bytes. */
function longText(value, max, code) {
  if (typeof value !== 'string') throw new HttpError(400, code);
  const text = value.replace(/\r\n?/g, '\n').trim();
  if (Buffer.byteLength(text, 'utf8') > max) throw new HttpError(400, code);
  return text;
}

const lineNumber = (value) => (value === undefined || value === null || value === '' ? null : Number.isInteger(value) && value > 0 ? value : NaN);

/**
 * A review in the common format, as any harness sends it: what was reviewed (repo, pr, branch,
 * the commit), who reviewed it (harness, model) and its findings, each numbered from 1. A
 * critical or high finding says how the code fails (scenario); P0–P3 read as critical–low.
 */
function reviewInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new HttpError(400, 'invalid_body');
  const title = oneLine(input.title ?? '', 200, 'invalid_review_title');
  if (!title) throw new HttpError(400, 'invalid_review_title');
  const commit = String(input.commit ?? '')
    .trim()
    .toLowerCase();
  if (!SHA.test(commit)) throw new HttpError(400, 'invalid_commit');
  const harness = oneLine(input.harness ?? '', 40, 'invalid_harness');
  const model = oneLine(input.model ?? '', 80, 'invalid_model');
  if (!harness) throw new HttpError(400, 'invalid_harness');
  if (!model) throw new HttpError(400, 'invalid_model');
  const pr = input.pr === undefined || input.pr === null || input.pr === '' ? null : Number(input.pr);
  if (pr !== null && !(Number.isInteger(pr) && pr > 0)) throw new HttpError(400, 'invalid_pr');
  const findings = input.findings ?? [];
  if (!Array.isArray(findings) || findings.length > REVIEW_FINDINGS_MAX) throw new HttpError(400, 'invalid_findings');
  return {
    title,
    summary: longText(input.summary ?? '', 100_000, 'invalid_summary'),
    repo: repoName(input.repo),
    pr,
    branch: oneLine(input.branch ?? '', 200, 'invalid_branch'),
    commit,
    harness,
    model,
    findings: findings.map((f, i) => {
      const bad = (field) => new HttpError(400, 'invalid_finding', { finding: i + 1, field });
      if (!f || typeof f !== 'object' || Array.isArray(f)) throw bad('finding');
      const raw = String(f.severity ?? '').trim().toLowerCase();
      const severity = PRIORITIES[raw] ?? raw;
      if (!SEVERITIES.includes(severity)) throw bad('severity');
      const read = (field, check) => {
        try {
          return check();
        } catch {
          throw bad(field);
        }
      };
      const out = {
        number: i + 1,
        severity,
        category: read('category', () => oneLine(f.category ?? '', 40, 'x')),
        file: read('file', () => oneLine(f.file ?? '', 300, 'x')),
        line: lineNumber(f.line),
        endLine: lineNumber(f.endLine),
        title: read('title', () => oneLine(f.title ?? '', 300, 'x')),
        body: read('body', () => longText(f.body ?? '', 20_000, 'x')),
        scenario: read('scenario', () => longText(f.scenario ?? '', 5_000, 'x')),
      };
      if (!out.title) throw bad('title');
      if (Number.isNaN(out.line)) throw bad('line');
      if (Number.isNaN(out.endLine) || (out.endLine !== null && (out.line === null || out.endLine < out.line))) throw bad('endLine');
      if ((severity === 'critical' || severity === 'high') && !out.scenario) {
        throw new HttpError(400, 'scenario_required', { finding: i + 1 });
      }
      return out;
    }),
  };
}

/**
 * Where a finding stands: untriaged or rejected, as the owner left it; accepted, as its card
 * goes: open, resolved once the card is done, orphaned when the card was deleted.
 */
function findingStatus(finding) {
  if (finding.state !== 'accepted') return finding.state;
  if (!finding.cardStatus || finding.cardDeleted) return 'orphaned';
  return finding.cardStatus === 'done' ? 'resolved' : 'open';
}

/**
 * How many findings stand where, and the review's state: triage while any waits for it, open
 * while a card of its findings is not done (or was deleted), closed after that.
 */
function reviewState(statuses) {
  const counts = { untriaged: 0, open: 0, resolved: 0, rejected: 0, orphaned: 0, total: statuses.length };
  for (const s of statuses) counts[s] += 1;
  const state = counts.untriaged ? 'triage' : counts.open || counts.orphaned ? 'open' : 'closed';
  return { counts, state };
}

/**
 * Reads reviews/CR-<n>.json, as the export writes it: the review in the common format, its
 * cards' keys, and each finding's triage. A triage that cannot stand (accepted without a card,
 * rejected without a reason) reads as untriaged, and `problems` says so; a review that cannot
 * be read at all is null.
 */
function parseReview(number, text) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    return { review: null, problems: [`Not JSON: ${err.message}`] };
  }
  let review;
  try {
    review = reviewInput(raw);
  } catch (err) {
    return { review: null, problems: [`It cannot be read (${err.code}${err.details ? ` ${JSON.stringify(err.details)}` : ''}).`] };
  }
  const problems = [];
  const time = (value) => (typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? value : '');
  const findings = review.findings.map((f, i) => {
    const src = raw.findings[i];
    let state = ['untriaged', 'accepted', 'rejected'].includes(src.state) ? src.state : 'untriaged';
    const card = typeof src.card === 'string' && KEY.test(src.card) ? src.card : null;
    const reason = typeof src.reason === 'string' ? src.reason.replace(/\s+/g, ' ').trim().slice(0, 2000) : '';
    if (state === 'accepted' && !card) {
      problems.push(`Finding ${f.number} is accepted without a card: read as untriaged.`);
      state = 'untriaged';
    }
    if (state === 'rejected' && !reason) {
      problems.push(`Finding ${f.number} is rejected without a reason: read as untriaged.`);
      state = 'untriaged';
    }
    const triaged = state !== 'untriaged';
    return {
      ...f,
      state,
      card: state === 'accepted' ? card : null,
      reason: state === 'rejected' ? reason : '',
      triagedBy: triaged ? String(src.triagedBy ?? '') : '',
      triaged: triaged ? time(src.triaged) : '',
      advice: src.advice && typeof src.advice === 'object' && !Array.isArray(src.advice) ? src.advice : null,
    };
  });
  return {
    review: {
      ...review,
      number,
      findings,
      cards: (Array.isArray(raw.cards) ? raw.cards : []).filter((k) => typeof k === 'string' && KEY.test(k)),
      createdBy: String(raw.createdBy ?? ''),
      via: ['page', 'mcp', 'cli'].includes(raw.via) ? raw.via : 'cli',
      created: time(raw.created),
      deleted: time(raw.deleted),
      signature: raw.signature && typeof raw.signature === 'object' && !Array.isArray(raw.signature) ? raw.signature : null,
    },
    problems,
  };
}

/** The card a triage makes of findings: their text, where in the code, and the review they come from. */
function findingsCardBody(review, findings) {
  const where = (f) => (f.file ? ` · \`${f.file}${f.line ? `:${f.line}${f.endLine && f.endLine !== f.line ? `-${f.endLine}` : ''}` : ''}\`` : '');
  const parts = [`From CR-${review.number} (${findings.map((f) => `#${f.number}`).join(', ')}): ${review.title}`];
  if (review.commit) parts[0] += `, at ${review.commit.slice(0, 7)}`;
  for (const f of findings) {
    parts.push(`### #${f.number} · ${f.severity}${where(f)}\n\n${f.title}`);
    if (f.body) parts.push(f.body);
    if (f.scenario) parts.push(`**Fails when:** ${f.scenario}`);
  }
  return parts.join('\n\n');
}

/** The body of one card made of findings of one review or several: each review's part in turn. */
function findingsCardBodyOf(groups) {
  return groups.map((g) => findingsCardBody(g.review, g.findings)).join('\n\n---\n\n');
}

/**
 * A skill as the page sends it: its name (lower case letters, digits and
 * dashes, which is also its command), its description, the line that says when to take it, the job
 * it extends if any, its steps in Markdown, the documents it carries (their ids, in order), and
 * whether it is on for agents (it is, unless it says not). With `partial`, only the fields given. A
 * template takes the same, but `enabled` and `files`.
 */
function skillInput(input, { partial = false } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new HttpError(400, 'invalid_body');
  const out = {};
  if (!partial || 'name' in input) {
    const name = typeof input.name === 'string' ? input.name.trim().toLowerCase() : '';
    if (!SKILL_NAME.test(name)) throw new HttpError(400, 'invalid_skill_name');
    out.name = name;
  }
  if (!partial || 'description' in input) out.description = oneLine(input.description ?? '', 200, 'invalid_description');
  if (!partial || 'extends' in input) {
    const job = input.extends ?? '';
    if (job !== '' && !Object.hasOwn(SKILL_JOBS, job)) throw new HttpError(400, 'invalid_extends');
    out.extends = job;
  }
  if (!partial || 'body' in input) {
    if (typeof (input.body ?? '') !== 'string' || Buffer.byteLength(input.body ?? '') > SKILL_MAX) throw new HttpError(400, 'invalid_body');
    out.body = input.body ?? '';
  }
  if (!partial || 'enabled' in input) {
    if (typeof (input.enabled ?? true) !== 'boolean') throw new HttpError(400, 'invalid_enabled');
    out.enabled = input.enabled ?? true;
  }
  if (!partial || 'files' in input) out.files = skillFiles(input.files ?? []);
  return out;
}

/** A skill's documents, by their ids: at most SKILL_FILES, each once, in the order given. */
function skillFiles(files) {
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!Array.isArray(files) || files.length > SKILL_FILES || !files.every((f) => typeof f === 'string' && UUID.test(f))) {
    throw new HttpError(400, 'invalid_skill_files');
  }
  const ids = files.map((f) => f.toLowerCase());
  if (new Set(ids).size !== ids.length) throw new HttpError(400, 'invalid_skill_files');
  return ids;
}

/** Done cards go to the top of their column, the others to the bottom. */
function orderAtEnd(cards, status) {
  const orders = cards.filter((c) => c.status === status).map((c) => c.order);
  if (!orders.length) return 1000;
  return status === 'done' ? Math.min(...orders) - 1000 : Math.max(...orders) + 1000;
}

/**
 * The cards that leave the columns a project loses, with where each goes: the column `moves`
 * names for it (by id; a removed column's cards may go to another removed column, and on from
 * there), or else To do. They keep their order, at the end of their new column (the top of
 * Done), in the order they are to be written: Done takes each card above the ones before it,
 * so its cards go in from the last. Each change carries the card's new status, order and done.
 */
function planColumnMoves(project, columns, moves, cards, day) {
  const kept = new Set(statusesOf({ columns }));
  const gone = statusesOf(project).filter((s) => !kept.has(s));
  if (!gone.length) return [];
  const to = (status) => {
    for (let n = 0; !kept.has(status) && n <= gone.length; n += 1) {
      status = moves && typeof moves === 'object' && Object.hasOwn(moves, status) ? moves[status] : 'todo';
    }
    return kept.has(status) ? status : 'todo';
  };
  const moving = cards
    .filter((c) => gone.includes(c.status))
    .sort(byOrder)
    .map((card) => ({ card, status: to(card.status) }));
  const done = moving.filter((m) => m.status === 'done').reverse();
  const placed = cards.map((c) => ({ ...c }));
  const plan = [];
  for (const { card, status } of [...moving.filter((m) => m.status !== 'done'), ...done]) {
    const order = orderAtEnd(placed, status);
    const change = { status, order, done: status === 'done' ? day : '' };
    Object.assign(placed.find((c) => c.key === card.key), change);
    plan.push({ card, change });
  }
  return plan;
}

export {
  ADR_MAX,
  ADR_STATUSES,
  AGENT_PARTS,
  SKILL_FILES,
  SKILL_JOBS,
  skillFiles,
  skillInput,
  BLOB_ID,
  BLOB_MAX,
  DAY,
  DOCUMENT_MAX,
  ENV_MAX_BYTES,
  MEMORY,
  MEMORY_BUDGET,
  TIERS,
  BRIEF,
  briefProblems,
  countTokens,
  withinTier,
  MEMORY_FOLDER,
  CURRENT_STATE,
  memoryForFile,
  memoryInput,
  FIELDS,
  HttpError,
  REVIEW_MAX,
  SEVERITIES,
  IGNORED_FILE,
  KEY,
  PREFIX,
  PROJECT_ID,
  TAG_ID,
  THEMES,
  adrBody,
  adrNumber,
  adrProgress,
  addRepeat,
  adrTitle,
  adrGist,
  ADR_GIST_MAX,
  CRITERIA_MAX,
  SCOPE_MAX,
  scopeInput,
  criteriaInput,
  criteriaText,
  agentAccessForFile,
  agentAccessInput,
  byOrder,
  cardInProject,
  cardInput,
  checkInProject,
  columnsInput,
  defaultColumns,
  documentBody,
  documentName,
  documentDescription,
  DOCUMENT_DESCRIPTION_MAX,
  ENTITY_MAX,
  ENTITY_FIELDS_MAX,
  ENTITY_LINKS_MAX,
  entityBody,
  entityFieldsInput,
  entityFileName,
  entityKind,
  entityLine,
  entityLinksInput,
  entityName,
  fieldName,
  fieldText,
  linkLabel,
  linkNote,
  parseEntity,
  serializeEntity,
  envInput,
  folderName,
  ADR_CATEGORY_DEPTH,
  categoryName,
  releaseName,
  releaseNotesForFile,
  releaseNotesInput,
  releasePattern,
  RELEASE_NOTES,
  RELATED,
  RELATED_THRESHOLD,
  REVIEW_LINKS,
  LANGUAGE,
  languageTag,
  languageName,
  languageInput,
  normalizeReviewLinks,
  reviewLinksInput,
  reviewLinksForFile,
  MEMORY_ASSIST,
  normalizeMemoryAssist,
  memoryAssistInput,
  memoryAssistForFile,
  relatedForFile,
  relatedInput,
  parseCriteria,
  parseRepeat,
  REPEAT_UNITS,
  repeatInput,
  repeatText,
  findingStatus,
  findingsCardBody,
  findingsCardBodyOf,
  keyNumber,
  normalizeColumns,
  normalizeProject,
  now,
  oneLine,
  orderAtEnd,
  parseAdr,
  parseReview,
  planColumnMoves,
  repoName,
  reviewInput,
  reviewNumber,
  reviewState,
  serializeAdr,
  slug,
  standardColumn,
  startedOn,
  statusesOf,
  tagsInput,
  today,
};
