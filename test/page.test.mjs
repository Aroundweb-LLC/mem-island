// The page (web/), drawn in jsdom through Vite against a fake API: each view renders without an
// error, a missing component or a bad import, before it reaches a browser. It needs the dev
// dependencies (npm install); without them it is skipped. npm run build checks the bundle.
import assert from 'node:assert/strict';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { EMAILS } from '../core/emails.mjs';

let deps = null;
try {
  deps = { vite: await import('vite'), jsdom: await import('jsdom') };
} catch {
  // Not installed: the describe below is skipped.
}

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DOC = '0b9f6a3e-6d1c-4e57-9c1e-3a8f3c2b1d00';
// The parts of the page that stay out of the open-source edition (web/parts.js, ADR-27, MI-144): drawn where they are here.
const PLANS_HERE = existsSync(path.join(ROOT, 'web', 'WorkspacePlan.jsx'));
const CONSOLE_HERE = existsSync(path.join(ROOT, 'web', 'ConsoleView.jsx'));

const project = {
  id: 'demo',
  name: 'Demo board',
  description: 'Cards for the smoke test.',
  prefix: 'DB',
  role: 'owner',
  members: 1,
  tags: [{ id: 'bug', label: 'bug', color: 'rose' }],
  columns: [
    { id: 'todo', label: 'To do', note: 'Ready to pick up', standard: true },
    { id: 'doing', label: 'In progress', note: 'Started', standard: true },
    { id: 'waiting', label: 'Waiting', note: 'Blocked on someone or something else', standard: true },
    { id: 'done', label: 'Done', note: 'Finished', standard: true },
  ],
};
const card = (n, title, status, more = {}) => ({
  key: `DB-${n}`,
  title,
  status,
  tag: '',
  group: '',
  order: n * 1000,
  created: '2026-10-20',
  started: status === 'todo' ? '' : '2026-10-21',
  updated: '2026-10-22T10:00:00.000Z',
  done: status === 'done' ? '2026-10-23' : '',
  body: '',
  extra: {},
  links: 0,
  comments: 0,
  problems: [],
  ...more,
});
// Signatures as the API gives them: an agent's through OAuth, the page's, a token's.
const agentSigned = {
  at: '2026-10-26T10:00:00.000Z',
  via: 'mcp',
  user: { name: 'Owner', email: 'owner@mem-island.test' },
  credential: { kind: 'oauth', client: 'https://claude.ai/oauth/claude-code-client-metadata', name: 'Claude Code', uri: 'https://claude.ai' },
  agent: {
    harness: 'claude-code',
    version: '2.1.0',
    model: 'some-model',
    session: 'db-1-export',
    sessionUrl: 'https://claude.ai/code/session_x',
    repo: 'a/b',
    branch: 'db-1-export',
    commit: 'abcdef1234567',
    runsOn: 'cloud',
  },
  signed: true,
};
const pageSigned = { at: '2026-10-26T12:00:00.000Z', via: 'page', user: { name: 'Owner', email: 'owner@mem-island.test' }, credential: { kind: 'session' }, agent: null, signed: true };
const tokenSigned = { ...pageSigned, via: 'cli', credential: { kind: 'token', name: 'laptop' } };
const cards = [
  card(1, 'Fix the invoice export', 'doing', {
    tag: 'bug',
    body: '- [ ] reproduce\n- [x] find it',
    comments: 1,
    links: 1,
    claim: { holder: 'board-ui', note: '', at: '2026-10-26T10:00:00Z', by: 'Owner', branch: 'db-1-invoice' },
    pull: { repo: 'acme/demo', ref: '12', url: 'https://github.com/acme/demo/pull/12', branch: 'db-1-invoice', state: 'open', draft: true, checks: 'failing' },
    workers: [{ harness: 'codex', model: 'some-model', holder: 'board-ui', last: '2026-10-26T10:00:00.000Z' }],
    blocks: ['DB-2'],
    scope: ['web/**'],
    signed: agentSigned,
  }),
  card(2, 'Write the guide', 'todo', {
    criteria: [
      { text: 'Covers the vault', done: true, via: 'mcp' },
      { text: 'Has a picture', done: false },
    ],
    due: '2020-01-02',
    repeat: { every: 2, unit: 'week' },
    blockedBy: [{ key: 'DB-1', title: 'Fix the invoice export', status: 'doing' }],
    adrs: [{ key: 'ADR-1', number: 1, title: 'Keep the vault in Postgres', status: 'proposed' }],
    reviews: [{ key: 'CR-1', number: 1, title: 'Review of the export', untriaged: 2 }],
    findings: [{ ref: 'CR-1 #3', review: 1, number: 3, title: 'The total is rounded twice', severity: 'medium' }],
    scope: ['web/App.jsx', 'docs/guide.md'],
  }),
  card(3, 'Set up the backup', 'done'),
];
const adr = (number, title, status, more = {}) => ({
  key: `ADR-${number}`,
  number,
  title,
  status,
  state: status,
  progress: { done: 0, total: 0, deleted: 0 },
  implemented: false,
  noCards: false,
  supersedes: null,
  replacements: [],
  supersededBy: null,
  reason: '',
  advice: null,
  created: '2026-10-26T10:00:00.000Z',
  updated: '2026-10-26T10:00:00.000Z',
  decided: '',
  decidedBy: '',
  edited: false,
  versions: 1,
  cards: [],
  ...more,
});
const finding = (number, title, severity, more = {}) => ({
  ref: `CR-1 #${number}`,
  number,
  severity,
  category: '',
  file: 'src/export.ts',
  line: 10 * number,
  endLine: null,
  title,
  body: '',
  scenario: '',
  state: 'untriaged',
  status: 'untriaged',
  reason: '',
  card: null,
  triagedBy: '',
  triaged: '',
  advice: null,
  opinions: [],
  ...more,
});
const reviews = [
  {
    key: 'CR-1',
    number: 1,
    title: 'Review of the export',
    repo: 'a/b',
    pr: 7,
    branch: 'db-1-export',
    commit: 'abcdef1234567',
    harness: 'codex',
    model: 'some-model',
    createdBy: 'Owner',
    via: 'mcp',
    created: '2026-10-27T10:00:00.000Z',
    cards: [{ key: 'DB-1', title: 'Fix the invoice export', status: 'doing' }],
    counts: { untriaged: 2, open: 1, resolved: 0, rejected: 1, orphaned: 0, total: 4 },
    state: 'triage',
    advised: 1,
    sameModel: ['DB-1'],
    signed: agentSigned,
  },
];
const reviewFindings = [
  finding(1, 'A large export runs out of memory', 'high', {
    scenario: 'An export of 100,000 invoices.',
    body: 'It builds the whole file **in memory**.',
    advice: { action: 'new_card', title: 'Stream the export', reason: '', group: 1, by: 'Owner', via: 'mcp', at: '2026-10-27T11:00:00Z', signed: agentSigned },
  }),
  finding(2, 'The header row is written twice', 'medium', {
    // Found too by another review, on its own, as Jev linked them (migration 037).
    foundToo: [{ id: 5, model: 'other-model', by: 'CR-2 #2', review: 2, finding: 2, score: 0.92, via: 'jev', at: '2026-10-27T11:30:00Z' }],
    opinions: [
      { harness: 'claude-code', model: 'other-model', verdict: 'agree', foundToo: true, reason: '', by: 'Owner', at: '2026-10-27T11:30:00Z', signed: agentSigned },
      { harness: 'cursor', model: 'third-model', verdict: 'disagree', foundToo: false, reason: 'The second one is the totals row.', by: 'Owner', at: '2026-10-27T11:40:00Z', signed: agentSigned },
    ],
  }),
  finding(3, 'The total is rounded twice', 'medium', { state: 'accepted', status: 'open', card: 'DB-2', cardTitle: 'Write the guide', cardStatus: 'todo', triagedBy: 'Owner', triaged: '2026-10-27T12:00:00Z' }),
  finding(4, 'A long line', 'low', { state: 'rejected', status: 'rejected', reason: 'The formatter wraps it.', triagedBy: 'Owner', triaged: '2026-10-27T12:00:00Z' }),
];
// A skill the owner keeps: it extends Mem-Island's review, and carries the Runbook.
const SKILL = '5d1c2b3a-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const deepSkill = {
  id: SKILL,
  name: 'deep-review',
  description: 'How this project is reviewed',
  extends: 'review',
  enabled: true,
  created: '2026-10-30T09:00:00.000Z',
  updated: '2026-10-30T10:00:00.000Z',
  files: [DOC],
  signed: pageSigned,
};
// What an agent proposed of the skills (ADR-9): a version of deep-review, and a new skill.
const proposals = [
  {
    id: '7f3e4d5c-6071-4c8d-9e0f-1a2b3c4d5e6f',
    skill: { id: SKILL, name: 'deep-review' },
    name: 'deep-review',
    description: 'How this project is reviewed',
    extends: 'review',
    body: '## Before\n\nRead the **spec** first, and AGENTS.md.\n\n## Levels\n\n- Non-negotiables',
    files: [DOC],
    note: 'Agents miss AGENTS.md.',
    base: '2026-10-30T10:00:00.000Z',
    behind: false,
    status: 'proposed',
    reason: '',
    created: '2026-10-31T09:00:00.000Z',
    signed: { ...pageSigned, via: 'mcp', agent: { harness: 'claude-code', model: 'm', session: 's' } },
  },
  {
    id: '8a4f5e6d-7182-4d9e-8f10-2b3c4d5e6f70',
    skill: null,
    name: 'release',
    description: 'When a release goes out',
    extends: '',
    body: '- Tag it.',
    files: [],
    note: '',
    base: null,
    behind: false,
    status: 'proposed',
    reason: '',
    created: '2026-10-31T10:00:00.000Z',
    signed: { ...pageSigned, via: 'mcp', agent: { harness: 'claude-code', model: 'm', session: 's' } },
  },
];
// Another way to review, kept off; and the templates a skill starts from.
const offSkill = { ...deepSkill, id: '6e2d3c4b-5f60-4b7c-9d8e-0f1a2b3c4d5e', name: 'quick-review', description: 'A quicker pass', enabled: false };
const templates = {
  builtin: [{ name: 'security-review', description: 'A security pass on every review.', extends: 'review', body: '## Security\n\n- Secrets' }],
  mine: [
    { id: '7f3e4d5c-6071-4c8d-8e9f-a0b1c2d3e4f5', name: 'my-release', description: 'How I release', extends: '', body: '1. Tag it.', created: '2026-10-29T09:00:00.000Z', updated: '2026-10-29T09:00:00.000Z' },
  ],
};

// The findings as the Findings table reads them: each with its review, and who fixed its card.
const reviewOf = (r) => ({ key: r.key, number: r.number, title: r.title, repo: r.repo, pr: r.pr, branch: r.branch, commit: r.commit, harness: r.harness, model: r.model, created: r.created });
const allFindings = [
  ...reviewFindings.map((f) => ({ ...f, review: reviewOf(reviews[0]), fixedBy: f.card ? [{ harness: 'claude-code', model: 'fixer-model', at: '2026-10-28T10:00:00Z' }] : [] })),
  {
    ...finding(1, 'A token in the log', 'critical', {
      ref: 'CR-2 #1',
      scenario: 'Any request with a token.',
      // The same as one the owner rejected.
      sameAs: [{ id: 6, ref: 'CR-1 #4', review: 1, finding: 4, title: 'A long line', state: 'rejected', status: 'rejected', reason: 'The formatter wraps it.', score: 0.9, at: '2026-10-29T10:00:00Z' }],
    }),
    review: { ...reviewOf(reviews[0]), key: 'CR-2', number: 2, title: 'Review of the logs', model: 'other-model', harness: 'claude-code', created: '2026-10-29T10:00:00.000Z' },
    fixedBy: [],
  },
];
// The tree of categories the decisions are in (MI-93): Backups under Infrastructure, and ADR-2 in Backups.
const CATEGORY = '5a000000-0000-4000-8000-000000000001';
const CATEGORY_UNDER = '5a000000-0000-4000-8000-000000000002';
const adrCategories = {
  categories: [
    { id: CATEGORY_UNDER, name: 'Backups', parent: CATEGORY },
    { id: CATEGORY, name: 'Infrastructure', parent: null },
  ],
  placed: { 2: CATEGORY_UNDER },
};
const adrs = [
  adr(1, 'Keep the vault in Postgres', 'proposed', {
    progress: { done: 0, total: 1, deleted: 0 },
    advice: { action: 'accept', reason: 'The owner agreed in the chat.', by: 'Owner', via: 'mcp', at: '2026-10-26T11:00:00Z', signed: agentSigned },
    cards: [{ key: 'DB-2', title: 'Write the guide', status: 'todo' }],
    signed: agentSigned,
  }),
  adr(2, 'Back up to GitHub daily', 'accepted', {
    gist: 'The board goes to GitHub every night.',
    state: 'in-progress',
    progress: { done: 1, total: 2, deleted: 1 },
    decided: '2026-10-25T10:00:00.000Z',
    decidedBy: 'Owner',
    edited: true,
    versions: 3,
    signed: pageSigned,
    inMemory: false,
    advice: { action: 'memory', reason: 'Every card keeps to it.', by: 'Owner', via: 'mcp', at: '2026-10-26T13:00:00Z', signed: agentSigned },
    cards: [
      { key: 'DB-3', title: 'Set up the backup', status: 'done' },
      { key: 'DB-1', title: 'Fix the invoice export', status: 'doing' },
      { key: 'DB-8', title: 'Gone', status: 'todo', deleted: true },
    ],
  }),
];

// The owner's decisions in a test, over the ADRs above: the test clears them when it is done.
const adrChanges = new Map();

// What waits on the owner, in the demo project.
const inbox = {
  decisions: [
    { project: 'demo', number: 1, key: 'ADR-1', title: 'Keep the vault in Postgres', advice: { action: 'accept', reason: 'One database.' }, opening: 'Context One database for everything.', at: '2026-10-26T12:00:00.000Z' },
  ],
  triage: [{ project: 'demo', number: 1, key: 'CR-1', title: 'Review of the export', findings: 2, critical: 0, high: 1, suggested: 1, cards: ['DB-1'], at: '2026-10-26T12:00:00.000Z' }],
  questions: [
    { project: 'demo', key: 'DB-1', title: 'Fix the invoice export', status: 'doing', comment: { body: 'Round once or twice?', agent: true, at: '2026-10-26T12:00:00.000Z' }, at: '2026-10-26T12:00:00.000Z' },
  ],
  waiting: [],
  vault: [{ project: 'demo', files: 2, at: '2026-10-26T12:00:00.000Z' }],
  due: [{ project: 'demo', key: 'DB-2', title: 'Write the guide', status: 'todo', due: '2020-01-02' }],
  proposed: [{ project: 'demo', cards: 2, latest: { key: 'DB-9', title: 'Cache the totals' }, at: '2026-10-26T12:00:00.000Z' }],
};

// What an agent gets of the demo project (GET /api/projects/demo/memory), and of taking DB-2 (?card=DB-2).
const memoryView = {
  budget: 8_000,
  tiers: [
    { name: 'decisions', tokens: 1200, limit: 10_000, items: 26, more: 0 },
    { name: 'documents', tokens: 3000, limit: 3_000, items: 40, more: 5 },
  ],
  access: { tasks: true, decisions: true, reviews: true, files: true, skills: true },
  rules: [
    { name: 'The MCP server’s instructions', text: 'Mem-Island: projects, each with a board.', size: 6600 },
    { name: '.memisland/AGENTS.md', text: '# Mem-Island', size: 4700 },
    { name: 'AGENTS.md', text: '## Mem-Island', size: 570 },
  ],
  project: {
    answer: {
      id: 'demo',
      name: 'Demo board',
      folders: ['Memory', 'Reports'],
      memory: [
        { id: DOC, name: 'Where things are', updated: '2026-10-22T00:00:00Z', body: 'The DNS is at **Cloudflare**.' },
        { id: '9c3e2a4b-5d6f-4a7b-8c9d-0e1f2a3b4c5d', name: 'Zz long', updated: '2026-10-22T00:00:00Z' },
      ],
      decisionsInMemory: [{ key: 'ADR-2', title: 'Back up to GitHub daily', updated: '2026-10-26T10:00:00.000Z', body: '## Decision\n\nDaily, at night.' }],
    },
    size: 2400,
  },
  asks: {
    documents: [{ id: '8b2d1f3f-4c6e-4a7b-9d0e-1f2a3b4c5d6e', name: 'June', folder: 'Reports', updated: '2026-10-22T00:00:00Z', size: 12 }],
    decisions: [{ key: 'ADR-1', number: 1, title: 'Keep the vault in Postgres', status: 'proposed' }],
    cards: [
      { id: 'todo', label: 'To do', cards: 1 },
      { id: 'done', label: 'Done', cards: 1 },
    ],
    reviews: { reviews: 1, findings: 4 },
  },
  card: null,
};
const takingCard = {
  key: 'DB-2',
  steps: { name: 'The steps of work_on', text: 'Work on the card DB-2 of the Mem-Island project demo.', size: 2000 },
  card: { answer: { key: 'DB-2', title: 'Write the guide' }, size: 300 },
  adrs: [{ answer: { key: 'ADR-1', number: 1, title: 'Keep the vault in Postgres', status: 'proposed' }, size: 200 }],
};

// Summaries the page had the model write into the memory: the documents the project then holds.
const SUMMARY = '1d2e3f4a-5b6c-4d7e-8f9a-0b1c2d3e4f5a';
const summaryDocs = [];

// The demo project's entities (ADR-7, MI-86): a concept with its fields and a link, and the one it links to.
const PARTNER = 'a1b2c3d4-0000-4000-8000-000000000001';
const BRANCH = 'a1b2c3d4-0000-4000-8000-000000000002';
const SITE = 'a1b2c3d4-0000-4000-8000-000000000003';
const entityAgent = { at: '2026-11-21T10:00:00.000Z', via: 'mcp', user: { name: 'Owner', email: 'owner@example.test' }, credential: null, agent: { harness: 'claude-code', model: 'claude-opus-5-5', session: 's1' }, signed: true };
const entityBase = { created: '2026-11-20T10:00:00.000Z', updated: '2026-11-21T10:00:00.000Z', signed: entityAgent };
const entities = {
  [PARTNER]: {
    ...entityBase,
    id: PARTNER,
    name: 'Trading partner',
    kind: 'Entity',
    line: 'Whom the companies trade with',
    body: 'Shared by **every** company.',
    fields: [
      // Where each stands, by the cards that carry it out (MI-89): DB-2 carries out the first, nothing the second.
      { id: 'f0000000-0000-4000-8000-000000000001', name: 'Geographic position', text: 'Every one has it.', standing: 'open', cards: [{ key: 'DB-2', title: 'Write the guide', status: 'todo' }] },
      { id: 'f0000000-0000-4000-8000-000000000002', name: 'Mobile', text: 'Private individuals have one.', standing: 'no card', cards: [] },
    ],
    links: [{ id: 'c0000000-0000-4000-8000-000000000001', label: 'has many', note: 'Each belongs to one partner.', to: { id: BRANCH, name: 'Branch', kind: 'Module', line: 'Where a partner trades' } }],
    linkedFrom: [],
  },
  [BRANCH]: {
    ...entityBase,
    id: BRANCH,
    name: 'Branch',
    kind: 'Module',
    line: 'Where a partner trades',
    body: '',
    fields: [],
    links: [],
    linkedFrom: [{ id: 'c0000000-0000-4000-8000-000000000001', label: 'has many', note: 'Each belongs to one partner.', from: { id: PARTNER, name: 'Trading partner', kind: 'Entity', line: 'Whom the companies trade with' } }],
  },
};
const entityRow = ({ body, fields, links, linkedFrom, cards: itsCards, adrs: itsAdrs, ...e }) => ({
  ...e,
  size: body.length,
  fieldCount: fields.length,
  linkCount: links.length + linkedFrom.length,
  noCard: fields.filter((f) => (f.standing ?? 'no card') === 'no card').length,
});
// What names them (MI-87): the card DB-2 and the decision ADR-1 are about the trading partner, which shows them back.
const about = (id) => ({ id, name: entities[id].name, kind: entities[id].kind, line: entities[id].line });
cards.find((c) => c.key === 'DB-2').entities = [about(PARTNER)];
// What a card carries out, as the board gives it: by entity, each field by its id and name.
const carried = (list) =>
  list.map((x) => ({ entity: x.entity, name: entities[x.entity].name, fields: x.fields.map((id) => ({ id, name: entities[x.entity].fields.find((f) => f.id === id).name })) }));
cards.find((c) => c.key === 'DB-2').carriesOut = carried([{ entity: PARTNER, fields: ['f0000000-0000-4000-8000-000000000001'] }]);
adrs.find((a) => a.number === 1).entities = [about(PARTNER)];
entities[PARTNER].cards = [
  { key: 'DB-1', title: 'Fix the invoice export', status: 'doing' },
  { key: 'DB-2', title: 'Write the guide', status: 'todo' },
];
entities[PARTNER].adrs = [{ key: 'ADR-1', number: 1, title: 'Keep the vault in Postgres', status: 'proposed' }];
const noDelta = { added: 0, removed: 0, changed: 0 };
// What changed in them (GET /api/projects/demo/entity-changes): an agent's change the owner has not seen, and their own before it.
const entityChanges = [
  { id: 12, entity: PARTNER, kind: 'changed', name: 'Trading partner', firstAt: '2026-11-21T10:00:00.000Z', at: '2026-11-21T10:00:00.000Z', changed: ['line', 'fields'], lines: { added: 0, removed: 0 }, fields: { added: 1, removed: 0, changed: 0 }, links: noDelta, current: true, signed: entityAgent },
  { id: 11, entity: PARTNER, kind: 'created', name: 'Trading partner', firstAt: '2026-11-20T10:00:00.000Z', at: '2026-11-20T10:00:00.000Z', changed: [], lines: { added: 1, removed: 0 }, fields: { added: 1, removed: 0, changed: 0 }, links: { added: 1, removed: 0, changed: 0 }, current: false, yours: true, signed: { ...entityAgent, at: '2026-11-20T10:00:00.000Z', via: 'page', agent: null } },
];
const entityWas = { name: 'Trading partner', kind: 'Entity', line: 'Whom they trade with', body: 'Shared by **every** company.', fields: [entities[PARTNER].fields[0]], links: [{ id: 'c0000000-0000-4000-8000-000000000001', to: BRANCH, toName: 'Branch', label: 'has many', note: 'Each belongs to one partner.' }] };
const entityBecame = { ...entityWas, line: 'Whom the companies trade with', fields: entities[PARTNER].fields };

// What changed in the demo project's memory (GET /api/projects/demo/memory-changes), and up to when the owner saw it.
const memorySigned = { at: '2026-11-03T09:00:00.000Z', via: 'mcp', user: { name: 'Owner', email: 'owner@example.test' }, credential: null, agent: { harness: 'claude-code', model: 'claude-opus-5-5', session: 's1' }, signed: true };
const memoryChanges = [
  {
    id: 2,
    document: SUMMARY,
    kind: 'changed',
    name: 'Stack',
    firstAt: '2026-11-03T09:00:00.000Z',
    at: '2026-11-03T09:05:00.000Z',
    was: { name: 'Stack', inMemory: true },
    became: { name: 'Stack', inMemory: true },
    lines: { added: 1, removed: 1 },
    current: true,
    signed: memorySigned,
  },
  {
    id: 1,
    document: SUMMARY,
    kind: 'added',
    name: 'Stack',
    firstAt: '2026-11-01T09:00:00.000Z',
    at: '2026-11-01T09:00:00.000Z',
    was: null,
    became: { name: 'Stack', inMemory: true },
    lines: { added: 2, removed: 0 },
    current: false,
    yours: true,
    signed: { ...memorySigned, via: 'page', agent: null },
  },
];
const memorySeen = { at: '2026-11-02T00:00:00.000Z' };
const pageSignedForVersions = { ...memorySigned, agent: null };
// Whether there are older changes, and the page of them after ?before= (a test sets them).
const memoryOlder = { more: false, changes: [] };
// A card's versions (GET /api/projects/demo/cards/DB-2/versions): an agent's change of its text, then a move.
const cardVersion = (title, status, body) => ({ title, status, tag: '', group: '', due: '', repeat: null, criteria: [], body, deleted: false });
const cardVersions = [
  { id: 32, at: '2026-11-02T10:00:00Z', by: 'Owner', via: 'page', card: cardVersion('Write the guide', 'doing', 'Write it in Greek.'), was: cardVersion('Write the guide', 'todo', 'Write it in Greek.'), changed: ['status'], lines: { added: 0, removed: 0 }, signed: { ...pageSignedForVersions, via: 'page' } },
  { id: 31, at: '2026-11-01T10:00:00Z', by: 'Owner', via: 'mcp', card: cardVersion('Write the guide', 'todo', 'Write it in Greek.'), was: cardVersion('Write the guide', 'todo', 'Write it in English.'), changed: ['body'], lines: { added: 1, removed: 1 }, signed: memorySigned },
  { id: 30, at: '2026-10-30T10:00:00Z', by: 'Owner', via: 'page', card: cardVersion('Write the guide', 'todo', 'Write it in English.'), was: null, changed: [], lines: { added: 1, removed: 0 }, signed: { ...pageSignedForVersions, via: 'page' } },
];
// A card's trail (GET /api/projects/demo/cards/DB-2/trail, MI-100).
const cardTrail = [
  {
    harness: 'claude-code',
    model: 'claude-opus-5-5',
    session: 'guide',
    first: '2026-11-01T10:00:00Z',
    last: '2026-11-02T10:00:00Z',
    changes: [
      { kind: 'document', id: DOC, name: 'Runbook', at: '2026-11-01T11:00:00Z', memory: true },
      { kind: 'card', key: 'DB-9', name: 'Translate the guide', at: '2026-11-01T12:00:00Z', created: true },
    ],
  },
  { harness: 'codex', model: 'gpt-test', session: 'quick', first: '2026-10-30T10:00:00Z', last: '2026-10-30T10:00:00Z', changes: [] },
];
// A document's versions (GET /api/projects/demo/documents/<DOC>/versions).
const docVersions = [
  { id: 41, document: DOC, kind: 'changed', name: 'Runbook', firstAt: '2026-10-22T00:00:00Z', at: '2026-10-22T00:00:00Z', was: { name: 'Runbook', folder: null }, became: { name: 'Runbook', folder: null }, lines: { added: 1, removed: 1 }, current: true, signed: memorySigned },
  { id: 40, document: DOC, kind: 'created', name: 'Runbook', firstAt: '2026-10-20T00:00:00Z', at: '2026-10-20T00:00:00Z', was: null, became: { name: 'Runbook', folder: null }, lines: { added: 1, removed: 0 }, current: false, signed: { ...memorySigned, via: 'page', agent: null } },
];
const STACK_WAS = 'Node 24.\nPostgres on Neon, a branch for each environment.\nOne Function.';
const STACK_BECAME = 'Node 24.\nPostgres on Neon, one branch: main.\nOne Function.';

/** The API as the page sees it, for these cards. */
// What the page changed, as the fake API saw it: [method, path, body].
const sent = [];
// What a test sets for the fake API to answer otherwise.
const fake = { accessLocked: false };
// Answers a slow network holds back: 'METHOD /path' → a promise that lets them through.
const held = new Map();
// Account → Notifications' devices, which a test adds to and takes from (MI-136).
const notify = {
  push: true,
  devices: [{ id: 'd1', label: 'Chrome on Linux', created: '2026-10-29T10:00:00.000Z', lastSent: '2026-11-01T09:00:00.000Z', stale: true }],
};
function hold(request) {
  let release;
  held.set(request, new Promise((resolve) => (release = resolve)));
  return () => {
    held.delete(request);
    release();
  };
}
// A folder of Files, and a document in it.
const FOLDER = '7a1c0e2e-3b5d-4f6a-8c9d-0e1f2a3b4c5d';
const MEMORY_DIR = '5d0b1f3a-2c4e-4a6b-9d8c-1e2f3a4b5c6d';
// The memory's brief, Current state, once made.
const BRIEF = '6e1c2a4b-3d5f-4b7c-8e9f-0a1b2c3d4e5f';
const FOLDER_DOC = '8b2d1f3f-4c6e-4a7b-9d0e-1f2a3b4c5d6e';

// The Insights of the demo project (GET /api/projects/demo/insights), and the periods the page asked for.
const insightsAsked = [];
const figures = (period, n) => ({
  ...period,
  cards: { done: n, days: n ? 2.5 : null, waited: 1, waitingHours: n ? 30 : null, reopened: 0 },
  reviews: { reviews: 1, findings: 3, critical: 0, high: 1, medium: 1, low: 1, accepted: 1, rejected: 1, untriaged: 1, repeated: n > 4 ? 0 : 1 },
  memory: { changes: 4, agents: 3, people: 1, documents: 2 },
  reads: { since: '2026-11-07T13:00:00.000Z', took: n, share: n > 4 ? 60 : 33, readFirst: { cards: n > 4 ? 3 : 1, days: 1.5, accepted: 2 }, notRead: { cards: n > 4 ? 2 : 2, days: 3, accepted: 0.5 } },
  models: n ? [{ harness: 'claude-code', model: 'some-model', done: n, days: 2.5, reviews: 1, findings: 3, accepted: 1, rejected: 1 }] : [],
  // Each question over the period, and what is behind it (MI-54).
  series: [
    { from: period.from, to: period.from, reading: 50, speed: 2, waiting: null, reviews: 33, memory: 1 },
    { from: period.to, to: period.to, reading: 70, speed: 3, waiting: 30, reviews: 33, memory: 3 },
  ],
  behind: {
    reading: [{ key: 'DB-1', read: true, days: 2 }],
    speed: [{ key: 'DB-3', days: 2.5 }],
    waiting: [{ key: 'DB-2', hours: 30 }],
    reviews: [{ review: 1, findings: 3, accepted: 1 }],
    memory: [{ document: DOC, changes: 4 }],
  },
});

function answer(url, method, body) {
  const p = new URL(url, 'https://mem-island.test').pathname;
  const patched = /^\/api\/projects\/demo\/cards\/(DB-\d+)$/.exec(p);
  // The user opened a card that mentions them (MI-73).
  if (/^\/api\/projects\/demo\/cards\/DB-\d+\/seen$/.test(p) && method === 'POST') {
    sent.push([method, p, null]);
    return [200, { seen: 1 }];
  }
  if (patched && method === 'DELETE') {
    sent.push([method, p, null]);
    return [200, { ok: true }];
  }
  if (patched && method === 'PATCH') {
    const change = JSON.parse(body ?? '{}');
    sent.push([method, p, change]);
    const { base, ...fields } = change;
    // A title that says so was changed elsewhere meanwhile, unless kept over it (no base).
    if (base && /elsewhere/.test(fields.title ?? '')) return [409, { error: 'card_changed' }];
    // The entities it is about come as ids, go back by name (MI-87), and stay: the board may be read again meanwhile.
    const kept = cards.find((c) => c.key === patched[1]);
    if (fields.entities) kept.entities = fields.entities.map(about);
    // No longer about an entity, its fields go with it; the fields it carries out come as ids too (MI-89).
    if (fields.entities) kept.carriesOut = (kept.carriesOut ?? []).filter((x) => fields.entities.includes(x.entity));
    if (fields.carriesOut) kept.carriesOut = carried(fields.carriesOut);
    // Whom it waits on comes as a member's id, and goes back as the member (MI-72), only in Waiting.
    const { waitingOn, ...rest } = fields;
    if ('waitingOn' in fields) kept.waitingOn = waitingOn === 'u1' ? { id: 'u1', name: 'Owner', email: 'owner@mem-island.test' } : undefined;
    if ((rest.status ?? kept.status) !== 'waiting') delete kept.waitingOn;
    const { waitingOn: whom, ...saved } = { ...kept, ...rest, ...(fields.entities || fields.carriesOut ? { entities: kept.entities, carriesOut: kept.carriesOut } : {}) };
    return [200, { card: { ...saved, ...(whom ? { waitingOn: whom } : {}) } }];
  }
  if (p === '/auth/token') return [401, {}];
  // The board signs people in with GitHub too (MI-18).
  if (p === '/api/health') return [200, { ok: true, cloud: true, github: true }];
  // How a new account gets in, for the sign-up form (MI-76): by invitation unless a test opens it.
  if (p === '/api/service') return [200, { signup: fake.signup ?? 'invitation', trialDays: 15 }];
  if (p === '/auth/sign-in/social' && method === 'POST') {
    sent.push([method, p, JSON.parse(body ?? '{}')]);
    return [200, { url: 'https://github.com/login/oauth/authorize?client_id=Iv1.test', redirect: true }];
  }
  if (p === '/api/inbox') return [200, { inbox }];
  // The build that is out now (MI-161): the page compares its own with it.
  if (p === '/version.json') return [200, { build: fake.build ?? '' }];
  if (p === '/api/projects/demo/insights') {
    const q = new URL(url, 'https://mem-island.test').searchParams;
    insightsAsked.push([q.get('a'), q.get('b')]);
    const period = (text) => ({ from: text.split('..')[0], to: text.split('..')[1] });
    return [200, { periods: [figures(period(q.get('a')), 5), ...(q.get('b') ? [figures(period(q.get('b')), 3)] : [])] }];
  }

  // Entities (MI-86): the list, one in full, its fields and links, its versions, and what changed in them.
  // With ?links=1 the links between them too, by their ends' ids (the Graph tab, MI-142).
  if (p === '/api/projects/demo/entities' && method === 'GET') {
    const rows = Object.values(entities).map(entityRow);
    if (new URL(url, 'https://mem-island.test').searchParams.get('links') !== '1') return [200, { entities: rows }];
    return [200, { entities: rows, links: Object.values(entities).flatMap((e) => e.links.map((l) => ({ id: l.id, from: e.id, to: l.to.id, label: l.label, note: l.note }))) }];
  }
  if (p === '/api/projects/demo/entities' && method === 'POST') {
    const input = JSON.parse(body ?? '{}');
    sent.push([method, p, input]);
    entities[SITE] = { ...entityBase, id: SITE, kind: '', line: '', body: '', fields: [], links: [], linkedFrom: [], ...input, signed: pageSigned };
    return [201, { entity: entities[SITE] }];
  }
  if (p === '/api/projects/demo/entity-changes' && method === 'GET') return [200, { changes: entityChanges, seen: '2026-11-20T12:00:00.000Z', more: false }];
  if (p === '/api/projects/demo/entity-changes/seen' && method === 'POST') {
    const seen = JSON.parse(body ?? '{}');
    sent.push([method, p, seen]);
    return [200, { seen: seen.at }];
  }
  const entityUndo = /^\/api\/projects\/demo\/entity-changes\/(\d+)\/undo$/.exec(p);
  if (entityUndo && method === 'POST') {
    sent.push([method, p, null]);
    return [200, { undone: Number(entityUndo[1]), entity: PARTNER }];
  }
  const entityPath = /^\/api\/projects\/demo\/entities\/([0-9a-f-]{36})(?:\/(fields|links|versions|restore))?(?:\/([0-9a-f-]+))?(?:\/(restore))?$/.exec(p);
  if (entityPath) {
    const [, eid, part, partId, action] = entityPath;
    const e = entities[eid];
    const input = body ? JSON.parse(body) : null;
    if (part === 'restore' && method === 'POST') {
      sent.push([method, p, null]);
      return [200, { entity: { ...entities[PARTNER], id: eid, name: 'Old thing' } }];
    }
    if (!e) return [404, { error: 'entity_not_found' }];
    if (method !== 'GET') sent.push([method, p, input]);
    const changed = () => {
      e.updated = '2026-11-21T11:00:00.000Z';
      e.signed = pageSigned;
      return { entity: e };
    };
    if (!part && method === 'GET') return [200, { entity: e }];
    if (!part && method === 'PATCH') {
      const { base, ...fields } = input;
      Object.assign(e, fields);
      return [200, changed()];
    }
    if (!part && method === 'DELETE') {
      delete entities[eid];
      return [200, { ok: true }];
    }
    if (part === 'fields' && !partId && method === 'POST') {
      e.fields = [...e.fields, { id: `f0000000-0000-4000-8000-00000000000${e.fields.length + 1}`, name: input.name, text: input.text ?? '' }];
      return [201, changed()];
    }
    if (part === 'fields' && partId && method === 'PATCH') {
      e.fields = e.fields.map((f) => (f.id === partId ? { ...f, ...input } : f));
      return [200, changed()];
    }
    if (part === 'fields' && partId && method === 'DELETE') {
      e.fields = e.fields.filter((f) => f.id !== partId);
      return [200, changed()];
    }
    if (part === 'links' && !partId && method === 'POST') {
      const to = entities[input.to];
      e.links = [...e.links, { id: 'c0000000-0000-4000-8000-000000000009', label: input.label, note: input.note, to: { id: to.id, name: to.name, kind: to.kind, line: to.line } }];
      return [201, changed()];
    }
    if (part === 'links' && partId && method === 'DELETE') {
      e.links = e.links.filter((l) => l.id !== partId);
      return [200, changed()];
    }
    if (part === 'versions' && !partId && method === 'GET') return [200, { versions: entityChanges.filter((c) => c.entity === eid), more: false }];
    if (part === 'versions' && partId && !action && method === 'GET') {
      const found = entityChanges.find((c) => c.id === Number(partId));
      return [200, { version: { ...found, was: found.kind === 'created' ? null : entityWas, became: found.kind === 'created' ? entityWas : entityBecame } }];
    }
    if (part === 'versions' && action === 'restore' && method === 'POST') return [200, { entity: e }];
  }

  if (p === '/api/projects/demo/memory-changes' && method === 'GET') {
    // A page at a time: the older ones after ?before=.
    if (new URL(url, 'https://mem-island.test').searchParams.get('before')) return [200, { changes: memoryOlder.changes, seen: memorySeen.at, more: false }];
    return [200, { changes: memoryChanges, seen: memorySeen.at, more: memoryOlder.more }];
  }
  if (p === `/api/projects/demo/documents/${DOC}/versions` && method === 'GET') return [200, { versions: docVersions, more: false }];
  if (p === '/api/projects/demo/cards/DB-2/versions' && method === 'GET') return [200, { versions: cardVersions, more: false }];
  // Its trail (MI-100): a session that changed the memory and proposed a card while it held it.
  if (p === '/api/projects/demo/cards/DB-2/trail' && method === 'GET') return [200, { sessions: cardTrail }];
  const cardVersion = /^\/api\/projects\/demo\/cards\/DB-2\/versions\/(\d+)\/restore$/.exec(p);
  if (cardVersion && method === 'POST') {
    sent.push([method, p, JSON.parse(body ?? '{}')]);
    return [200, { card: { ...cards.find((c) => c.key === 'DB-2'), body: 'Write it in English.' } }];
  }
  const version = /^\/api\/projects\/demo\/versions\/(\d+)(\/restore)?$/.exec(p);
  if (version && !version[2] && method === 'GET') {
    const found = docVersions.find((v) => v.id === Number(version[1]));
    return [200, { version: { ...found, was: found.was && { ...found.was, body: 'Deploy.' }, became: { ...found.became, body: 'Deploy with `wrangler`.' } } }];
  }
  if (version?.[2] && method === 'POST') {
    sent.push([method, p, JSON.parse(body ?? '{}')]);
    return [200, { document: { id: DOC, name: 'Runbook', body: 'Deploy.', created: '2026-10-20T00:00:00Z', updated: '2026-11-04T00:00:00Z' } }];
  }
  const advice = /^\/api\/projects\/demo\/advice\/(\d+)$/.exec(p);
  if (advice && method === 'POST') {
    const action = JSON.parse(body ?? '{}');
    sent.push([method, p, action]);
    inbox.advice = (inbox.advice ?? []).filter((a) => a.id !== Number(advice[1]));
    // An entity's own says it no more (MI-90).
    for (const e of Object.values(entities)) if (e.advice) e.advice = e.advice.filter((a) => a.id !== Number(advice[1]));
    return [200, { advice: { id: Number(advice[1]), closed: action.action === 'add' ? 'added' : 'dismissed' } }];
  }
  if (p === '/api/projects/demo/memory-changes/seen' && method === 'POST') {
    const seen = JSON.parse(body ?? '{}');
    sent.push([method, p, seen]);
    return [200, { seen: seen.at }];
  }
  const memoryChange = /^\/api\/projects\/demo\/memory-changes\/(\d+)(\/undo)?$/.exec(p);
  if (memoryChange && !memoryChange[2] && method === 'GET') {
    const found = memoryChanges.find((c) => c.id === Number(memoryChange[1]));
    return [200, { change: { ...found, was: found.was && { ...found.was, body: STACK_WAS }, became: { ...found.became, body: STACK_BECAME } } }];
  }
  if (memoryChange?.[2] && method === 'POST') {
    sent.push([method, p, null]);
    return [200, { undone: Number(memoryChange[1]), document: SUMMARY }];
  }
  // A session's trail (MI-103): what it changed, in order; one project's alone when the page shows one (MI-172).
  if (p === '/api/agents/trail' && method === 'GET') {
    return [
      200,
      {
        days: 30,
        changes: [
          { project: 'demo', kind: 'card', key: 'DB-1', name: 'Fix the invoice export', at: '2026-10-30T08:00:00.000Z', status: 'doing' },
          { project: 'demo', kind: 'entity', id: PARTNER, name: 'Trading partner', at: '2026-10-30T08:30:00.000Z' },
          { project: 'demo', kind: 'comment', key: 'DB-1', name: 'Fix the invoice export', at: '2026-10-30T09:00:00.000Z', created: true },
        ],
      },
    ];
  }
  // The agents at work in every project, or in one when the page picks one (MI-172).
  if (p === '/api/agents') {
    const project = new URL(url, 'https://mem-island.test').searchParams.get('project');
    if (project) sent.push([method, `${p}?project=${project}`, null]);
    return [
      200,
      {
        agents: {
          days: 30,
          now: project ? [] : [{ project: 'demo', key: 'DB-1', title: 'Fix the invoice export', holder: 'board-ui', harness: 'claude-code', model: 'some-model', since: '2026-10-30T09:00:00.000Z' }],
          sessions: project
            ? []
            : [
                {
                  harness: 'claude-code',
                  version: '2.1.0',
                  model: 'some-model',
                  session: 'board-ui',
                  sessionUrl: 'https://claude.ai/code/session_x',
                  repo: 'a/b',
                  branch: 'db-1-export',
                  projects: ['demo'],
                  cards: [{ project: 'demo', key: 'DB-1' }],
                  changes: { card: 3, comment: 1, adr: 0, review: 0 },
                  first: '2026-10-30T08:00:00.000Z',
                  last: '2026-10-30T09:00:00.000Z',
                },
              ],
          models: project ? [] : [{ harness: 'claude-code', model: 'some-model', cards: 2, done: 1, last: '2026-10-30T09:00:00.000Z' }],
        },
      },
    ];
  }
  if (p === '/api/session/theme' && method === 'PUT') {
    sent.push([method, p, JSON.parse(body ?? '{}')]);
    return [200, JSON.parse(body ?? '{}')];
  }
  if (p === '/api/notify') {
    return [
      200,
      {
        settings: { push: true, email: false, cadence: 'daily', dailyHour: 9, timeZone: 'Europe/Athens' },
        devices: notify.devices,
        push: notify.push ? { publicKey: 'BKey' } : null,
        email: { to: 'owner@mem-island.test' },
      },
    ];
  }
  // A device's subscription (MI-136): the board gives it an id, and forgets it on DELETE.
  if (p === '/api/notify/subscriptions' && method === 'POST') {
    const made = JSON.parse(body ?? '{}');
    sent.push([method, p, made]);
    const device = { id: `d${notify.devices.length + 2}`, label: made.label, created: '2026-11-28T10:00:00.000Z', lastSent: null, stale: false };
    notify.devices.push(device);
    return [201, { device }];
  }
  if (/^\/api\/notify\/subscriptions\/d\d+$/.test(p) && method === 'DELETE') {
    sent.push([method, p, null]);
    notify.devices = notify.devices.filter((d) => d.id !== p.split('/').pop());
    return [200, { ok: true }];
  }
  if (p === '/api/notify/test' && method === 'POST') {
    sent.push([method, p, null]);
    return [200, { sent: notify.devices.length }];
  }
  if (p === '/api/projects' && method === 'GET') {
    return [200, { projects: [{ ...project, counts: { todo: 1, doing: 1, waiting: 0, done: 1 }, lastChange: new Date(Date.now() - 2 * 3600_000).toISOString() }] }];
  }
  // A project from its export (MI-41): what it brings, then brought in.
  if (p === '/api/projects/import') {
    const query = new URL(url, 'http://x').searchParams;
    sent.push([method, `${p}?${query}`, null]);
    const check = query.get('check') === '1';
    return [
      check ? 200 : 201,
      // Brought in, it opens: the demo board stands for it.
      { import: { id: check ? (query.get('id') ?? 'demo') : 'demo', name: query.get('name') ?? 'Demo board', prefix: 'DB', taken: !query.get('id'), cards: 3, deleted: 0, documents: 2, adrs: 1, reviews: 0, skills: 1, vault: true, vaultFiles: 2, notes: [] } },
    ];
  }
  // Its owners close the first hour's checklist (MI-46).
  if (p === '/api/projects/demo/start' && method === 'POST') {
    sent.push([method, p, JSON.parse(body ?? '{}')]);
    project.start = { ...project.start, closed: true };
    return [200, { start: project.start }];
  }
  if (p === '/api/projects/demo') {
    if (method === 'DELETE') {
      sent.push([method, p, JSON.parse(body ?? '{}')]);
      return [200, { deleted: 'demo' }];
    }
    if (method === 'PATCH') {
      const change = JSON.parse(body ?? '{}');
      sent.push([method, p, change]);
      // The memory's order and budget, as get_project then gives them.
      if (change.memory?.order) memoryView.order = change.memory.order;
      if (change.memory?.budget) memoryView.budget = change.memory.budget;
    }
    return [
      200,
      {
        project,
        cards,
        files: [],
        documents: [
          { id: DOC, name: 'Runbook', folder: null, created: '2026-10-20T00:00:00Z', updated: '2026-10-22T00:00:00Z', size: 40 },
          { id: FOLDER_DOC, name: 'June', folder: FOLDER, created: '2026-10-20T00:00:00Z', updated: '2026-10-22T00:00:00Z', size: 12 },
          ...summaryDocs,
        ],
        folders: [
          { id: MEMORY_DIR, name: 'Memory' },
          { id: FOLDER, name: 'Reports' },
        ],
        adrs: adrs.map((a) => ({ ...a, ...adrChanges.get(a.number) })),
        adrCategories: { categories: [...adrCategories.categories].sort((a, b) => a.name.localeCompare(b.name)), placed: { ...adrCategories.placed } },
        reviews,
        skills: [deepSkill, offSkill],
        problems: [],
      },
    ];
  }
  if (p === '/api/projects/demo/documents' && method === 'POST') {
    const made = JSON.parse(body ?? '{}');
    sent.push([method, p, made]);
    return [201, { document: { id: BRIEF, name: made.name, body: made.body ?? '', folder: made.folder ?? null, created: '2026-11-06T00:00:00Z', updated: '2026-11-06T00:00:00Z' } }];
  }
  const doc = /^\/api\/projects\/demo\/documents\/([0-9a-f-]+)$/.exec(p);
  if (doc && method === 'PATCH') {
    sent.push([method, p, JSON.parse(body ?? '{}')]);
    return [200, { document: { id: doc[1], name: 'Runbook', ...JSON.parse(body ?? '{}') } }];
  }
  // The templates, a new one saved from a skill, and a skill made from one.
  if (p === '/api/skill-templates' && method === 'GET') return [200, templates];
  if (p === '/api/skill-templates' && method === 'POST') {
    sent.push([method, p, JSON.parse(body ?? '{}')]);
    return [201, { template: { id: 'a0b1c2d3-e4f5-4a6b-8c7d-9e0f1a2b3c4d', ...JSON.parse(body ?? '{}') } }];
  }
  if (p === '/api/projects/demo/skills' && method === 'POST') {
    sent.push([method, p, JSON.parse(body ?? '{}')]);
    return [201, { skill: { ...deepSkill, ...JSON.parse(body ?? '{}') } }];
  }
  // What was proposed of the skills, and the owner's decision on one.
  if (p === '/api/projects/demo/skill-proposals') return [200, { proposals }];
  const decided = /^\/api\/projects\/demo\/skill-proposals\/([0-9a-f-]+)\/decision$/.exec(p);
  if (decided && method === 'POST') {
    const decision = JSON.parse(body ?? '{}');
    sent.push([method, p, decision]);
    return [200, { proposal: { ...proposals.find((x) => x.id === decided[1]), status: decision.accept ? 'accepted' : 'rejected' } }];
  }
  // A skill in full, its versions, and the owner's change to it.
  if (p === `/api/projects/demo/skills/${SKILL}/history`) {
    return [200, { versions: [{ id: 2, at: '2026-10-30T10:00:00.000Z', by: 'Owner', name: 'deep-review', description: '', extends: 'review', body: '## Before\n\nRead the spec.', deleted: false, signed: pageSigned }] }];
  }
  if (p === `/api/projects/demo/skills/${SKILL}`) {
    if (method === 'PATCH') {
      const change = JSON.parse(body ?? '{}');
      sent.push([method, p, change]);
      const { base: _base, ...fields } = change;
      return [200, { skill: { ...deepSkill, body: '## Before\n\nRead the spec.', ...fields, updated: '2026-10-30T11:00:00.000Z' } }];
    }
    return [200, { skill: { ...deepSkill, body: '## Before\n\nRead the **spec** first.\n\n## Levels\n\n- Non-negotiables' } }];
  }
  // Every finding of the reviews, for the Findings table; and the owner's triage of some at once.
  if (p === '/api/projects/demo/findings') return [200, { findings: allFindings }];
  if (p === '/api/projects/demo/findings/triage' && method === 'POST') {
    sent.push([method, p, JSON.parse(body ?? '{}')]);
    return [200, { findings: allFindings }];
  }
  if (/^\/api\/projects\/demo\/finding-links\/\d+$/.test(p) && method === 'DELETE') {
    sent.push([method, p, null]);
    return [200, { removed: Number(p.split('/').pop()) }];
  }
  const cr = /^\/api\/projects\/demo\/reviews\/(\d+)$/.exec(p);
  if (cr) return cr[1] === '1' ? [200, { review: { ...reviews[0], summary: 'One real problem, and a nit.', findings: reviewFindings } }] : [404, { error: 'review_not_found' }];
  // A new category of decisions, and the category a decision is put in (MI-93).
  if (p === '/api/projects/demo/adr-categories' && method === 'POST') {
    const asked = JSON.parse(body ?? '{}');
    sent.push([method, p, asked]);
    const category = { id: `5a000000-0000-4000-8000-0000000001${String(adrCategories.categories.length).padStart(2, '0')}`, name: asked.name, parent: asked.parent ?? null };
    adrCategories.categories.push(category);
    return [201, { category }];
  }
  const categorized = /^\/api\/projects\/demo\/adrs\/(\d+)\/category$/.exec(p);
  if (categorized && method === 'POST') {
    const asked = JSON.parse(body ?? '{}');
    sent.push([method, p, asked]);
    if (asked.category) adrCategories.placed[categorized[1]] = asked.category;
    else delete adrCategories.placed[categorized[1]];
    return [200, { adr: Number(categorized[1]), category: asked.category }];
  }
  // The owner confirms the agents' advice on several ADRs at once.
  if (p === '/api/projects/demo/adrs/confirm' && method === 'POST') {
    const asked = JSON.parse(body ?? '{}');
    sent.push([method, p, asked]);
    return [200, { confirmed: asked.adrs.map((a) => `ADR-${a.number}`), skipped: [] }];
  }
  // The owner's decision on an ADR (here, keeping it always in memory), read back after.
  const decision = /^\/api\/projects\/demo\/adrs\/(\d+)\/decision$/.exec(p);
  if (decision && method === 'POST') {
    const change = JSON.parse(body ?? '{}');
    sent.push([method, p, change]);
    adrChanges.set(Number(decision[1]), { ...change, advice: null, updated: '2026-10-31T09:00:00.000Z' });
    const found = adrs.find((a) => a.number === Number(decision[1]));
    return [200, { adr: { ...found, ...adrChanges.get(found.number), body: '## Decision\n\nDaily, at night.' } }];
  }
  // The owner sets an advice aside (MI-53): the decision as it was, without it.
  const aside = /^\/api\/projects\/demo\/adrs\/(\d+)\/advice$/.exec(p);
  if (aside && method === 'DELETE') {
    sent.push([method, p, null]);
    const found = adrs.find((a) => a.number === Number(aside[1]));
    return [200, { adr: { ...found, advice: null, body: '## Context\n\nOne database for everything.' } }];
  }
  const one = /^\/api\/projects\/demo\/adrs\/(\d+)(\/history)?$/.exec(p);
  // A decision's title and text changed on the page (MI-69): what is sent, and the decision as saved.
  if (one && !one[2] && method === 'PATCH') {
    const change = JSON.parse(body ?? '{}');
    sent.push([method, p, change]);
    const found = adrs.find((a) => a.number === Number(one[1]));
    // The entities it is about, alone (MI-87): its title and text stay.
    if (change.entities) {
      adrChanges.set(found.number, { ...adrChanges.get(found.number), entities: change.entities.map(about) });
      return [200, { adr: { ...found, ...adrChanges.get(found.number), body: '## Context\n\nOne database for everything.' } }];
    }
    return [200, { adr: { ...found, ...adrChanges.get(found.number), title: change.title, body: change.body, updated: '2026-11-10T10:00:00.000Z' } }];
  }
  if (one && one[2]) return [200, { revisions: [{ id: 3, at: '2026-10-26T12:00:00Z', by: 'Owner', via: 'page', title: 'Back up to GitHub daily', status: 'accepted', noCards: false, reason: '', body: '## Decision\n\nDaily, at night.', signed: pageSigned }] }];
  if (one) {
    const found = adrs.find((a) => a.number === Number(one[1]));
    return found ? [200, { adr: { ...found, ...adrChanges.get(found.number), body: '## Context\n\nOne database for everything.\n\n## Decision\n\nThe vault goes in Postgres.' } }] : [404, { error: 'adr_not_found' }];
  }
  const summarized = /^\/api\/projects\/demo\/(documents|adrs)\/([^/]+)\/summary$/.exec(p);
  if (summarized && method === 'POST') {
    sent.push([method, p, null]);
    // The ADR's comes out too long, as a model's can.
    if (summarized[1] === 'adrs') return [502, { error: 'summary_too_long', max: 3000 }];
    const doc = {
      id: SUMMARY,
      name: 'Runbook (summary)',
      folder: null,
      created: '2026-11-03T10:00:00Z',
      updated: '2026-11-03T10:00:00Z',
      size: 20,
      summaryOf: { kind: 'document', id: DOC, updated: '2026-10-22T00:00:00Z', model: 'deepseek-flash', at: '2026-11-03T10:00:00Z' },
    };
    if (summarized[1] === 'documents' && !summaryDocs.length) summaryDocs.push(doc);
    return [200, { document: doc }];
  }
  if (p === '/api/projects/demo/memory') {
    const key = new URL(url, 'https://mem-island.test').searchParams.get('card');
    sent.push([method, p, { card: key }]);
    return [200, { ...memoryView, card: key === 'DB-2' ? takingCard : null }];
  }
  // Every project the person sees (MI-52).
  if (p === '/api/search') {
    sent.push([method, p, { q: new URL(url, 'https://mem-island.test').searchParams.get('q') }]);
    const cardHit = { key: 'DB-1', title: 'Fix the invoice export', status: 'doing', marks: [[16, 22]] };
    const elsewhere = { id: 'x1', title: 'Exports', folder: 'Runbooks', marks: [[0, 6]] };
    return [
      200,
      {
        words: ['export'],
        projects: [
          { project: 'demo', name: 'Demo board', columns: project.columns, groups: { cards: { total: 1, items: [cardHit] } } },
          { project: 'other', name: 'Other board', columns: project.columns, groups: { documents: { total: 1, items: [elsewhere] } } },
        ],
      },
    ];
  }
  if (p === '/api/projects/demo/search') {
    sent.push([method, p, { q: new URL(url, 'https://mem-island.test').searchParams.get('q') }]);
    const cardHit = { key: 'DB-1', title: 'Fix the invoice export', status: 'doing', marks: [[16, 22]], snippet: { text: 'Round the totals before the export', marks: [[28, 34]] } };
    const docHit = { id: DOC, title: 'Runbook', marks: [], snippet: { text: '…deploy with wrangler, then export', marks: [[28, 34]] } };
    const findingHit = { key: 'CR-1 #2', review: 1, number: 2, title: 'The export rounds twice', severity: 'high', status: 'untriaged', marks: [[4, 10]] };
    // An entity found by one of its fields (MI-88): its own kind beside its name.
    const entityHit = { id: PARTNER, title: 'Trading partner', entityKind: 'Entity', line: 'Whom the companies trade with', marks: [], snippet: { text: 'Its orders go to the export desk', marks: [[21, 27]] } };
    return [
      200,
      { words: ['export'], groups: { cards: { total: 3, items: [cardHit] }, documents: { total: 1, items: [docHit] }, entities: { total: 1, items: [entityHit] }, findings: { total: 1, items: [findingHit] } } },
    ];
  }
  if (p.endsWith('/comments')) return [200, { comments: [{ id: 'c1', author: 'Owner', you: true, agent: true, via: 'mcp', at: '2026-10-26T10:00:00Z', body: 'Which **column** order?', signed: agentSigned }] }];
  if (p.endsWith('/links')) return [200, { links: [{ kind: 'commit', repo: 'a/b', ref: 'a'.repeat(40), title: 'fix: DB-1 the export', url: 'https://github.com/a/b/commit/a', author: 'm', branch: 'main', at: '2026-10-26T09:00:00Z' }] }];
  if (p === `/api/projects/demo/documents/${DOC}`) return [200, { document: { id: DOC, name: 'Runbook', body: '# Runbook\n\nDeploy with `wrangler`.\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n', created: '2026-10-20T00:00:00Z', updated: '2026-10-22T00:00:00Z', signed: tokenSigned } }];
  if (p === '/api/projects/demo/members') return [200, { members: [{ id: 'u1', email: 'owner@mem-island.test', name: 'Owner', role: 'owner', you: true }], invitations: [] }];
  // Through the GitHub App: the repositories of the person's installations, and one picked.
  if (p === '/api/github/repositories') {
    return [200, { accounts: [{ installation: 9001, account: 'acme', type: 'Organization', repos: [{ repo: 'a/b', private: false }, { repo: 'acme/site', private: true }] }] }];
  }
  if (p === '/api/projects/demo/repos' && method === 'POST') {
    const link = JSON.parse(body ?? '{}');
    sent.push([method, p, link]);
    return [201, { repo: { id: 'r2', repo: link.repo, via: 'app' } }];
  }
  if (p === '/api/projects/demo/repos') return [200, { repos: [{ id: 'r1', repo: 'a/b', linked: '2026-10-20T00:00:00Z', lastDelivery: null, lastEvent: '', hook: 'https://mem-island.test/api/github/r1' }] }];
  if (p === '/api/projects/demo/deleted') {
    return [200, { cards: [{ key: 'DB-9', title: 'Gone', status: 'todo', deleted: '2026-10-25T00:00:00Z' }], documents: [], entities: [{ id: 'a1b2c3d4-0000-4000-8000-00000000000d', name: 'Old thing', kind: 'Entity', deleted: '2026-11-20T00:00:00Z' }] }];
  }
  if (p === '/api/projects/demo/env') return [200, { env: null }];
  if (p === '/api/tokens' && method === 'POST') {
    sent.push([method, p, JSON.parse(body ?? '{}')]);
    return [201, { token: { id: 't3', name: JSON.parse(body).name, scope: 'write', projects: null, expires: null, token: `mi_${'a'.repeat(43)}` } }];
  }
  if (p === '/api/tokens') {
    return [
      200,
      {
        tokens: [
          { id: 't1', name: 'laptop', scope: 'read', projects: null, expires: null, lastUsed: null, workspace: { slug: 'main', name: 'Mem-Island' } },
          { id: 't2', name: 'demo-ci', scope: 'write', projects: [{ id: 'demo', name: 'Demo board' }], expires: '2099-01-01T00:00:00.000Z', lastUsed: null, workspace: { slug: 'main', name: 'Mem-Island' } },
        ],
      },
    ];
  }
  // A workspace's settings and billing (MI-34): its admin's.
  if (p === '/api/workspace' || p.startsWith('/api/workspace/')) {
    if (method !== 'GET') sent.push([method, p, JSON.parse(body ?? '{}')]);
    const invited = method === 'POST' ? [{ id: 'wi2', email: JSON.parse(body).email, role: 'member', created: '2026-11-08T13:00:00.000Z' }] : [];
    return [
      method === 'POST' ? 201 : 200,
      {
        workspace: {
          slug: 'main', name: 'Mem-Island', plan: 'team', status: 'trialing', trialEnds: new Date(Date.now() + 5.5 * 86_400_000).toISOString(),
          members: [
            { id: 'me', email: 'owner@mem-island.test', name: 'Owner', role: 'admin', seen: '2026-11-08T10:00:00.000Z' },
            { id: 'u2', email: 'ann@mem-island.test', name: '', role: 'member', seen: null },
          ],
          invitations: [{ id: 'wi1', email: 'bob@mem-island.test', role: 'member', created: '2026-11-07T10:00:00.000Z' }, ...invited],
          use: { projects: 4, people: 2, admins: 1, invited: 1 + invited.length, limits: { projects: null, people: null }, personal: { fits: false, over: [{ limit: 'projects', most: 3, has: 4 }] } },
        },
      },
    ];
  }
  if (p === '/api/billing') return [200, { billing: { plan: 'team', status: 'trialing', subscription: null, configured: false } }];
  if (p.startsWith('/api/billing/')) return [503, { error: 'billing_not_configured' }];
  // Cloudflare Access in front of the console (MI-42), until the test unlocks it.
  if (p.startsWith('/api/admin/') && fake.accessLocked) return [403, { error: 'access_required' }];
  if (p === '/api/admin/audit') return [200, { audit: [{ id: 2, at: '2026-11-08T12:00:00.000Z', email: 'owner@mem-island.test', action: 'PUT /api/admin/service', details: '{"signup":"open"}', address: '203.0.113.9' }] }];
  if (p.startsWith('/api/admin/users')) {
    return [200, { users: [{ id: 'u1', email: 'wes@acme.test', name: 'Wes', status: 'pending', isAdmin: false, created: '2026-11-07T09:00:00.000Z', seen: null, tenants: [], signIn: ['GitHub'] }] }];
  }
  if (p === '/api/admin/service') {
    const input = method === 'PUT' ? JSON.parse(body ?? '{}') : {};
    if (method === 'PUT') sent.push([method, p, input]);
    const announcement = input.announcement ? { text: input.announcement, level: input.level, at: '2026-11-08T13:00:00.000Z' } : null;
    return [200, { service: { signup: input.signup ?? 'invitation', announcement } }];
  }
  // The console grows (MI-43): its Overview, a workspace opened, the subscriptions, the plans.
  if (p === '/api/admin/overview') {
    return [
      200,
      {
        overview: {
          workspaces: [
            { plan: 'comp', status: 'active', count: 1 },
            { plan: 'team', status: 'trialing', count: 2 },
          ],
          trialsEnding: [{ slug: 'acme', name: 'Acme', trialEnds: '2026-11-12T00:00:00.000Z' }],
          accounts: { total: 9, new: 3, seen: 5, waiting: 1 },
          revenue: [{ currency: 'usd', monthly: 4500, subscriptions: 2 }],
          failedPayments: [{ at: '2026-11-07T08:00:00.000Z', slug: 'acme', name: 'Acme', status: 'past_due' }],
          ai: { jev: 12, embedding: 40 },
        },
      },
    ];
  }
  if (p === '/api/admin/tenants/acme' && method === 'GET') {
    return [
      200,
      {
        tenant: {
          slug: 'acme', name: 'Acme', plan: 'team', status: 'read_only', trialEnds: '2026-11-01T00:00:00.000Z', created: '2026-10-17T12:00:00.000Z', projects: 1, lastActive: null,
          members: [{ id: 'm1', email: 'ada@acme.test', name: 'Ada', role: 'admin', status: 'active', seen: '2026-11-06T10:00:00.000Z' }],
          invitations: [{ id: 'i1', email: 'new@acme.test', role: 'member', created: '2026-11-07T12:00:00.000Z' }],
          subscription: { customer: 'cus_A1', subscription: 'sub_A1', plan: 'team', interval: 'month', status: 'past_due', seats: 3, amount: 4500, currency: 'usd', periodEnd: '2026-12-01T00:00:00.000Z', updated: '2026-11-07T08:00:00.000Z' },
          payments: [{ id: 'evt_1', type: 'invoice.payment_failed', at: '2026-11-07T08:00:00.000Z' }],
        },
      },
    ];
  }
  if (p === '/api/admin/subscriptions') {
    return [
      200,
      {
        subscriptions: [{ slug: 'acme', name: 'Acme', customer: 'cus_A1', subscription: 'sub_A1', plan: 'team', interval: 'month', status: 'past_due', seats: 3, amount: 4500, currency: 'usd', periodEnd: '2026-12-01T00:00:00.000Z', updated: '2026-11-07T08:00:00.000Z' }],
        events: [{ id: 'evt_1', type: 'invoice.payment_failed', at: '2026-11-07T08:00:00.000Z', slug: 'acme', name: 'Acme' }],
      },
    ];
  }
  if (p === '/api/admin/plans') {
    return [
      200,
      {
        plans: { personal: { projects: 3, people: 3 }, team: { projects: null, people: null }, comp: { projects: null, people: null } },
        prices: [
          { plan: 'personal', interval: 'month', id: 'price_pm', amount: 1200, currency: 'usd' },
          { plan: 'personal', interval: 'year', id: 'price_py', amount: 12000, currency: 'usd' },
          { plan: 'team', interval: 'month', id: 'price_tm', amount: 1500, currency: 'usd' },
          { plan: 'team', interval: 'year', id: null },
        ],
      },
    ];
  }
  if (p === '/api/admin/tenants') {
    return [
      200,
      {
        tenants: [
          { slug: 'main', name: 'Mem-Island', plan: 'comp', status: 'active', trialEnds: null, created: '2026-10-26T12:00:00.000Z', members: 2, projects: 3, lastActive: '2026-11-07T22:00:00.000Z', ai: { jev: 12, embedding: 40 } },
          { slug: 'acme', name: 'Acme', plan: 'team', status: 'read_only', trialEnds: '2026-11-01T00:00:00.000Z', created: '2026-10-17T12:00:00.000Z', members: 4, projects: 1, lastActive: null, ai: {} },
        ],
      },
    ];
  }
  if (p.startsWith('/api/admin/tenants/') && method === 'PATCH') {
    sent.push([method, p, JSON.parse(body ?? '{}')]);
    return [200, { tenant: { slug: 'acme', name: 'Acme', plan: 'team', status: 'active', trialEnds: null } }];
  }
  if (p === '/api/admin/invitations') return [200, { invitations: [{ id: 'i1', email: 'new@acme.test', role: 'member', tenant: 'acme', workspace: 'Acme', created: '2026-11-07T12:00:00.000Z' }] }];
  // The console's emails (MI-44): each with its default, the digest turned off.
  if (p === '/api/admin/emails') {
    const emails = EMAILS.map((e) => ({ ...e, optional: Boolean(e.optional), auth: Boolean(e.auth), default: { subject: e.subject, body: e.body }, enabled: e.kind !== 'digest', edited: false }));
    return [200, { emails }];
  }
  if (p.startsWith('/api/admin/emails/') && method === 'PUT') {
    const input = JSON.parse(body ?? '{}');
    sent.push([method, p, input]);
    return [200, { email: { kind: p.split('/').pop(), ...input, edited: true } }];
  }
  if (p.startsWith('/api/admin/emails/') && p.endsWith('/test')) {
    sent.push([method, p, JSON.parse(body ?? '{}')]);
    return [200, { sent: 'owner@mem-island.test' }];
  }
  if (p.startsWith('/api/admin/email-log')) {
    return [200, { log: [{ id: 1, kind: 'invitation', to: 'new@acme.test', at: '2026-11-08T10:00:00.000Z', status: 'failed', error: 'E_RECIPIENT_SUPPRESSED', workspace: 'Acme' }] }];
  }
  return [404, { error: 'not_found' }];
}

describe('the page (web/)', { skip: !deps && 'vite and jsdom are not installed (npm install)' }, () => {
  let server;
  let page;
  let dom;

  const text = () => dom.window.document.body.textContent;
  /** Waits until the page holds `wanted` (a string, or a test of the document). */
  async function until(wanted, what = wanted) {
    const ok = typeof wanted === 'function' ? wanted : () => text().includes(wanted);
    for (let i = 0; i < 200; i += 1) {
      if (ok(dom.window.document)) return;
      await page.step(() => new Promise((resolve) => setTimeout(resolve, 20)));
    }
    assert.fail(`the page never showed ${what}: ${text().slice(0, 300)}`);
  }
  const go = (hash) => page.step(() => (dom.window.location.hash = hash));
  // The sidebar's two tabs (MI-94), Menu and Files: the one that shows, and a click on one. The tests
  // share one page, so each asks for the tab it reads.
  const sidebarTabs = () => [...dom.window.document.querySelectorAll('.kb-side-tabs [role="tab"]')];
  const sidebarShows = () => sidebarTabs().find((t) => t.hasAttribute('data-active'))?.querySelector('.mantine-Tabs-tabLabel').textContent;
  const sidebarTab = async (name) => {
    await until(() => sidebarTabs().length === 2, 'the sidebar’s tabs');
    await page.step(() => sidebarTabs().find((t) => t.querySelector('.mantine-Tabs-tabLabel').textContent === name).click());
    await until(() => sidebarShows() === name, `the sidebar’s ${name}`);
  };
  // The screen's width, as matchMedia says it: a phone's or not.
  const screen = {
    narrow: false,
    heard: new Set(),
    phone(narrow) {
      screen.narrow = narrow;
      for (const [query, heard] of screen.heard) heard({ matches: query.matches, media: query.media });
    },
  };

  before(async () => {
    dom = new deps.jsdom.JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'https://mem-island.test/', pretendToBeVisual: true });
    const w = dom.window;
    // What a browser has and jsdom does not, for Mantine and ProseMirror.
    // A screen wider than a phone: the grids' wide columns show (web/grid.jsx).
    // `screen.phone(true)` makes it a phone's, and tells who listens (MI-81).
    w.matchMedia = (media) => {
      const wide = !media || /^\(min-width/.test(media);
      const query = {
        media,
        get matches() {
          // No query at all matches every screen: a grid's column that is not `wide` stays on a phone.
          return !media || wide !== screen.narrow;
        },
        addListener() {},
        removeListener() {},
        addEventListener: (_, heard) => screen.heard.add([query, heard]),
        removeEventListener: (_, heard) => screen.heard.forEach((pair) => pair[1] === heard && screen.heard.delete(pair)),
      };
      return query;
    };
    w.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
    w.HTMLElement.prototype.scrollIntoView = () => {};
    const rect = () => ({ x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() {} });
    w.Range.prototype.getBoundingClientRect = rect;
    w.Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] });
    w.document.elementFromPoint = () => null;
    // Mantine's textareas grow with their text, and listen for the fonts to load.
    w.document.fonts = { addEventListener() {}, removeEventListener() {}, ready: Promise.resolve() };
    for (const name of Object.getOwnPropertyNames(w)) {
      if (name in globalThis || name.startsWith('_')) continue;
      try {
        globalThis[name] = w[name];
      } catch {
        // Not settable here: fine.
      }
    }
    // jsdom's own AbortController too: its addEventListener takes no other's signal (Mantine's drag hook passes one).
    for (const name of ['window', 'document', 'navigator', 'location', 'history', 'localStorage', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame', 'Event', 'KeyboardEvent', 'MouseEvent', 'CustomEvent', 'AbortController', 'AbortSignal']) {
      Object.defineProperty(globalThis, name, { value: w[name], configurable: true, writable: true });
    }
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    globalThis.fetch = async (url, init = {}) => {
      const method = init.method ?? 'GET';
      const [status, body] = answer(String(url), method, init.body);
      // The server answers at once; a slow network brings it later.
      await held.get(`${method} ${new URL(String(url), 'https://mem-island.test').pathname}`);
      return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    };
    server = await deps.vite.createServer({
      configFile: path.join(ROOT, 'vite.config.mjs'),
      server: { middlewareMode: true, hmr: false, watch: null },
      appType: 'custom',
      logLevel: 'error',
    });
    page = await server.ssrLoadModule(path.join(ROOT, 'test', 'page.smoke.jsx'));
    const { legacy } = page;
    legacy.cloud.on = true;
    Object.assign(legacy.state, { loading: false, account: 'Owner', projects: (await (await fetch('/api/projects')).json()).projects, projectId: 'demo' });
    await legacy.reloadProject();
    await legacy.refreshInbox();
    await page.mount();
  });
  after(async () => {
    await server?.close();
    dom?.window.close();
  });

  test('the board, with its cards, their comments, commits and holds', async () => {
    await until('Fix the invoice export');
    assert.ok(text().includes('In progress'));
    assert.equal(sidebarShows(), 'Menu', 'a fresh load of a page that is not a document shows the sidebar’s Menu (MI-94)');
    assert.ok(dom.window.document.querySelector('[data-key="DB-1"] .kb-card-claim'), 'the hold shows on the card');
    // An empty column says how cards come to it, and who moves them (MI-102).
    assert.ok(
      [...dom.window.document.querySelectorAll('.kb-list-empty')].some((e) => e.textContent.startsWith('When an agent needs you, its card waits here')),
      'Waiting, empty, says what it is for',
    );
    assert.deepEqual(page.errors, []);
  });

  test('a card dropped in another column, and the board still follows changes live', async () => {
    const doc = dom.window.document;
    await go('#demo');
    await until((d) => d.querySelector('[data-key="DB-2"]'), 'DB-2 on the board');
    const dragEvent = (type) => {
      const e = new dom.window.Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(e, 'dataTransfer', { value: { setData() {}, effectAllowed: '', dropEffect: '' } });
      return e;
    };
    const waiting = [...doc.querySelectorAll('.kb-column')].find((c) => c.querySelector('.kb-column-name')?.textContent === 'Waiting');
    // What it sends goes when it ends: the card's dialog, next, reads DB-2's first change.
    const mark = sent.length;
    await page.step(() => doc.querySelector('[data-key="DB-2"]').dispatchEvent(dragEvent('dragstart')));
    // A change comes while it is dragged: its reload waits for the drag to end.
    await page.step(() => page.legacy.reloadProject());
    await page.step(() => waiting.dispatchEvent(dragEvent('dragover')));
    await page.step(() => waiting.dispatchEvent(dragEvent('drop')));
    // No dragend: the card's element left To do, and the browser sends none to an element no longer in the page.
    await until(() => sent.some(([method, path, change]) => method === 'PATCH' && path.endsWith('/cards/DB-2') && change.status === 'waiting'), 'the move');
    await until(() => page.legacy.drag.key === null, 'the drag ended by the drop');
    // The next change shows, as the events stream would have it reload.
    const before = cards[2].title;
    try {
      cards[2].title = 'Set up the backup, changed elsewhere';
      await page.step(() => page.legacy.reloadProject());
      await until('Set up the backup, changed elsewhere');
    } finally {
      cards[2].title = before;
      await page.step(() => page.legacy.reloadProject());
      sent.splice(mark);
    }
    assert.deepEqual(page.errors, []);
  });

  test('a group’s cards sit together in a column, start folded, and move as one (MI-66, MI-99)', async () => {
    const doc = dom.window.document;
    const dragEvent = (type) => {
      const e = new dom.window.Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(e, 'dataTransfer', { value: { setData() {}, effectAllowed: '', dropEffect: '' } });
      return e;
    };
    const column = (name) => [...doc.querySelectorAll('.kb-column')].find((c) => c.querySelector('.kb-column-name')?.textContent === name);
    const block = (name, group) => column(name)?.querySelector(`.kb-group[data-group="${group}"]`);
    const layout = (name) => [...column(name).querySelector('.kb-list').children].map((el) => el.dataset.group ?? el.dataset.key).filter(Boolean);
    const patched = (key) => sent.filter(([m, path]) => m === 'PATCH' && path.endsWith(`/cards/${key}`)).map(([, , change]) => change);
    const mark = sent.length;
    cards.push(
      card(40, 'Price the plans', 'todo', { group: 'Billing', order: 1500 }),
      card(41, 'Unrelated', 'todo', { order: 1600 }),
      // An agent moved it to the bottom: it shows with its group all the same.
      card(42, 'Send the invoice', 'todo', { group: 'Billing', order: 99000 }),
      card(43, 'Alone in its group', 'todo', { group: 'Docs', order: 1700 }),
      card(44, 'Sort the inbox', 'proposed', { group: 'Mail', order: 1000 }),
      card(45, 'Answer by email', 'proposed', { group: 'Mail', order: 2000 }),
    );
    project.columns.unshift({ id: 'proposed', label: 'Proposed', note: 'What agents proposed', standard: true });
    try {
      await page.step(() => page.legacy.reloadProject());
      await go('#demo');
      await until(() => block('To do', 'Billing'), 'the group in To do');
      // At its first card's place, folded at first (MI-99); a group of one is a card alone, its group under its title.
      assert.deepEqual(layout('To do'), ['Billing', 'DB-41', 'DB-43', 'DB-2']);
      assert.ok(!doc.querySelector('[data-key="DB-40"]'), 'folded at first');
      assert.equal(block('To do', 'Billing').querySelector('.kb-group-toggle').getAttribute('aria-expanded'), 'false');
      // Opened, its cards together, kept for the project in this browser.
      await page.step(() => block('To do', 'Billing').querySelector('.kb-group-toggle').click());
      await until(() => doc.querySelector('[data-key="DB-40"]'), 'opened');
      assert.deepEqual(JSON.parse(dom.window.localStorage.getItem('mem-island.prefs')).opened.demo, ['todo\nBilling']);
      assert.deepEqual([...block('To do', 'Billing').querySelectorAll('[data-key]')].map((c) => c.dataset.key), ['DB-40', 'DB-42']);
      assert.match(block('To do', 'Billing').querySelector('.kb-group-head').textContent, /Billing\s*2/);
      assert.ok(!block('To do', 'Billing').querySelector('.kb-card-group'), 'its cards do not repeat the group');
      assert.equal(doc.querySelector('[data-key="DB-43"] .kb-card-group')?.textContent, 'Docs');
      // Each group in its own tint (MI-79), by the order the project's groups first appeared:
      // Billing (DB-40), Docs (DB-43), Mail (DB-44); a card alone of its group says it too.
      assert.equal(block('To do', 'Billing').dataset.tint, '0');
      assert.equal(doc.querySelector('[data-key="DB-43"] .kb-card-group').dataset.tint, '1');
      assert.equal(block('Proposed', 'Mail').dataset.tint, '2');
      assert.equal(doc.querySelector('[data-key="DB-41"]').closest('[data-tint]'), null, 'none without a group');
      // The same in every column: one of Billing's cards in Waiting, each alone of its group there.
      const moved = cards.find((c) => c.key === 'DB-42');
      moved.status = 'waiting';
      await page.step(() => page.legacy.reloadProject());
      await until(() => column('Waiting').querySelector('[data-key="DB-42"]'), 'DB-42 in Waiting');
      assert.deepEqual(['DB-40', 'DB-42'].map((key) => doc.querySelector(`[data-key="${key}"] .kb-card-group`).dataset.tint), ['0', '0']);
      moved.status = 'todo';
      await page.step(() => page.legacy.reloadProject());
      await until(() => block('To do', 'Billing'), 'the group together again');
      // Folded again, and shown again by Show on the board, kept for the project in this browser.
      await page.step(() => block('To do', 'Billing').querySelector('.kb-group-toggle').click());
      await until(() => !doc.querySelector('[data-key="DB-40"]'), 'folded');
      assert.equal(JSON.parse(dom.window.localStorage.getItem('mem-island.prefs')).opened?.demo, undefined);
      await page.step(() => page.legacy.showOnBoard('DB-40'));
      await until(() => doc.querySelector('[data-key="DB-40"]'), 'shown again');
      assert.deepEqual(JSON.parse(dom.window.localStorage.getItem('mem-island.prefs')).opened.demo, ['todo\nBilling']);
      // Its head dragged to Waiting: its cards go there, in their order.
      await page.step(() => block('To do', 'Billing').querySelector('.kb-group-head').dispatchEvent(dragEvent('dragstart')));
      await page.step(() => column('Waiting').dispatchEvent(dragEvent('dragover')));
      await page.step(() => column('Waiting').dispatchEvent(dragEvent('drop')));
      await until(() => patched('DB-42').length, 'the group moved');
      assert.deepEqual(patched('DB-40'), [{ status: 'waiting', order: 1000 }]);
      assert.deepEqual(patched('DB-42'), [{ status: 'waiting', order: 2000 }]);
      await until(() => page.legacy.drag.key === null && page.legacy.drag.group === null, 'the drag ended');
      await until(() => block('Waiting', 'Billing'), 'the group in Waiting');
      // A card dropped at To do's end: the group's card at the bottom comes back beside its first.
      await page.step(() => page.legacy.reloadProject());
      sent.splice(mark);
      await until(() => block('To do', 'Billing'), 'the group back in To do');
      await page.step(() => doc.querySelector('[data-key="DB-41"]').dispatchEvent(dragEvent('dragstart')));
      await page.step(() => column('To do').dispatchEvent(dragEvent('dragover')));
      await page.step(() => column('To do').dispatchEvent(dragEvent('drop')));
      await until(() => patched('DB-41').length, 'the card moved');
      assert.deepEqual(patched('DB-41'), [{ status: 'todo', order: 3000 }]);
      assert.deepEqual(patched('DB-42'), [{ order: 1600 }]);
      await until(() => page.legacy.drag.key === null, 'that drag ended');
      // In Proposed, its menu accepts them all, or sets them all aside.
      await page.step(() => page.legacy.reloadProject());
      sent.splice(mark);
      await until(() => block('Proposed', 'Mail'), 'the group in Proposed');
      const menu = async (name) => {
        await page.step(() => block('Proposed', 'Mail').querySelector('[aria-label="Mail: what to do with its cards"]').click());
        await until((d) => [...d.querySelectorAll('.mantine-Menu-item')].some((i) => i.textContent === name), name);
        assert.ok(text().includes('Move its 2 cards to'));
        await page.step(() => [...doc.querySelectorAll('.mantine-Menu-item')].find((i) => i.textContent === name).click());
      };
      await menu('Accept all');
      await until(() => patched('DB-44').length && patched('DB-45').length, 'both accepted');
      assert.deepEqual([...patched('DB-44'), ...patched('DB-45')], [{ status: 'todo' }, { status: 'todo' }]);
      await page.step(() => page.legacy.reloadProject());
      await until(() => block('Proposed', 'Mail'), 'the group in Proposed again');
      await menu('Set aside all');
      await until(() => ['DB-44', 'DB-45'].every((key) => sent.some(([m, path]) => m === 'DELETE' && path.endsWith(`/cards/${key}`))), 'both set aside');
      await until(() => !block('Proposed', 'Mail'), 'gone from the board');
      assert.deepEqual(page.errors, []);
    } finally {
      cards.splice(cards.findIndex((c) => c.key === 'DB-40'), 6);
      project.columns.shift();
      await page.step(() => page.legacy.reloadProject());
      sent.splice(mark);
    }
  });

  /**
   * The events stream of a signed-in page, against a fake /api/events (MI-39): `streams` counts the
   * streams opened and ended, `reloads` the times the page read its projects again. `restore` puts
   * the page back as it was.
   */
  function fakeEvents() {
    const { legacy } = page;
    const fetchBefore = globalThis.fetch;
    const sessionBefore = legacy.cloud.session;
    const tokenBefore = [legacy.cloud.token, legacy.cloud.expires];
    const streams = { opened: 0, ended: 0 };
    const counts = { streams, reloads: 0 };
    globalThis.fetch = async (url, init = {}) => {
      const path = new URL(String(url), 'https://mem-island.test').pathname;
      if (path !== '/api/events') {
        if (path === '/api/projects') counts.reloads += 1;
        return fetchBefore(url, init);
      }
      streams.opened += 1;
      const body = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(': connected\n\n'));
          init.signal.addEventListener('abort', () => {
            streams.ended += 1;
            controller.error(new dom.window.DOMException('aborted', 'AbortError'));
          });
        },
      });
      return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } });
    };
    Object.assign(legacy.cloud, { session: sessionBefore ?? { user: { name: 'Owner' } }, token: 't', expires: Date.now() + 3_600_000 });
    counts.restore = () => {
      globalThis.fetch = fetchBefore;
      Object.assign(legacy.cloud, { session: sessionBefore, token: tokenBefore[0], expires: tokenBefore[1] });
    };
    return counts;
  }

  test('a move to Waiting asks whom the card waits on, and the board and its dialog say it (ADR-4, MI-72)', async () => {
    const doc = dom.window.document;
    const dragEvent = (type) => {
      const e = new dom.window.Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(e, 'dataTransfer', { value: { setData() {}, effectAllowed: '', dropEffect: '' } });
      return e;
    };
    const column = (name) => [...doc.querySelectorAll('.kb-column')].find((c) => c.querySelector('.kb-column-name')?.textContent === name);
    const button = (label) => [...doc.querySelectorAll('.mantine-Modal-content button')].find((b) => b.textContent === label);
    const patched = (key) => sent.filter(([m, path]) => m === 'PATCH' && path.endsWith(`/cards/${key}`)).map(([, , change]) => change);
    const mark = sent.length;
    cards.push(card(50, 'Ask the registrar', 'todo', { order: 5000 }), card(51, 'Pay the domain', 'todo', { order: 6000 }));
    project.members = 2;
    try {
      await page.step(() => page.legacy.refreshProjects());
      await page.step(() => page.legacy.reloadProject());
      await go('#demo');
      await until(() => doc.querySelector('[data-key="DB-50"]'), 'the card');
      // Dropped on Waiting, it asks whom: nobody in particular unless a member is picked.
      await page.step(() => doc.querySelector('[data-key="DB-50"]').dispatchEvent(dragEvent('dragstart')));
      await page.step(() => column('Waiting').dispatchEvent(dragEvent('dragover')));
      await page.step(() => column('Waiting').dispatchEvent(dragEvent('drop')));
      await until(() => button('Move to Waiting') && !button('Move to Waiting').disabled, 'the question, with the members');
      assert.equal(patched('DB-50').length, 0, 'nothing moves before the answer');
      const input = [...doc.querySelectorAll('.mantine-Modal-content label')].find((l) => l.textContent === 'Waiting on')?.control;
      assert.equal(input.value, 'Nobody in particular: every member who may write');
      await page.step(() => input.click());
      await until(() => [...doc.querySelectorAll('[role="option"]')].some((o) => o.textContent === 'Owner (you)'), 'the members');
      await page.step(() => [...doc.querySelectorAll('[role="option"]')].find((o) => o.textContent === 'Owner (you)').click());
      await page.step(() => button('Move to Waiting').click());
      await until(() => patched('DB-50').length === 1, 'the move');
      assert.deepEqual(patched('DB-50'), [{ status: 'waiting', order: 1000, waitingOn: 'u1' }]);
      await until(() => doc.querySelector('[data-key="DB-50"] .kb-card-waiting')?.textContent === 'Waiting on Owner', 'the board says whom');
      // Called off, nothing moves.
      await page.step(() => doc.querySelector('[data-key="DB-51"]').dispatchEvent(dragEvent('dragstart')));
      await page.step(() => column('Waiting').dispatchEvent(dragEvent('dragover')));
      await page.step(() => column('Waiting').dispatchEvent(dragEvent('drop')));
      await until(() => button('Cancel'), 'the question');
      await page.step(() => button('Cancel').click());
      await page.step(() => page.legacy.drag.key === null || page.legacy.render());
      assert.equal(patched('DB-51').length, 0);
      // The card's dialog says it, and its ⋮ menu changes it.
      await go('#demo/cards/DB-50');
      await until(() => doc.querySelector('.mantine-Modal-content .kb-card-waiting')?.textContent === 'Waiting on Owner', 'the dialog says whom');
      await page.step(() => doc.querySelector('.mantine-Modal-content [aria-label="More"]').click());
      await until(() => [...doc.querySelectorAll('[role="menuitem"]')].some((m) => m.textContent === 'Waiting on…'), 'the menu');
      await page.step(() => [...doc.querySelectorAll('[role="menuitem"]')].find((m) => m.textContent === 'Waiting on…').click());
      await until(() => button('Save') && !button('Save').disabled, 'the question again');
      const again = [...doc.querySelectorAll('.mantine-Modal-content label')].find((l) => l.textContent === 'Waiting on')?.control;
      assert.equal(again.value, 'Owner (you)', 'it starts from whom it waits on');
      await page.step(() => again.click());
      await page.step(() => [...doc.querySelectorAll('[role="option"]')].find((o) => o.textContent.startsWith('Nobody')).click());
      await page.step(() => button('Save').click());
      await until(() => patched('DB-50').length === 2, 'the change');
      assert.deepEqual(patched('DB-50')[1], { waitingOn: '' });
      await until(() => !doc.querySelector('.mantine-Modal-content .kb-card-waiting'), 'it waits on nobody now');
      assert.deepEqual(page.errors, []);
    } finally {
      cards.splice(cards.findIndex((c) => c.key === 'DB-50'), 2);
      project.members = 1;
      await page.step(() => page.legacy.refreshProjects());
      await go('#demo');
      await page.step(() => page.legacy.reloadProject());
      sent.splice(mark);
    }
  });

  test('Concerns me shows the cards that concern the user, and a card that mentions them is seen once opened (ADR-4, MI-73)', async () => {
    const doc = dom.window.document;
    const mark = sent.length;
    cards.push(card(52, 'Mentions me', 'todo', { order: 7000, concernsYou: true, mentionsYou: true }), card(53, 'Waits on me', 'waiting', { order: 7000, concernsYou: true }));
    try {
      await page.step(() => page.legacy.reloadProject());
      await go('#demo');
      const chip = () => [...doc.querySelectorAll('.kb-toolbar label')].find((l) => l.textContent.startsWith('Concerns me'));
      await until(() => chip(), 'the filter');
      assert.equal(chip().textContent, 'Concerns me 2');
      const shown = () => [...doc.querySelectorAll('.kb-board [data-key]')].map((el) => el.dataset.key).sort();
      assert.ok(shown().length > 2);
      await page.step(() => chip().click());
      await until(() => shown().join() === 'DB-52,DB-53', 'only what concerns me');
      await page.step(() => chip().click());
      await until(() => shown().length > 2, 'everything again');
      // Opened, the card that mentions the user is seen.
      await go('#demo/cards/DB-52');
      await until(() => sent.some(([m, path]) => m === 'POST' && path === '/api/projects/demo/cards/DB-52/seen'), 'seen');
      await go('#demo/cards/DB-53');
      assert.equal(sent.filter(([, path]) => path.endsWith('/seen')).length, 1, 'only a card that mentions the user');
      assert.deepEqual(page.errors, []);
    } finally {
      cards.splice(cards.findIndex((c) => c.key === 'DB-52'), 2);
      await go('#demo');
      await page.step(() => page.legacy.reloadProject());
      sent.splice(mark);
    }
  });

  test('a hidden tab holds no events stream, and reads what changed once it is seen (MI-39)', async () => {
    const { legacy } = page;
    const doc = dom.window.document;
    let hidden = false;
    Object.defineProperty(doc, 'hidden', { get: () => hidden, configurable: true });
    const turn = (to) => page.step(() => {
      hidden = to;
      doc.dispatchEvent(new dom.window.Event('visibilitychange'));
    });
    const fake = fakeEvents();
    const { streams } = fake;
    // Long enough that a glance (below) never reaches it, however slow the machine that runs the test.
    const following = legacy.followCloudEvents({ hiddenMs: 600 });
    const wait = (ms) => page.step(() => new Promise((resolve) => setTimeout(resolve, ms)));
    try {
      await until(() => streams.opened === 1, 'the stream opened');
      // A glance at another tab keeps it.
      await turn(true);
      await wait(30);
      await turn(false);
      await wait(700);
      assert.deepEqual(streams, { opened: 1, ended: 0 });
      // Hidden for longer, it ends, and none opens while the tab is out of sight.
      await turn(true);
      await until(() => streams.ended === 1, 'the stream ended');
      await wait(150);
      assert.equal(streams.opened, 1, 'no stream while hidden');
      // Seen again: a stream opens, and the page reads what changed meanwhile.
      const before = fake.reloads;
      await turn(false);
      await until(() => streams.opened === 2, 'the stream opened again');
      await until(() => fake.reloads > before, 'what changed read again');
    } finally {
      legacy.cloud.events.abort();
      await following;
      fake.restore();
      delete doc.hidden;
    }
    assert.deepEqual(page.errors, []);
  });

  test('a window long without focus holds no events stream, and opens it again on focus (MI-39)', async () => {
    const { legacy } = page;
    const doc = dom.window.document;
    // A window behind others, or on a locked screen: in sight for the browser, without focus.
    let focused = true;
    doc.hasFocus = () => focused;
    let hidden = false;
    Object.defineProperty(doc, 'hidden', { get: () => hidden, configurable: true });
    const focus = (to) => page.step(() => {
      focused = to;
      dom.window.dispatchEvent(new dom.window.FocusEvent(to ? 'focus' : 'blur'));
    });
    const turn = (to) => page.step(() => {
      hidden = to;
      doc.dispatchEvent(new dom.window.Event('visibilitychange'));
    });
    const fake = fakeEvents();
    const { streams } = fake;
    const following = legacy.followCloudEvents({ hiddenMs: 60_000, unfocusedMs: 600 });
    const wait = (ms) => page.step(() => new Promise((resolve) => setTimeout(resolve, ms)));
    try {
      await until(() => streams.opened === 1, 'the stream opened');
      // A moment in another window keeps it.
      await focus(false);
      await wait(30);
      await focus(true);
      await wait(700);
      assert.deepEqual(streams, { opened: 1, ended: 0 });
      // Without focus for longer, it ends, though the tab is in sight.
      await focus(false);
      await until(() => streams.ended === 1, 'the stream ended');
      await wait(150);
      assert.equal(streams.opened, 1, 'no stream without focus');
      // Another tab and back, still without focus: none opens.
      await turn(true);
      await turn(false);
      await wait(150);
      assert.equal(streams.opened, 1, 'a glance opens none');
      // Focus: a stream opens, and the page reads what changed meanwhile.
      const before = fake.reloads;
      await focus(true);
      await until(() => streams.opened === 2, 'the stream opened again');
      await until(() => fake.reloads > before, 'what changed read again');
    } finally {
      legacy.cloud.events.abort();
      await following;
      fake.restore();
      delete doc.hasFocus;
      delete doc.hidden;
    }
    assert.deepEqual(page.errors, []);
  });

  test('a card dropped in another column stays there while its move is saved', async () => {
    const doc = dom.window.document;
    await go('#demo');
    await until((d) => d.querySelector('[data-key="DB-2"]'), 'DB-2 on the board');
    const dragEvent = (type) => {
      const e = new dom.window.Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(e, 'dataTransfer', { value: { setData() {}, effectAllowed: '', dropEffect: '' } });
      return e;
    };
    const column = (key) => doc.querySelector(`[data-key="${key}"]`)?.closest('.kb-column')?.querySelector('.kb-column-name')?.textContent;
    const settle = () => page.step(() => new Promise((resolve) => setTimeout(resolve, 60)));
    const waiting = [...doc.querySelectorAll('.kb-column')].find((c) => c.querySelector('.kb-column-name')?.textContent === 'Waiting');
    const db2 = cards.find((c) => c.key === 'DB-2');
    const mark = sent.length;
    assert.equal(column('DB-2'), 'To do');
    try {
      // A reload is on its way when the drag starts: it brings the board from before the move.
      const reloaded = hold('GET /api/projects/demo');
      const early = page.legacy.reloadProject();
      await settle();
      await page.step(() => doc.querySelector('[data-key="DB-2"]').dispatchEvent(dragEvent('dragstart')));
      const saved = hold('PATCH /api/projects/demo/cards/DB-2');
      await page.step(() => waiting.dispatchEvent(dragEvent('dragover')));
      await page.step(() => waiting.dispatchEvent(dragEvent('drop')));
      await until(() => column('DB-2') === 'Waiting', 'DB-2 dropped in Waiting');
      // It lands while the move is saved.
      reloaded();
      await page.step(() => early);
      await settle();
      assert.equal(column('DB-2'), 'Waiting', 'a reload from before the drag leaves the card where it was dropped');
      // A change elsewhere, as the events stream would have the page reload, while the server has not saved yet.
      await page.step(() => page.legacy.reloadProject());
      await settle();
      assert.equal(column('DB-2'), 'Waiting', 'a reload while the move is saved waits for it');
      // Saved: the server has the move, and the reloads held back go through.
      db2.status = 'waiting';
      saved();
      await until(() => page.legacy.drag.key === null, 'the drag ended by the save');
      await settle();
      assert.equal(column('DB-2'), 'Waiting');
    } finally {
      held.clear();
      db2.status = 'todo';
      await page.step(() => page.legacy.reloadProject());
      sent.splice(mark);
    }
    assert.deepEqual(page.errors, []);
  });

  test('a card’s dialog, its thread and its commits', async () => {
    await page.step(() => page.legacy.openCard('DB-1'));
    await until('Which column order?');
    await until('fix: DB-1 the export');
    assert.ok(text().includes('An agent is on it: board-ui'));
    assert.ok(text().includes('Worked on by codex · some-model'));
    // Who changed it last, and how: the board's part, then the agent's word.
    assert.ok(dom.window.document.querySelector('[aria-label="Comment: who and how"]'), 'a comment is signed');
    await page.step(() => dom.window.document.querySelector('[aria-label="Last change: who and how"]').click());
    await until('As the agent says');
    // Its days are there too, above who changed it (MI-67).
    assert.deepEqual([...dom.window.document.querySelectorAll('.kb-sig-days dt')].map((d) => d.textContent), ['Created', 'Started']);
    for (const wanted of ['Known to the board', 'Owner · owner@mem-island.test', 'An agent, through MCP', 'Claude Code, signed in through OAuth', 'claude.ai', 'claude-code 2.1.0', 'some-model', 'db-1-export', 'open it', 'Its own word: the board cannot check it.']) {
      assert.ok(text().includes(wanted), `the signature shows ${wanted}`);
    }
    assert.ok(dom.window.document.querySelector('a[href="https://github.com/a/b/commit/abcdef1234567"]'), 'the commit links to GitHub');
    assert.ok(dom.window.document.querySelector('a[href="https://claude.ai/code/session_x"]'), 'and the session to itself');
    assert.ok(text().includes('Waiting on it: DB-2'), 'the cards that wait on it');
    // A card that waits on another: on the board and in its dialog.
    await page.step(() => page.legacy.closeDialog());
    assert.equal(dom.window.document.querySelector('.kb-card-blocked')?.getAttribute('title'), 'Waits on DB-1');
    assert.ok(dom.window.document.querySelector('[title="Repeats every 2 weeks"]'), 'a repeating card');
    assert.equal(dom.window.document.querySelector('.kb-card-criteria')?.textContent, '1/2', 'how much of what done means is ticked');
    assert.ok([...dom.window.document.querySelectorAll('.mantine-Badge-root[title="Late"]')].some((b) => b.textContent === '02/01/2020'), 'and a late one');
    await page.step(() => page.legacy.openCard('DB-2'));
    await until('Waits on');
    assert.ok(text().includes('Late: was due 02/01/2020 · repeats every 2 weeks'));
    assert.ok(text().includes('Checklist · 1/2'));
    assert.ok(dom.window.document.querySelector('.kb-card-criteria-list [title="An agent ticked it"]'), 'and which an agent ticked');
    assert.equal(dom.window.document.querySelector('input[type="checkbox"][aria-label="Has a picture"]')?.checked, false);
    const doc = dom.window.document;
    assert.ok(!doc.querySelector('[aria-label="It waits on another card"]'), 'the dialog shows what it waits on, the menu changes it');
    assert.ok(![...doc.querySelectorAll('button')].some((b) => b.textContent === 'Edit'), 'no Edit: its fields change in place');
    // The title: a click makes it a field, leaving it saves.
    await page.step(() => doc.getElementById('card-title').click());
    const title = doc.querySelector('input[aria-label="Title"]');
    assert.equal(title?.value, 'Write the guide');
    await page.step(() => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set.call(title, 'Write the user guide');
      title.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    });
    await page.step(() => title.blur());
    await until(() => sent.some(([, path, change]) => path.endsWith('/DB-2') && change.title === 'Write the user guide'), 'the title saved');
    assert.equal(sent.find(([, path]) => path.endsWith('/DB-2'))[2].base, cards.find((c) => c.key === 'DB-2').updated, 'from the version it was read at');
    await until('Write the user guide');
    // How the title and text stand, as a document's do, with Versions beside it (MI-49).
    const saveWord = () => doc.querySelector('.kb-card-save')?.textContent;
    assert.equal(saveWord(), 'Saved');
    assert.ok(doc.querySelector('.kb-dlg-meta')?.textContent.includes('Versions'), 'Versions beside it');
    const typeTitle = async (value) => {
      await page.step(() => doc.getElementById('card-title').click());
      const field = doc.querySelector('input[aria-label="Title"]');
      await page.step(() => {
        Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set.call(field, value);
        field.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
      });
      return field;
    };
    let field = await typeTitle('Write the guide, changed elsewhere');
    await until(() => saveWord() === 'Not saved yet', 'Not saved yet while it is written');
    await page.step(() => field.blur());
    await until(() => saveWord() === 'Changed elsewhere', 'Changed elsewhere');
    assert.ok(text().includes('This card was changed elsewhere'));
    await page.step(() => [...doc.querySelectorAll('button')].find((b) => b.textContent === 'Keep mine').click());
    await until(() => saveWord() === 'Saved', 'kept over the other change');
    const kept = sent.findLast(([, path]) => path.endsWith('/DB-2'))[2];
    assert.deepEqual(kept, { title: 'Write the guide, changed elsewhere' }, 'Keep mine saves without the version it was read at');
    field = await typeTitle('Write the user guide');
    await page.step(() => field.blur());
    await until(() => saveWord() === 'Saved' && text().includes('Write the user guide'), 'the title back');
    // The text: a click opens it as it shows, in the editor of documents; Esc leaves it.
    await page.step(() => doc.querySelector('.kb-card-body[data-editable]').click());
    await until((d) => d.querySelector('.kb-card-body-edit .ProseMirror'), 'the text in its editor');
    await page.step(() => doc.querySelector('.kb-card-body-edit').dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    await until((d) => !d.querySelector('.kb-card-body-edit'), 'Esc leaves it as it was');
    // Its properties: in the column on its right, each in a dialog of its own from its pencil (MI-81).
    const side = doc.querySelector('.kb-dlg-side');
    assert.deepEqual(
      [...side.querySelectorAll('.kb-side-part')].map((part) => part.querySelector('.mantine-Text-root').textContent),
      ['Tag and group', 'Due and repeat', 'Waits on', 'Decisions', 'Entities'],
    );
    assert.ok(side.textContent.includes('DB-1'), 'what it waits on, in the column');
    assert.ok(!doc.querySelector('.kb-dlg-main .kb-card-blockers'), 'and not in its body too');
    assert.ok(!doc.querySelector('[aria-label="Back"]'), 'no Back on a wide screen');
    const menu = async (item, wanted) => {
      await page.step(() => doc.querySelector(`[aria-label="Change: ${item}"]`).click());
      await until(wanted);
    };
    const cancel = () => page.step(() => [...doc.querySelectorAll('button')].find((b) => b.textContent === 'Cancel').click());
    await menu('Due and repeat', 'It does not change its place in its column');
    assert.equal(doc.querySelector('input[type="date"]')?.value, '2020-01-02', 'it edits the due day');
    const every = [...doc.querySelectorAll('label')].find((l) => l.textContent === 'Every');
    assert.equal(doc.getElementById(every?.htmlFor)?.value, '2', 'and how often it repeats');
    await cancel();
    await menu('Checklist', 'One line each: what has to be true for it to be done');
    const lines = [...doc.querySelectorAll('label')].find((l) => l.textContent === 'Checklist');
    assert.equal(doc.getElementById(lines?.htmlFor)?.value, 'Covers the vault\nHas a picture', 'and its checklist, a line each');
    await cancel();
    await menu('Waits on', 'The cards to be done first');
    assert.ok(doc.querySelector('[aria-label="It no longer waits on DB-1"]'), 'and how it stops waiting');
    await page.step(() => [...doc.querySelectorAll('button')].find((b) => b.textContent === 'Done').click());
    // The ⋮ menu keeps the actions alone: its link, its place in its column, Delete.
    await page.step(() => doc.querySelector('[aria-label="More"]').click());
    await until((d) => [...d.querySelectorAll('.mantine-Menu-item')].some((i) => i.textContent === 'Delete card'), 'the menu');
    assert.deepEqual(
      [...doc.querySelectorAll('.mantine-Menu-item')].map((i) => i.textContent),
      ['Copy link', 'Move to top', 'Move up', 'Move down', 'Move to bottom', 'Delete card'],
    );
    await page.step(() => [...doc.querySelectorAll('.mantine-Menu-item')].find((i) => i.textContent === 'Delete card').click());
    await until('Settings → Deleted brings it back');
    await page.step(() => [...doc.querySelectorAll('button')].find((b) => b.textContent === 'Keep it').click());
    await page.step(() => page.legacy.closeDialog());
    assert.deepEqual(page.errors, []);
  });

  test('a card on a phone: the whole screen with Back, no column, its parts in the ⋮ menu (MI-81)', async () => {
    const doc = dom.window.document;
    await page.step(() => page.legacy.openCard('DB-2'));
    await until((d) => d.querySelector('.kb-dlg-side'), 'the card, with its column');
    await page.step(() => screen.phone(true));
    try {
      await until((d) => d.querySelector('.kb-dlg-meta [aria-label="Back"]'), 'Back at its top');
      assert.ok(!doc.querySelector('.kb-dlg-side'), 'no column');
      assert.ok(!doc.querySelector('.kb-dlg-meta [aria-label="Close"]'), 'Back in the place of Close');
      assert.ok(doc.querySelector('.mantine-Modal-content').hasAttribute('data-full-screen'), 'the whole screen');
      assert.ok(doc.querySelector('.kb-dlg-main .kb-card-blockers')?.textContent.includes('DB-1'), 'what it waits on, in its body');
      assert.ok(doc.querySelector('.kb-dlg-main .kb-card-entities')?.textContent.includes('Trading partner'), 'and the entities it is about (MI-87)');
      await page.step(() => doc.querySelector('.kb-dlg-meta [aria-label="More"]').click());
      await until((d) => [...d.querySelectorAll('.mantine-Menu-item')].some((i) => i.textContent === 'Delete card'), 'the menu');
      assert.deepEqual(
        [...doc.querySelectorAll('.mantine-Menu-item')].map((i) => i.textContent),
        ['Tag and group', 'Due and repeat', 'Checklist', 'Waits on', 'Decisions', 'Entities', 'Versions', 'Copy link', 'Move to top', 'Move up', 'Move down', 'Move to bottom', 'Delete card'],
      );
      // Its bar keeps Back, the key, the column and ⋯ (MI-141): Versions is in the menu, and its save
      // word shows only while it is not Saved.
      assert.ok(![...doc.querySelectorAll('.kb-dlg-meta button')].some((b) => b.textContent === 'Versions'), 'no Versions in the bar');
      assert.ok(!doc.querySelector('.kb-dlg-meta .kb-card-save[data-status]'), 'Saved, not marked');
      await page.step(() => [...doc.querySelectorAll('.mantine-Menu-item')].find((i) => i.textContent === 'Tag and group').click());
      await until('Free text under its title, to gather cards');
      await page.step(() => [...doc.querySelectorAll('button')].find((b) => b.textContent === 'Cancel').click());
      await page.step(() => doc.querySelector('.kb-dlg-meta [aria-label="Back"]').click());
      await until((d) => !d.querySelector('.kb-dlg-meta'), 'Back closes it');
    } finally {
      await page.step(() => screen.phone(false));
    }
    assert.deepEqual(page.errors, []);
  });

  test('the board: its icons said in words, a legend, the columns’ notes in a tooltip, a card moved in its column from its menu, and Done kept open (MI-51)', async () => {
    const doc = dom.window.document;
    await go('#demo');
    await until('Fix the invoice export');
    // A card says what its icons show, as a screen reader reads a button by its label.
    const label = doc.querySelector('[data-key="DB-1"]').getAttribute('aria-label');
    assert.match(label, /^DB-1: Fix the invoice export\. /);
    assert.match(label, /An agent is on it: board-ui/);
    assert.match(label, /1 comment/);
    assert.equal(doc.querySelector('[data-key="DB-1"] .kb-card-links')?.getAttribute('aria-hidden'), 'true', 'the icons themselves are not read twice');
    // The legend, from the toolbar's ?.
    await page.step(() => doc.querySelector('[aria-label="What the icons on a card say"]').click());
    await until('An agent is on it');
    assert.ok(text().includes('Its commits and pull requests on GitHub'));
    await page.step(() => doc.querySelector('[aria-label="What the icons on a card say"]').click());
    // A column's note in a tooltip of its name, not under it.
    assert.ok(!text().includes('Ready to pick up'), 'the note is not shown always');
    assert.equal([...doc.querySelectorAll('.kb-column-name')].find((n) => n.textContent === 'To do')?.getAttribute('aria-description'), 'Ready to pick up');
    // A card moved within its column from its menu.
    cards.push(card(20, 'First in line', 'todo', { order: 500 }), card(21, 'Last in line', 'todo', { order: 90000 }));
    await page.step(() => page.legacy.reloadProject());
    const todo = cards.filter((c) => c.status === 'todo').sort((a, b) => a.order - b.order);
    const last = todo.at(-1);
    await page.step(() => page.legacy.openCard(last.key));
    await until(() => doc.querySelector('.kb-dlg-meta .kb-key')?.textContent === last.key, 'its card');
    await page.step(() => doc.querySelector('[aria-label="More"]').click());
    await until((d) => [...d.querySelectorAll('.mantine-Menu-item')].some((i) => i.textContent === 'Move to top'), 'the menu’s moves');
    const item = (name) => [...doc.querySelectorAll('.mantine-Menu-item')].find((i) => i.textContent === name);
    assert.ok(item('Move to bottom').disabled || item('Move to bottom').hasAttribute('data-disabled'), 'the last card cannot go lower');
    await page.step(() => item('Move to top').click());
    await until(() => sent.some(([m, path, change]) => m === 'PATCH' && path.endsWith(`/cards/${last.key}`) && change.order < todo[0].order), 'its new place, above the first');
    await page.step(() => page.legacy.closeDialog());
    cards.splice(cards.findIndex((c) => c.key === 'DB-20'), 2);
    await page.step(() => page.legacy.reloadProject());
    // Done's every card, kept for the project in this browser.
    await page.step(() => page.legacy.showAllDone(true));
    assert.equal(JSON.parse(dom.window.localStorage.getItem('mem-island.prefs')).doneShown.demo, true);
    await page.step(() => page.legacy.showAllDone(false));
    assert.equal(JSON.parse(dom.window.localStorage.getItem('mem-island.prefs')).doneShown?.demo, undefined);
    assert.deepEqual(page.errors, []);
  });

  test('a column minimized: its head alone, kept for the project in this browser, and opened for a card shown on the board (MI-82)', async () => {
    const doc = dom.window.document;
    const prefs = () => JSON.parse(dom.window.localStorage.getItem('mem-island.prefs'));
    const column = () => doc.querySelector('.kb-column[aria-label="To do"]');
    await go('#demo');
    await until(() => column()?.querySelector('[data-key="DB-2"]'), 'To do, with its cards');
    const count = column().querySelector('.kb-column-head .mantine-Badge-root').textContent;
    await page.step(() => column().querySelector('[aria-label="To do: minimize"]').click());
    await until(() => column().hasAttribute('data-folded'), 'To do minimized');
    assert.ok(!column().querySelector('.kb-list, [data-key]'), 'no card in it');
    assert.equal(column().querySelector('.kb-column-head .mantine-Badge-root').textContent, count, 'its count stays');
    assert.equal(column().querySelector('.kb-column-fold').getAttribute('aria-expanded'), 'false');
    assert.deepEqual(prefs().columnsFolded.demo, ['todo']);
    assert.ok(doc.querySelector('.kb-column[aria-label="Done"] .kb-list'), 'the others as they were');
    // Show on the board opens the column of its card.
    await page.step(() => page.legacy.showOnBoard('DB-2'));
    await until(() => column().querySelector('[data-key="DB-2"]'), 'To do open again');
    assert.equal(prefs().columnsFolded?.demo, undefined);
    // And its button shows it again.
    await page.step(() => column().querySelector('[aria-label="To do: minimize"]').click());
    await until(() => column().hasAttribute('data-folded'), 'minimized again');
    await page.step(() => column().querySelector('[aria-label="To do: show its cards"]').click());
    await until(() => !column().hasAttribute('data-folded') && column().querySelector('.kb-list'), 'shown again');
    // A minimized column takes a dropped card, at its end.
    const waiting = () => doc.querySelector('.kb-column[aria-label="Waiting"]');
    const dragEvent = (type) => {
      const e = new dom.window.Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(e, 'dataTransfer', { value: { setData() {}, effectAllowed: '', dropEffect: '' } });
      return e;
    };
    const mark = sent.length;
    await page.step(() => page.legacy.foldColumn('waiting', true));
    await until(() => waiting().hasAttribute('data-folded'), 'Waiting minimized');
    try {
      await page.step(() => doc.querySelector('[data-key="DB-2"]').dispatchEvent(dragEvent('dragstart')));
      await page.step(() => waiting().dispatchEvent(dragEvent('dragover')));
      assert.ok(waiting().hasAttribute('data-over'), 'it shows that it takes the card');
      await page.step(() => waiting().dispatchEvent(dragEvent('drop')));
      await until(() => sent.slice(mark).some(([method, path, change]) => method === 'PATCH' && path.endsWith('/cards/DB-2') && change.status === 'waiting'), 'the move');
      await until(() => page.legacy.drag.key === null, 'the drag ended by the drop');
    } finally {
      await page.step(() => page.legacy.foldColumn('waiting', false));
      await page.step(() => page.legacy.reloadProject());
      sent.splice(mark);
    }
    await until(() => column().querySelector('[data-key="DB-2"]'), 'DB-2 back in To do');
    assert.deepEqual(page.errors, []);
  });

  test('fewer words: what a page is behind its ?, every Settings → X a link, and a comment’s signature on its time (MI-50)', async () => {
    const doc = dom.window.document;
    await go('#demo/adrs');
    await until('Back up to GitHub daily');
    assert.ok(!text().includes('its architectural decisions (ADRs)'), 'not under the title');
    // Each decision's gist under its title in the grid (ADR-28, MI-159); none where it has none.
    assert.deepEqual([...doc.querySelectorAll('.kb-adr-gist')].map((g) => g.textContent), ['The board goes to GitHub every night.']);
    await page.step(() => doc.querySelector('[aria-label="What Decisions is"]').click());
    await until('its architectural decisions (ADRs)');
    await page.step(() => doc.querySelector('[aria-label="What Decisions is"]').click());
    // A Settings → X is a link to that tab.
    await page.step(() => page.legacy.openCard('DB-1'));
    await until('Which column order?');
    assert.ok(!doc.querySelector('.kb-comment .mantine-ActionIcon-root[aria-label="Comment: who and how"]'), 'no badge on the comment');
    assert.ok(doc.querySelector('.kb-comment .kb-sign-quiet[aria-label="Comment: who and how"]'), 'its time opens its signature');
    await page.step(() => doc.querySelector('[aria-label="More"]').click());
    await until((d) => [...d.querySelectorAll('.mantine-Menu-item')].some((i) => i.textContent === 'Delete card'), 'the menu');
    await page.step(() => [...doc.querySelectorAll('.mantine-Menu-item')].find((i) => i.textContent === 'Delete card').click());
    await until((d) => d.querySelector('.kb-settings-link'), 'the link');
    await page.step(() => doc.querySelector('.kb-settings-link').click());
    await until(() => dom.window.location.hash === '#demo/settings/deleted', 'Settings → Deleted');
    await until(() => !doc.querySelector('.kb-dlg-meta'), 'the card closed');
    assert.deepEqual(page.errors, []);
  });

  test('decisions in categories: the tree on the left filters the grid, a parent with what is under it; a new one, a decision put in one, and a select on a phone (MI-93)', async () => {
    const doc = dom.window.document;
    await go('#demo/adrs');
    await until((d) => d.querySelector('.kb-adr-tree'), 'the tree');
    const tree = () => doc.querySelector('.kb-adr-tree');
    const node = (name) => tree().querySelector(`[aria-label="Category ${name}"]`);
    const plain = (name) => [...tree().querySelectorAll('.mantine-NavLink-root')].find((n) => n.textContent.startsWith(name));
    const keys = () => [...doc.querySelectorAll('.kb-adr-grid tbody tr .kb-key')].map((e) => e.textContent);
    const all = adrs.map((a) => a.key);
    await until(() => keys().length === all.length, 'every decision');
    assert.ok(node('Infrastructure') && node('Backups'), 'the categories, each under its own');
    assert.ok(node('Infrastructure').parentElement.contains(node('Backups')), 'Backups under Infrastructure');
    assert.match(plain('All').textContent, new RegExp(`${all.length}$`));
    assert.match(node('Infrastructure').textContent, /1$/, 'a parent counts what is under it');
    // A parent shows what is in its children too; Uncategorized the rest; All every one again.
    await page.step(() => node('Infrastructure').click());
    await until(() => keys().join() === 'ADR-2', 'only what is in it and under it');
    assert.ok([...doc.querySelectorAll('.kb-adr-filter label')].some((l) => l.textContent === 'All · 1'), 'the statuses count what the category holds');
    await page.step(() => plain('Uncategorized').click());
    await until(() => keys().length === all.length - 1 && !keys().includes('ADR-2'), 'those in no category');
    await page.step(() => plain('All').click());
    await until(() => keys().length === all.length, 'all of them again');
    // A new category, at the top.
    await page.step(() => doc.querySelector('[aria-label="New category"]').click());
    await until('it changes nothing of a decision.');
    const name = doc.querySelector('.mantine-Modal-content input');
    await page.step(() => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set.call(name, 'Security');
      name.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    });
    await page.step(() => [...doc.querySelectorAll('.mantine-Modal-content button')].find((b) => b.textContent === 'Make it').click());
    await until(() => node('Security'), 'the new category');
    assert.deepEqual(sent.findLast(([m, path]) => m === 'POST' && path === '/api/projects/demo/adr-categories')[2], { name: 'Security', parent: null });
    assert.match(node('Security').textContent, /0$/);
    await page.step(() => node('Security').click());
    await until('No decisions in this category yet.');
    await page.step(() => plain('All').click());
    // A decision's own page says its category, picked from the tree.
    await go('#demo/adrs/2');
    await until((d) => d.querySelector('input[aria-label="Category"]'), 'its category');
    assert.equal(doc.querySelector('input[aria-label="Category"]').value, 'Infrastructure / Backups');
    // On a phone no column fits: a select above the grid.
    screen.phone(true);
    await go('#demo/adrs');
    await until((d) => d.querySelector('.kb-adr-category-pick'), 'the select');
    assert.ok(!tree(), 'and no tree');
    assert.equal(doc.querySelector('.kb-adr-category-pick input[aria-label="Category"], input.kb-adr-category-pick, .kb-adr-category-pick input').value, 'All categories');
    screen.phone(false);
    await until(() => tree(), 'the tree again');
    assert.deepEqual(page.errors, []);
  });

  test('a card’s address: it opens the card over the page it came from, closing it and Back return there, and a key not there says so (MI-45)', async () => {
    const doc = dom.window.document;
    const hash = () => dom.window.location.hash;
    // The key in the card's dialog, while one is open.
    const shown = () => doc.querySelector('.kb-dlg-meta .kb-key')?.textContent;
    await go('#demo/adrs');
    await until('Back up to GitHub daily');
    await page.step(() => page.legacy.openCard('DB-1'));
    assert.equal(hash(), '#demo/cards/DB-1', 'the card has an address');
    await until(() => shown() === 'DB-1', 'the card');
    assert.ok(text().includes('Back up to GitHub daily'), 'over the page it was opened from');
    assert.equal(page.legacy.cardLink('DB-1'), 'https://mem-island.test/#demo/cards/DB-1');
    // Its foot holds its fingerprint and Show on the board alone (MI-67).
    const foot = doc.querySelector('.kb-dlg-foot');
    assert.deepEqual(
      [...foot.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') ?? b.textContent),
      ['Last change: who and how', 'Show on the board'],
    );
    // Its link in its menu, first; no Copy key.
    await page.step(() => doc.querySelector('.kb-dlg-meta [aria-label="More"]').click());
    await until((d) => [...d.querySelectorAll('.mantine-Menu-item')].some((i) => i.textContent === 'Copy link'), 'Copy link in the menu');
    assert.equal(doc.querySelector('.mantine-Menu-item').textContent, 'Copy link');
    assert.ok(![...doc.querySelectorAll('button, .mantine-Menu-item')].some((b) => b.textContent === 'Copy key'), 'no Copy key');
    await page.step(() => doc.querySelector('.kb-dlg-meta [aria-label="More"]').click());
    // A click on its key copies the key.
    const copied = [];
    Object.defineProperty(dom.window.navigator, 'clipboard', { value: { writeText: async (t) => copied.push(t) }, configurable: true });
    try {
      await page.step(() => doc.querySelector('.kb-dlg-meta .kb-key').click());
      await until(() => copied.includes('DB-1'), 'the key copied');
    } finally {
      delete dom.window.navigator.clipboard;
    }
    // From a card to another: the second takes the first's place, so closing it goes where the first came from.
    await page.step(() => page.legacy.openCard('DB-2'));
    assert.equal(hash(), '#demo/cards/DB-2');
    await until(() => shown() === 'DB-2', 'the second card');
    await page.step(() => page.legacy.closeDialog());
    await until(() => hash() === '#demo/adrs' && !shown(), 'closing it comes back to the decisions');
    // Back closes it too.
    await page.step(() => page.legacy.openCard('DB-1'));
    await until(() => shown() === 'DB-1', 'the card again');
    await page.step(() => dom.window.history.back());
    await until(() => hash() === '#demo/adrs' && !shown(), 'Back closes it');
    // What it touches (MI-110), and the live card that touches the same: DB-1, held, with its branch.
    await go('#demo/cards/DB-2');
    await until(() => shown() === 'DB-2', 'the card');
    const touches = doc.querySelector('.kb-card-scope');
    assert.deepEqual([...touches.querySelectorAll('.mantine-Badge-root')].map((b) => b.textContent), ['web/App.jsx', 'docs/guide.md']);
    assert.equal(doc.querySelector('.kb-card-overlaps').textContent.replace(/^.*?touches/, ''), 'DB-1 Fix the invoice export (board-ui, db-1-invoice): web/**');
    await page.step(() => page.legacy.openCard('DB-1'));
    await until(() => shown() === 'DB-1', 'the held card');
    assert.ok(!doc.querySelector('.kb-card-overlaps'), 'a card waiting in To do is not live');
    await page.step(() => page.legacy.closeDialog());
    // An address opened on its own: the card over the board, and closing it shows the board.
    await go('#demo/cards/DB-2');
    await until(() => shown() === 'DB-2', 'the card at its address');
    await page.step(() => page.legacy.closeDialog());
    await until(() => hash() === '#demo' && !shown(), 'the board');
    // A key that is not there: a word, and the board.
    await go('#demo/cards/DB-99');
    await until('DB-99 is not a card of Demo board.');
    await until(() => hash() === '#demo' && !shown(), 'and the board');
    assert.deepEqual(page.errors, []);
  });

  test('the schedule, the document editor and the settings', async () => {
    await go('#demo/schedule');
    await until('The done cards, from the day each left To do');
    assert.equal(dom.window.document.querySelector('.kb-main .mantine-Tabs-tab[data-active]')?.textContent, 'Calendar', 'the Calendar tab of Tasks');
    await page.step(() => [...dom.window.document.querySelectorAll('.mantine-Tabs-tab')].find((t) => t.textContent === 'Board').click());
    await until(() => dom.window.location.hash === '#demo', 'the Board tab');
    await go('#demo/schedule');
    await until('The done cards, from the day each left To do');
    await go(`#demo/files/${DOC}`);
    // A document opens as it reads: View, or Edit in the editor; no Markdown of its own.
    await until((d) => d.querySelector('.kb-doc-body')?.textContent.includes('Deploy with'), 'the document as it reads');
    const segments = [...dom.window.document.querySelectorAll('.mantine-SegmentedControl-label')].map((l) => l.textContent);
    assert.deepEqual(segments, ['View', 'Edit']);
    await page.step(() => [...dom.window.document.querySelectorAll('.mantine-SegmentedControl-label')].find((l) => l.textContent === 'Edit').click());
    await until((d) => d.querySelector('.ProseMirror')?.textContent.includes('Deploy with'), 'the document in its editor');
    await page.step(() => dom.window.document.querySelector('.kb-doc-head [aria-label="More"]').click());
    await until('Download Runbook.pdf');
    assert.ok(text().includes('Download Runbook.md'), 'the Markdown, and a PDF');
    await page.step(() => dom.window.document.body.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    // The PDF itself: Greek in it, a task's box as text.
    const { pdfFor } = await server.ssrLoadModule(path.join(ROOT, 'web', 'pdf.js'));
    const pdf = Buffer.from(await (await pdfFor('Runbook', 'Καλημέρα **κόσμε**.\n\n- [ ] one\n- [x] two\n\n| A | B |\n| --- | --- |\n| 1 | 2 |')).getBuffer());
    assert.equal(pdf.subarray(0, 5).toString(), '%PDF-', 'a PDF');
    assert.ok(pdf.length > 5000, 'with its font in it');
    await page.step(() => dom.window.document.querySelector('[aria-label="Last change: who and how"]').click());
    await until('The token “laptop”');
    assert.ok(text().includes('The command line (API)'));
    assert.ok(!text().includes('As the agent says'), 'no agent, no word of its own');
    for (const [tab, wanted] of [
      ['', 'Key prefix'],
      ['/tags', 'Add tag'],
      ['/columns', 'Add column'],
      ['/members', 'owner@mem-island.test'],
      ['/github', 'a/b'],
      ['/deleted', 'Gone'],
      ['/agents', 'Code reviews: agents record them'],
      ['/agents', 'A release a month'],
    ]) {
      await go(`#demo/settings${tab}`);
      await until(wanted);
    }
    assert.equal(dom.window.document.querySelectorAll('.kb-settings-panel input[type="checkbox"]:checked').length, 7, 'agents read every part, the memory and the entities among them');
    assert.ok(text().includes('The concepts the project is about, and what must hold of each'), 'Entities is a part of its own (MI-86)');
    assert.ok(text().includes('e.g. 26.08') && text().includes('e.g. 26.08.18'), 'release names, as they come out');
    // A part kept from agents stays on the page, and leaves what the agents' note says.
    const nav = () => [...dom.window.document.querySelectorAll('.kb-nav .mantine-NavLink-label')].map((e) => e.textContent);
    project.agentAccess = { reviews: false };
    try {
      await page.step(() => page.legacy.reloadProject());
      await go('#demo/settings');
      await go('#demo/settings/agents');
      await until(() => dom.window.document.querySelectorAll('.kb-settings-panel input[type="checkbox"]:checked').length === 6, 'Reviews kept');
      await sidebarTab('Menu');
      assert.deepEqual(nav(), ['Dashboard', 'Agents', 'Memory', 'Entities', 'Decisions', 'Map', 'Tasks', 'Skills', 'Code reviews'], 'the calendar is a tab of Tasks');
      await page.step(() => dom.window.document.querySelector('[aria-label="Connect an agent"]').click());
      await until('work_on DB-12');
      assert.ok(!text().includes('review_card') && !text().includes('create_review'), 'the note and its lines leave reviews out');
      await page.step(() => dom.window.document.querySelector('.mantine-Modal-close')?.click());
    } finally {
      delete project.agentAccess;
      await page.step(() => page.legacy.reloadProject());
    }
    // Related: off until its owners turn it on; the switch and the threshold save together.
    await go('#demo/settings');
    await go('#demo/settings/agents');
    await until('Agents ask Jev what is related');
    const relatedPanel = () => [...dom.window.document.querySelectorAll('.kb-settings-panel')].find((e) => e.textContent.includes('Agents ask Jev what is related'));
    assert.equal(relatedPanel().querySelector('input[type="checkbox"]').checked, false, 'Related is off');
    assert.equal(relatedPanel().querySelector('.kb-related-threshold input').value, '0.5');
    await page.step(() => relatedPanel().querySelector('input[type="checkbox"]').click());
    await page.step(() => [...relatedPanel().querySelectorAll('button')].find((b) => b.textContent === 'Save').click());
    await until(() => sent.some(([m, path, change]) => m === 'PATCH' && path === '/api/projects/demo' && change.related), 'Related saved');
    assert.deepEqual(sent.findLast(([m, path]) => m === 'PATCH' && path === '/api/projects/demo')[2], { related: { on: true, threshold: 0.5 } });
    assert.deepEqual(page.errors, []);
  });

  test('Settings → GitHub through the App: Link GitHub, the repositories by account, and OK', async () => {
    const doc = dom.window.document;
    const { cloud } = page.legacy;
    const kept = cloud.session;
    cloud.session = { ...(kept ?? {}), github: { installUrl: 'https://github.com/apps/mem-island-test/installations/new', clientId: 'Iv1.test' } };
    const mark = sent.length;
    try {
      await go('#demo/settings');
      await go('#demo/settings/github');
      await until('Link GitHub');
      await until('Your repositories');
      assert.ok(!doc.querySelector('input[placeholder="owner/repository"]'), 'the old way goes with the App');
      assert.ok(text().includes('webhook') && text().includes('linked the old way'), 'a repository linked the old way says so');
      const input = [...doc.querySelectorAll('.kb-github-app label')].find((l) => l.textContent === 'Your repositories')?.control;
      await page.step(() => input.click());
      const choice = [...doc.querySelectorAll('[role="option"]')].find((o) => o.textContent === 'acme/site');
      assert.ok(choice, 'acme’s repositories to pick from');
      await page.step(() => choice.click());
      const ok = [...doc.querySelectorAll('.kb-github-app button')].find((b) => b.textContent === 'OK');
      await page.step(() => ok.closest('form').dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true })));
      await until(() => sent.some(([method, path, link]) => method === 'POST' && path === '/api/projects/demo/repos' && link.installation === 9001 && link.repo === 'acme/site'), 'the link');
      assert.deepEqual(page.errors, []);
    } finally {
      cloud.session = kept;
      sent.splice(mark);
    }
  });

  test('the decisions: the list, one with an agent’s advice and the owner’s buttons, its versions, and a card’s', async () => {
    await go('#demo/adrs');
    await until('Back up to GitHub daily');
    // A grid (web/grid.jsx): a click on a column's header sorts by it, the other way on a second.
    const keys = () => [...dom.window.document.querySelectorAll('.kb-adr-grid tbody tr td:first-child')].map((td) => td.textContent);
    assert.deepEqual(keys(), ['ADR-1', 'ADR-2']);
    await page.step(() => [...dom.window.document.querySelectorAll('.kb-adr-grid th')].find((th) => th.textContent === 'ADR').click());
    await until(() => keys()[0] === 'ADR-2', 'the latest first');
    assert.ok(text().includes('1/2 done'), 'an accepted one shows how far its cards carry it out');
    assert.ok(dom.window.document.querySelector('[aria-label="Deleted cards"]'), 'and warns of a deleted card');
    // The filter above the list: the ones waiting for a decision, the accepted, all.
    const filter = (label) => [...dom.window.document.querySelectorAll('.kb-adr-filter label')].find((l) => l.textContent === label);
    assert.ok(filter('All · 2') && filter('Waiting · 1') && filter('Accepted · 1') && !filter('Rejected · 0'), 'with the statuses there are');
    await page.step(() => filter('Accepted · 1').click());
    await until(() => !text().includes('Keep the vault in Postgres'), 'only the accepted ones');
    assert.ok(text().includes('Back up to GitHub daily'));
    await page.step(() => filter('All · 2').click());
    await until('Keep the vault in Postgres');
    await go('#demo/adrs/1');
    await until('The vault goes in Postgres.');
    for (const wanted of ['Advice: accept it', 'The owner agreed in the chat.', 'Accept the advice', 'Set it aside', 'Accept', 'Reject…', 'Write the guide']) {
      assert.ok(text().includes(wanted), `it shows ${wanted}`);
    }
    assert.ok(dom.window.document.querySelector('[aria-label="Last change: who and how"]'), 'the ADR is signed');
    assert.ok(dom.window.document.querySelector('[aria-label="Advice: who and how"]'), 'and so is the advice');
    await go('#demo/adrs/2');
    await until('its text changed after that');
    // View and Edit in its head bar, as a document's; Save and Cancel there while it is written (MI-69).
    const doc = dom.window.document;
    const head = () => doc.querySelector('.kb-adr-head');
    const headButton = (name) => [...head().querySelectorAll('button')].find((b) => b.textContent === name);
    assert.ok(![...doc.querySelectorAll('.kb-adr-body button')].some((b) => b.textContent === 'Edit'), 'no Edit under its text');
    await page.step(() => [...head().querySelectorAll('.mantine-SegmentedControl-label')].find((l) => l.textContent === 'Edit').click());
    await until((d) => d.querySelector('.kb-adr-editor .ProseMirror'), 'the decision in its editor');
    assert.ok(text().includes('the change is kept as a new version'));
    assert.ok(headButton('Save')?.disabled, 'nothing to save yet');
    assert.ok(headButton('Cancel'), 'and Cancel beside it');
    // Markdown pasted as plain text is read as Markdown: a mermaid fence becomes its code block.
    const pasted = '```mermaid\nflowchart TD\n  A["Board"] --> B\n```';
    await page.step(() => {
      const editor = doc.querySelector('.kb-adr-editor .ProseMirror');
      const paste = new dom.window.Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(paste, 'clipboardData', { value: { getData: (type) => (type === 'text/plain' ? pasted : ''), types: ['text/plain'] } });
      editor.dispatchEvent(paste);
    });
    await until((d) => d.querySelector('.kb-adr-editor .ProseMirror pre'), 'a code block');
    // The Markdown, written as it is.
    await page.step(() => doc.querySelector('[aria-label="Markdown: write it as text"]').click());
    const source = () => doc.querySelector('.kb-rte-source textarea');
    await until(() => source(), 'its Markdown');
    assert.match(source().value, /```mermaid\nflowchart TD\n {2}A\["Board"\] --> B\n```/, 'the fence as it was pasted, nothing escaped');
    await page.step(() => {
      const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype, 'value').set;
      setter.call(source(), `${source().value}\n\nWritten as Markdown.\n`);
      source().dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    });
    await page.step(() => doc.querySelector('[aria-label="Markdown: write it as text"]').click());
    await until((d) => d.querySelector('.kb-adr-editor .ProseMirror')?.textContent.includes('Written as Markdown.'), 'the editor again, with it');
    assert.ok(!headButton('Save').disabled, 'a change to save');
    await page.step(() => headButton('Save').click());
    await until(() => sent.some(([m, path]) => m === 'PATCH' && path === '/api/projects/demo/adrs/2'), 'saved');
    const [, , saved] = sent.findLast(([m, path]) => m === 'PATCH' && path === '/api/projects/demo/adrs/2');
    assert.match(saved.body, /```mermaid\nflowchart TD/);
    assert.match(saved.body, /Written as Markdown\./);
    await until(() => !doc.querySelector('.kb-adr-editor'), 'back to View');
    await go('#demo/adrs/9');
    await until('That decision is no longer here.');
    await page.step(() => page.legacy.openCard('DB-2'));
    await until((d) => d.querySelector('.kb-dlg-side .kb-card-adrs'), 'its decisions, in its column');
    assert.ok(doc.querySelector('.kb-dlg-side .kb-card-adrs').textContent.includes('Keep the vault in Postgres'));
    await page.step(() => page.legacy.closeDialog());
    assert.deepEqual(page.errors, []);
  });

  test('a decision kept always in memory: an agent’s advice, the owner’s word, and its badge', async () => {
    await go('#demo/adrs/2');
    await until('Advice: keep it always in memory');
    assert.ok(text().includes('Every card keeps to it.'));
    assert.ok(text().includes('Always in memory'), 'the owner’s switch');
    assert.ok(!/In memory/.test(text()), 'not in memory yet');
    await page.step(() => [...dom.window.document.querySelectorAll('button')].find((b) => b.textContent === 'Accept the advice').click());
    await until(() => sent.some(([m, path]) => m === 'POST' && path === '/api/projects/demo/adrs/2/decision'));
    assert.deepEqual(sent.findLast(([m, path]) => m === 'POST' && path === '/api/projects/demo/adrs/2/decision')[2], { inMemory: true });
    await until(() => /In memory/.test(text()), 'its badge');
    assert.ok(!text().includes('Advice: keep it always in memory'), 'and the advice is done with');
    adrChanges.clear();
  });

  test('the findings of every review in one table: who found them, what other models said, filters, and a triage of several', async () => {
    await go('#demo/reviews');
    await until('A token in the log');
    const rows = () => [...dom.window.document.querySelectorAll('.kb-finding-row')].map((r) => r.querySelector('.kb-finding-open').textContent);
    assert.deepEqual(rows(), ['A token in the log', 'A large export runs out of memory', 'The header row is written twice', 'The total is rounded twice'], 'the pending ones, the most serious first');
    for (const wanted of ['4 findings of 5', '3 to triage', '2 critical or high', '1 found by two models or more', '1 disputed', 'other-model', 'by fixer-model']) {
      assert.ok(text().includes(wanted), `it shows ${wanted}`);
    }
    // The filters stand in a column beside the table, one under the other (MI-128).
    assert.ok(dom.window.document.querySelector('.kb-findings-body > aside.kb-findings-filters + .kb-findings-main .kb-findings'), 'the filters beside the table');
    // Filters: by who found it, how far models agree, where it stands.
    const pick = async (label, option) => {
      const input = [...dom.window.document.querySelectorAll('.kb-findings-filters label')].find((l) => l.textContent === label)?.control;
      await page.step(() => input.click());
      const choice = [...dom.window.document.querySelectorAll('[role="option"]')].find((o) => o.textContent === option);
      await page.step(() => choice.click());
    };
    await pick('Agreement', 'Found by two models or more');
    await until(() => rows().length === 1);
    assert.deepEqual(rows(), ['The header row is written twice']);
    await pick('Agreement', 'Any');
    await pick('Status', 'Done');
    await until('No finding fits these filters.');
    await pick('Status', 'All');
    await until(() => rows().length === 5);
    await pick('Status', 'Pending');
    // A row opens onto what it says, the reviews that found it too, and what models said of it before; the owner takes a link away.
    const open = [...dom.window.document.querySelectorAll('.kb-finding-open')].find((b) => b.textContent === 'The header row is written twice');
    await page.step(() => open.click());
    await until('third-model disagrees: The second one is the totals row.');
    assert.ok(text().includes('other-model found it too, in CR-2 #2 · 92% sure'));
    const aside = [...dom.window.document.querySelectorAll('.kb-finding-details button')].find((b) => b.textContent === 'Not the same');
    await page.step(() => aside.click());
    await until(() => sent.some(([m, path]) => m === 'DELETE' && path === '/api/projects/demo/finding-links/5'), 'the link taken away');
    // One the same as a rejected finding: beside the owner's reason, rejected too in a click.
    const token = [...dom.window.document.querySelectorAll('.kb-finding-open')].find((b) => b.textContent === 'A token in the log');
    await page.step(() => token.click());
    await until('rejected: The formatter wraps it.');
    assert.ok(text().includes('The same as CR-1 #4 A long line'));
    await page.step(() => [...dom.window.document.querySelectorAll('.kb-finding-details button')].find((b) => b.textContent === 'Reject too').click());
    await until(() =>
      sent.some(
        ([m, path, b]) =>
          m === 'POST' && path === '/api/projects/demo/findings/triage' && b.action === 'reject' && b.reason === 'The formatter wraps it.' && b.findings[0].review === 2 && b.findings[0].finding === 1,
      ),
    'rejected too');
    // Findings of two reviews, picked together, make one card.
    await page.step(() => dom.window.document.querySelector('input[aria-label="Pick CR-2 #1"]').click());
    await page.step(() => dom.window.document.querySelector('input[aria-label="Pick CR-1 #2"]').click());
    await until('2 findings picked');
    await page.step(() => [...dom.window.document.querySelectorAll('.kb-findings-picked button')].find((b) => b.textContent === 'One new card…').click());
    await until('One new card of 2 findings');
    await page.step(() => [...dom.window.document.querySelectorAll('.mantine-Modal-content button')].find((b) => b.textContent === 'Make the card').click());
    await until(() => sent.some(([, path]) => path === '/api/projects/demo/findings/triage'));
    assert.deepEqual(sent.findLast(([, path]) => path === '/api/projects/demo/findings/triage')[2], {
      action: 'new_card',
      title: 'A token in the log',
      findings: [
        { review: 2, finding: 1 },
        { review: 1, finding: 2 },
      ],
    });
  });

  test('the skills: the list, one with its steps, documents and command, and the owner’s change (ADR-9)', async () => {
    await go('#demo/skills');
    await until('deep-review');
    for (const wanted of ['Skills', 'How this project is reviewed', 'Review', 'New skill', 'Proposed']) assert.ok(text().includes(wanted), wanted);
    await page.step(() => [...dom.window.document.querySelectorAll('.kb-adr-row')].find((r) => r.textContent.includes('deep-review')).click());
    await until('Non-negotiables');
    const prompt = [...dom.window.document.querySelectorAll('.kb-prompt')].find((c) => c.textContent === 'demo-deep-review');
    assert.ok(prompt?.title.includes('/mcp__mem-island__demo-deep-review'), 'its prompt, and Claude Code’s command for it on hover');
    assert.ok(text().includes('Copy the request'), 'a request any agent takes');
    assert.ok(text().includes('Extends: Review'));
    assert.ok(dom.window.document.querySelector('.kb-skill-steps strong')?.textContent === 'spec', 'its steps in Markdown');
    assert.ok(text().includes('CarriesRunbook'), 'the documents it carries');
    await page.step(() => [...dom.window.document.querySelectorAll('button')].find((b) => b.textContent === 'Edit').click());
    const steps = dom.window.document.querySelector('.kb-skill-body textarea');
    await page.step(() => {
      const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype, 'value').set;
      setter.call(steps, '## Before\n\nRead AGENTS.md.');
      steps.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    });
    await page.step(() => [...dom.window.document.querySelectorAll('button')].find((b) => b.textContent === 'Save').click());
    await until(() => sent.some(([m, path]) => m === 'PATCH' && path === `/api/projects/demo/skills/${SKILL}`));
    const [, , change] = sent.findLast(([m, path]) => m === 'PATCH' && path === `/api/projects/demo/skills/${SKILL}`);
    assert.deepEqual(change, { name: 'deep-review', description: 'How this project is reviewed', extends: 'review', body: '## Before\n\nRead AGENTS.md.', files: [DOC], base: '2026-10-30T10:00:00.000Z' });
    await page.step(() => [...dom.window.document.querySelectorAll('button')].find((b) => b.textContent === 'Versions').click());
    await until('Owner · deep-review');
  });

  test('the skills: one turned off, one saved as a template, and one made from a template', async () => {
    await go('#demo/skills');
    await until('quick-review');
    const row = (name) => [...dom.window.document.querySelectorAll('.kb-adr-row')].find((r) => r.textContent.includes(name));
    assert.ok(row('quick-review').textContent.includes('Off'), 'the one turned off says so');
    assert.ok(!row('deep-review').textContent.includes('Off'));
    await page.step(() => row('deep-review').click());
    await until('On for agents');
    await page.step(() => dom.window.document.querySelector('.kb-adr input[type="checkbox"]').click());
    await until(() => sent.some(([m, path, change]) => m === 'PATCH' && path === `/api/projects/demo/skills/${SKILL}` && change.enabled === false));
    assert.deepEqual(sent.findLast(([m]) => m === 'PATCH')[2], { enabled: false, base: '2026-10-30T10:00:00.000Z' });
    await page.step(() => [...dom.window.document.querySelectorAll('button')].find((b) => b.textContent === 'Save as template').click());
    await until(() => sent.some(([m, path]) => m === 'POST' && path === '/api/skill-templates'));
    assert.deepEqual(sent.findLast(([m, path]) => m === 'POST' && path === '/api/skill-templates')[2], {
      name: 'deep-review',
      description: 'How this project is reviewed',
      extends: 'review',
      body: '## Before\n\nRead the **spec** first.\n\n## Levels\n\n- Non-negotiables',
    });

    await go('#demo/skills/templates');
    await until('my-release');
    for (const wanted of ['Mem-Island’s', 'security-review', 'Yours', 'How I release']) assert.ok(text().includes(wanted), wanted);
    await page.step(() => row('my-release').click());
    await until('Add to Demo board');
    assert.ok(text().includes('Your template'));
    await page.step(() => [...dom.window.document.querySelectorAll('button')].find((b) => b.textContent === 'Add to Demo board').click());
    await until('Start from');
    assert.equal(dom.window.document.querySelector('.mantine-Modal-content input[type="checkbox"]').checked, false, 'from a template, it starts off');
    await page.step(() => [...dom.window.document.querySelectorAll('button')].find((b) => b.textContent === 'Create it').click());
    await until(() => sent.some(([m, path]) => m === 'POST' && path === '/api/projects/demo/skills'));
    assert.deepEqual(sent.findLast(([m, path]) => m === 'POST' && path === '/api/projects/demo/skills')[2], {
      name: 'my-release',
      description: 'How I release',
      extends: '',
      body: '1. Tag it.',
      files: [],
      enabled: false,
    });
  });

  test('the skills proposed (ADR-9): each with who proposed it and why, a version with what it changes, and the owner’s decision', async () => {
    await go('#demo/skills/proposals');
    await until('A new skill');
    const row = (name) => [...dom.window.document.querySelectorAll('.kb-adr-row')].find((r) => r.textContent.includes(name));
    assert.ok(row('deep-review').textContent.includes('A version of deep-review'));
    assert.ok(row('deep-review').textContent.includes('Agents miss AGENTS.md.'), 'why, as it says');
    assert.ok(row('release').textContent.includes('Waiting'));
    await page.step(() => row('deep-review').click());
    await until(() => dom.window.document.querySelector('.kb-diff-line[data-op="add"]'));
    assert.ok([...dom.window.document.querySelectorAll('.kb-diff-line[data-op="add"]')].some((l) => l.textContent.includes('AGENTS.md')), 'what it changes, against the skill as it is');
    await page.step(() => [...dom.window.document.querySelectorAll('button')].find((b) => b.textContent === 'Accept').click());
    await until(() => sent.some(([m, path]) => m === 'POST' && path === `/api/projects/demo/skill-proposals/${proposals[0].id}/decision`));
    assert.deepEqual(sent.findLast(([m]) => m === 'POST')[2], { accept: true, anyway: false });
    await page.step(() => row('release').click());
    await until('Tag it.');
    await page.step(() => [...dom.window.document.querySelectorAll('button')].find((b) => b.textContent === 'Reject').click());
    await until(() => sent.some(([m, path]) => m === 'POST' && path === `/api/projects/demo/skill-proposals/${proposals[1].id}/decision`));
    assert.deepEqual(sent.findLast(([m]) => m === 'POST')[2], { accept: false, reason: '' });
  });

  test('a SKILL.md imported (MI-115): its name, description and steps fill a new skill, what it does not take is named, and its owner makes it', async () => {
    await go('#demo/skills');
    await until('Import SKILL.md');
    const input = dom.window.document.getElementById('kb-skill-md');
    const file = new dom.window.File(['---\nname: Release\ndescription: When a release goes out\nlicense: MIT\n---\n# Release\n\n- Tag it.\n'], 'SKILL.md', { type: 'text/markdown' });
    await page.step(() => {
      Object.defineProperty(input, 'files', { value: [file], configurable: true });
      input.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    });
    await until('From a SKILL.md');
    const dialog = () => dom.window.document.querySelector('.mantine-Modal-content')?.textContent ?? '';
    assert.ok(dialog().includes('nor license'), 'what it does not take is named');
    assert.ok(dialog().includes('its scripts and other files do not'));
    await page.step(() => [...dom.window.document.querySelectorAll('button')].find((b) => b.textContent === 'Create it').click());
    await until(() => sent.some(([m, path]) => m === 'POST' && path === '/api/projects/demo/skills'));
    assert.deepEqual(sent.findLast(([m, path]) => m === 'POST' && path === '/api/projects/demo/skills')[2], {
      name: 'release',
      description: 'When a release goes out',
      extends: '',
      body: '# Release\n\n- Tag it.',
      files: [],
      enabled: true,
    });
  });

  test('the reviews: the list, one with its findings, the owner’s triage and an agent’s suggestion, and a card’s', async () => {
    await go('#demo/reviews/runs');
    // The review's title is on the dashboard's queue too, which may still show while the reviews load:
    // wait for the list itself (on a slow runner the title alone let the test go on too soon).
    await until(() => text().includes('Review of the export') && text().includes('2 to triage') && text().includes('Needs triage'), 'the reviews');
    assert.ok(dom.window.document.querySelector('[aria-label="Reviewed by the model that worked on it"]'), 'the list marks a review by the same model');
    await go('#demo/reviews/1');
    await until('A large export runs out of memory');
    assert.ok(dom.window.document.querySelector('[aria-label="Recorded: who and how"]'), 'the review is signed');
    assert.ok(dom.window.document.querySelector('[aria-label="Suggestion: who and how"]'), 'and so is a suggestion');
    assert.ok(dom.window.document.querySelector('[aria-label="Opinion: who and how"]'), 'and what other models say of a finding');
    for (const wanted of [
      'codex · some-model',
      'recorded by Owner through an agent',
      'One real problem, and a nit.',
      'Fails when:',
      'Suggested: one new card “Stream the export”',
      'Confirm all',
      'Rejected: The formatter wraps it.',
      'Triage again',
      '4 findings: 2 to triage, 1 with a card open, 1 rejected',
      'Reviewed by the model that worked on it',
      'some-model worked on DB-1 before this review.',
      'other-model found it too',
      'third-model disagrees: The second one is the totals row.',
    ]) {
      assert.ok(text().includes(wanted), `it shows ${wanted}`);
    }
    const location = dom.window.document.querySelector('a[href="https://github.com/a/b/blob/abcdef1234567/src/export.ts#L10"]');
    assert.ok(location, 'a finding links to its line, at the commit reviewed');
    await page.step(() => dom.window.document.querySelector('input[aria-label="Pick #2"]').click());
    await until('1 finding picked');
    await go('#demo/reviews/9');
    await until('That review is no longer here.');
    await page.step(() => page.legacy.openCard('DB-2'));
    await until('Code reviews');
    assert.ok(text().includes('2 to triage'));
    assert.ok(text().includes('CR-1 #3'));
    await page.step(() => page.legacy.closeDialog());
    assert.deepEqual(page.errors, []);
  });

  test('the dashboard: one queue of what waits on the owner, in the order of what it holds up, each line why now and its action; the flow a strip once there is work (MI-48)', async () => {
    const doc = dom.window.document;
    await go('#demo/dashboard');
    await until((d) => d.querySelector('.kb-queue-line'), 'the queue');
    // No count beside its title (MI-173): the lines below say what waits, one by one.
    const waitingTitle = doc.querySelector('section[aria-label="Waiting on you"] h4');
    assert.ok(waitingTitle && waitingTitle.textContent === 'Waiting on you', 'the queue’s title');
    assert.equal(waitingTitle.parentElement.querySelector('.mantine-Badge-root'), null, 'no count beside it');
    // The flow, once the project has work: a strip of its steps' numbers, the owner's marked while something waits at them.
    const chip = (name) => doc.querySelector(`.kb-flow-chip[data-step="${name}"]`);
    const count = (name) => chip(name)?.querySelector('.kb-flow-chip-count')?.textContent;
    assert.deepEqual(['proposed', 'todo', 'doing', 'waiting', 'review', 'done', 'adr_proposed', 'adr_cards', 'memory'].map(count), ['0', '1', '1', '0', '2', '1', '1', '1', '0']);
    // Decisions lead back to cards (MI-97): the open ones of the accepted ADR-2, neither done nor deleted.
    assert.equal(chip('adr_cards').textContent, '1 Carrying out decisions');
    assert.ok(!chip('adr_cards').hasAttribute('data-waits'), 'nothing of the owner’s');
    assert.ok(chip('review').hasAttribute('data-waits') && !chip('waiting').hasAttribute('data-waits'), 'findings wait for the owner; Waiting is empty');
    assert.ok(!doc.querySelector('.kb-flow-step'), 'no tiles');
    // The work going on at once (MI-109): each held card, its session, branch and pull request with its checks.
    const working = [...doc.querySelectorAll('.kb-working-line')];
    assert.equal(working.length, 1);
    assert.match(working[0].textContent, /^DB-1 Fix the invoice exportboard-ui · .+db-1-invoice#12 draftchecks fail$/);
    assert.equal(doc.querySelector('.kb-working').textContent.startsWith('Working now · 1 card'), true);
    await page.step(() => chip('review').click());
    await until(() => dom.window.location.hash === '#demo/reviews', 'the Code reviews page');
    await go('#demo/dashboard');
    await until((d) => d.querySelector('.kb-queue-line'), 'the queue again');
    // One queue, in the order of what each holds up: an agent's question, a decision, findings, what is late, the rest.
    const lines = () => [...doc.querySelectorAll('.kb-queue-line')];
    const kinds = () => lines().map((l) => l.dataset.kind);
    assert.deepEqual(kinds(), ['question', 'decision', 'findings', 'due', 'vault']);
    const line = (kind) => lines().find((l) => l.dataset.kind === kind);
    const why = (kind) => line(kind).querySelector('.kb-queue-why').textContent;
    const actions = (kind) => [...line(kind).querySelectorAll('.kb-queue-actions button')].map((b) => b.textContent);
    assert.match(why('question'), /^An agent asked (.+ ago|on .+); DB-2 waits on it: Round once or twice\?$/, 'and what waits on its answer');
    assert.equal(why('decision'), 'An agent advises to accept it: One database.');
    assert.equal(why('findings'), '2 findings to triage · keeps DB-1 from Done · 1 with an agent’s suggestion');
    assert.equal(why('due'), 'Late: was due 02/01/2020');
    assert.match(why('vault'), /: open the vault to take them in$/);
    assert.deepEqual([actions('question'), actions('decision'), actions('findings'), actions('due'), actions('vault')], [['Answer'], ['Decide'], ['Triage'], ['Open'], ['Open the vault']]);
    assert.equal(line('due').querySelector('.kb-queue-kind').textContent, 'Late');
    assert.ok(line('findings').textContent.includes('high'), 'how severe');
    // What each holds up and how long it waited (MI-111).
    const holds = (kind) => line(kind).querySelector('.kb-queue-holds')?.textContent ?? '';
    assert.deepEqual([holds('question'), holds('findings'), holds('due'), holds('vault')], ['Holds up 2 cards', 'Holds up 1 card', '', '']);
    assert.match(line('question').querySelector('.kb-queue-since').textContent, /^Waiting /);
    await sidebarTab('Menu');
    assert.equal(doc.querySelector('.kb-nav-home .mantine-Badge-root')?.textContent, '8', 'the sidebar counts every project’s, each proposed card and file');
    // An action goes to its page.
    await page.step(() => [...line('findings').querySelectorAll('button')].find((b) => b.textContent === 'Triage').click());
    await until(() => dom.window.location.hash === '#demo/reviews/1', 'the review to triage');
    // A line opens its card at its address, over the dashboard (MI-45).
    await go('#demo/dashboard');
    await until((d) => d.querySelector('.kb-queue-line'), 'the queue once more');
    await page.step(() => line('question').querySelector('.kb-queue-main').click());
    await until(() => dom.window.location.hash === '#demo/cards/DB-1', 'the card at its address');
    assert.ok(doc.querySelector('.kb-queue'), 'over the dashboard');
    await page.step(() => page.legacy.closeDialog());
    await until(() => dom.window.location.hash === '#demo/dashboard', 'closed, the dashboard again');
    // A card an agent proposed, after the findings, with Accept and Set aside; and what waits in another project, a click away.
    cards.push(card(9, 'Cache the totals', 'proposed'), card(10, 'Index the totals', 'proposed'));
    page.legacy.state.projects.push({ id: 'other', name: 'Other board', counts: {} });
    inbox.waiting.push({ project: 'other', key: 'OB-1', title: 'Elsewhere', status: 'waiting', at: '2026-10-26T12:00:00.000Z' });
    try {
      await page.step(() => page.legacy.refreshInbox());
      await page.step(() => page.legacy.reloadProject());
      await go('#demo/dashboard');
      await until(() => kinds().includes('proposed'), 'the proposed card');
      assert.deepEqual(kinds(), ['question', 'decision', 'findings', 'proposed', 'proposed', 'due', 'vault']);
      assert.deepEqual(actions('proposed'), ['Accept', 'Set aside']);
      assert.equal(count('proposed'), '2');
      // Several sorted at once (MI-111): every proposed card ticked to start, one taken off.
      const sort = [...doc.querySelectorAll('button')].find((b) => b.textContent === 'Sort the proposed…');
      await page.step(() => sort.click());
      await until((d) => d.querySelector('.kb-sort-proposed'), 'the proposed cards to sort');
      const boxes = () => [...doc.querySelectorAll('.kb-sort-proposed input[type="checkbox"]')];
      assert.deepEqual(boxes().map((b) => [b.getAttribute('aria-label'), b.checked]), [['DB-9 Cache the totals', true], ['DB-10 Index the totals', true]]);
      await page.step(() => boxes()[1].click());
      const buttons = () => [...doc.querySelectorAll('.mantine-Modal-content button')].map((b) => b.textContent.trim()).filter((t) => /^(Accept|Set aside)/.test(t));
      await until(() => buttons().includes('Accept 1'), 'one ticked');
      assert.deepEqual(buttons(), ['Set aside 1', 'Accept 1']);
      await page.step(() => doc.querySelector('.mantine-Modal-close')?.click());
      assert.ok(chip('proposed').hasAttribute('data-waits'));
      assert.ok(text().includes('Other board · 1'));
      assert.ok(!text().includes('Elsewhere'), 'another project’s lines are on its own dashboard');
    } finally {
      cards.splice(-2);
      page.legacy.state.projects.pop();
      inbox.waiting.pop();
      await page.step(() => page.legacy.refreshInbox());
      await page.step(() => page.legacy.reloadProject());
    }
    // A project without work: the flow whole, a tile for each step and what happens between them.
    const kept = { cards: page.legacy.state.cards, adrs: page.legacy.state.adrs };
    try {
      await page.step(() => Object.assign(page.legacy.state, { cards: [], adrs: [] }));
      await until((d) => d.querySelector('.kb-flow-step'), 'the tiles');
      const step = (name) => doc.querySelector(`.kb-flow-step[data-step="${name}"] .kb-flow-count`)?.textContent;
      assert.deepEqual(['proposed', 'todo', 'doing', 'waiting', 'review', 'done'].map(step), ['0', '0', '0', '0', '2', '0']);
      const says = [...doc.querySelectorAll('.kb-flow-says')].map((t) => t.textContent);
      for (const wanted of ['you take it', 'an agent claims it', 'it asks, you answer', 'an agent reviews it', 'you triage', 'you accept', 'their cards go to the board', 'you keep it in memory']) {
        assert.ok(says.includes(wanted), wanted);
      }
      // The way back from decisions to cards (MI-97), with how many are open, opening Decisions.
      const back = doc.querySelector('.kb-flow-back[data-step="adr_cards"]');
      assert.equal(back.querySelector('.kb-flow-back-count').textContent, '0 open');
      await page.step(() => back.click());
      await until(() => dom.window.location.hash === '#demo/adrs', 'the Decisions page');
    } finally {
      await page.step(() => Object.assign(page.legacy.state, kept));
    }
    assert.deepEqual(page.errors, []);
  });

  test('the first hour: Get started ticks itself, Connect an agent in words for every agent, and its owners close it (MI-46)', async () => {
    const doc = dom.window.document;
    project.start = { agent: false, repository: false, init: false, linked: false, currentState: true, claimed: false, closed: false };
    try {
      await page.step(() => page.legacy.reloadProject());
      await go('#demo/dashboard');
      await until('Get started');
      assert.ok(text().includes('1 of 4 done'), 'Current state is written');
      const steps = () => [...doc.querySelectorAll('.kb-start-step')].map((s) => [s.querySelector('p').textContent, s.hasAttribute('data-done')]);
      assert.deepEqual(steps(), [
        ['Connect an agent', false],
        ['Put the repository on the board', false],
        ['Write Current state', true],
        ['An agent takes a card', false],
      ]);
      assert.ok(text().includes('the prompt init demo'));
      // While no agent called MCP on the project, the bar says it in words.
      const bar = () => [...doc.querySelectorAll('.kb-header button')].find((b) => b.textContent === 'Connect an agent');
      assert.ok(bar(), 'Connect an agent in the bar');
      await page.step(() => bar().click());
      await until('Mem-Island is for every agent');
      const tab = (name) => [...doc.querySelectorAll('.mantine-Modal-content [role="tab"]')].find((t) => t.textContent === name);
      const tabs = [...doc.querySelectorAll('.mantine-Modal-content [role="tab"]')].map((t) => t.textContent);
      assert.deepEqual(tabs, ['Claude Code', 'Codex', 'Cursor', 'Any MCP client']);
      // No agent is the default (MI-148): none picked, its lines once one is, and the one picked kept.
      assert.ok(!doc.querySelector('.mantine-Modal-content [role="tab"][aria-selected="true"]'), 'no agent picked');
      assert.ok(text().includes('Pick your agent for its lines.') && !text().includes('claude mcp add'));
      await page.step(() => tab('Claude Code').click());
      await until('claude mcp add --scope user --transport http mem-island');
      await page.step(() => tab('Codex').click());
      await until('bearer_token_env_var = "MEM_ISLAND_TOKEN"');
      assert.equal(dom.window.localStorage.getItem('mem-island.agent'), 'codex', 'the agent picked, kept in the browser');
      await page.step(() => doc.querySelector('.mantine-Modal-close').click());
      // An agent connects and takes a card: the steps tick, the bar goes quiet.
      project.start = { ...project.start, agent: true, claimed: true };
      await page.step(() => page.legacy.reloadProject());
      await until('3 of 4 done');
      assert.ok(!bar(), 'the bar quiet once an agent called');
      // Its owner closes it before the last step.
      await page.step(() => doc.querySelector('[aria-label="Close the checklist"]').click());
      await until(() => sent.some(([m, path]) => m === 'POST' && path === '/api/projects/demo/start'), 'closed');
      await until(() => !text().includes('Get started'), 'gone');
    } finally {
      delete project.start;
      await page.step(() => page.legacy.reloadProject());
    }
    assert.deepEqual(page.errors, []);
  });

  test('the memory’s assistant: its advice on the dashboard, dismissed or put in the memory, and its settings', async () => {
    inbox.advice = [
      { project: 'demo', id: 1, kind: 'stale', document: { id: 'stack', name: 'Stack' }, source: { kind: 'card', key: 'DB-3', title: 'Move to Postgres' }, score: 0.9, model: 'jev-1', at: '2026-11-07T09:00:00.000Z' },
      { project: 'demo', id: 2, kind: 'decision', source: { kind: 'comment', key: 'DB-1', title: 'Fix the invoice export', id: 'c1', author: 'Ann', excerpt: 'Round once, at the end.' }, score: 0.85, model: 'jev-1', at: '2026-11-07T09:05:00.000Z' },
    ];
    const mark = sent.length;
    // A Memory document for the decision to go in.
    page.legacy.state.documents.push({ id: 'decided', name: 'Decided in conversation', folder: MEMORY_DIR, created: '2026-11-01T00:00:00Z', updated: '2026-11-01T00:00:00Z', size: 10 });
    try {
      await page.step(() => page.legacy.refreshInbox());
      await go('#demo/dashboard');
      await until('Stack may be out of date');
      for (const wanted of ['Stack may be out of date', 'DB-3 is done: Move to Postgres', 'A decision in a comment on DB-1', 'Ann: Round once, at the end.']) assert.ok(text().includes(wanted), wanted);
      const doc = dom.window.document;
      const row = (what) => [...doc.querySelectorAll('.kb-queue-line[data-kind="assistant"] .kb-queue-main')].find((r) => r.textContent.includes(what));
      // A decision goes to a Memory document, as the owner words its line.
      await page.step(() => row('A decision in a comment').click());
      await until('Add it to');
      const button = (label) => [...doc.querySelectorAll('.mantine-Modal-content button')].find((b) => b.textContent === label);
      await page.step(() => button('Add to the memory').click());
      await until(() => sent.length > mark, 'the advice closed');
      assert.equal(sent[mark][1], '/api/projects/demo/advice/2');
      assert.deepEqual([sent[mark][2].action, sent[mark][2].document], ['add', 'decided']);
      assert.match(sent[mark][2].text, /^- Round once, at the end\. \(Ann, DB-1, /);
      // The other is dismissed.
      await until(() => row('Stack may be out of date'), 'the stale line');
      await page.step(() => row('Stack may be out of date').click());
      await until(() => button('Dismiss'), 'its dialog');
      await page.step(() => button('Dismiss').click());
      await until(() => sent.length > mark + 1, 'the advice dismissed');
      assert.deepEqual(sent[mark + 1], ['POST', '/api/projects/demo/advice/1', { action: 'dismiss' }]);
      // Its settings, piece by piece, in Settings → Agents.
      await go('#demo/settings/agents');
      await until('The memory’s assistant');
      for (const wanted of ['Mark memory that may be out of date', 'Search by meaning', 'Check what agents write in the memory', 'Find decisions in comments']) assert.ok(text().includes(wanted), wanted);
    } finally {
      delete inbox.advice;
      sent.splice(mark);
      await page.step(() => page.legacy.reloadProject());
      await page.step(() => page.legacy.refreshInbox());
    }
    assert.deepEqual(page.errors, []);
  });

  test('the dashboard’s Insights: a period beside the one before it, a table for each section, and by model', async () => {
    const doc = dom.window.document;
    await go('#demo/dashboard');
    await until((d) => d.querySelector('.kb-queue-line'), 'the queue');
    await page.step(() => [...doc.querySelectorAll('.mantine-Tabs-tab')].find((t) => t.textContent === 'Insights').click());
    await until(() => dom.window.location.hash === '#demo/dashboard/insights', 'the Insights tab');
    await until('Cards taken back out of Done');
    // The last 30 days, today the last, beside the 30 before them.
    const days = ([a, b]) => (Date.parse(b.split('..')[1]) - Date.parse(a.split('..')[0])) / 864e5 + 1;
    const [a, b] = insightsAsked.at(-1);
    assert.deepEqual([days([a, a]), days([b, b]), Date.parse(a.split('..')[0]) - Date.parse(b.split('..')[1])], [30, 30, 864e5]);
    const row = (label) => [...doc.querySelectorAll('.kb-insights-table tr')].find((r) => r.firstChild?.textContent === label);
    const cells = (label) => [...row(label).children].slice(1).map((c) => c.textContent);
    assert.deepEqual(cells('Cards done'), ['5', '3', '+2']);
    assert.deepEqual(cells('Median days from started to done'), ['2.5 d', '2.5 d', '0']);
    assert.deepEqual(cells('Median time in Waiting'), ['30 h', '30 h', '0']);
    assert.deepEqual(cells('Critical and high findings'), ['1', '1', '0']);
    assert.deepEqual(cells('Findings that repeat an earlier one'), ['0', '1', '−1']);
    assert.deepEqual(cells('By agents'), ['3', '3', '0']);
    assert.deepEqual(cells('Share whose session read the memory first'), ['60%', '33%', '+27']);
    assert.deepEqual(cells('Accepted findings per card, not read first'), ['0.5', '0.5', '0']);
    assert.ok(text().includes('Mem-Island keeps MCP’s calls since 07/11/2026, for a year.'));
    assert.ok(row('some-model'), 'the first period by model');
    // The questions first (MI-54): a figure each, its n, its line over the period, and the period before.
    const questions = () => [...doc.querySelectorAll('.kb-question')];
    assert.deepEqual(
      questions().map((q) => q.querySelector('p').textContent),
      ['Is the memory read before the work?', 'How fast does work go?', 'What waits on people, and how long?', 'What do the reviews find?', 'Is the memory kept up?'],
    );
    const question = (id) => doc.querySelector(`.kb-question[data-question="${id}"]`);
    assert.equal(question('reading').querySelector('.kb-question-figure').textContent, '60%');
    assert.match(question('reading').textContent, /n = 5 · of 5 cards done that an agent took/);
    assert.match(question('reading').textContent, /Before: 33% \(n = 3\)/);
    assert.equal(question('reviews').querySelector('.kb-question-figure').textContent, '33%', 'the share of findings accepted');
    assert.ok(question('speed').querySelector('svg.kb-spark polyline'), 'a sparkline');
    assert.ok(text().includes('All figures'), 'the rest under All figures');
    assert.ok([...doc.querySelectorAll('button')].some((b) => b.textContent === 'Export CSV'), 'the periods as CSV');
    // A click lists what is behind a figure, a card at its address.
    await page.step(() => question('waiting').click());
    await until('30 h in Waiting');
    await page.step(() => [...doc.querySelectorAll('.kb-behind-line button')].find((b) => b.textContent === 'DB-2').click());
    await until(() => dom.window.location.hash === '#demo/cards/DB-2', 'the card at its address');
    await page.step(() => page.legacy.closeDialog());
    await until(() => dom.window.location.hash === '#demo/dashboard/insights', 'Insights again');
    // Another span asks again: the last 7 days, beside the 7 before.
    await page.step(() => [...doc.querySelectorAll('.mantine-SegmentedControl-label')].find((l) => l.textContent === '7 days').click());
    await until(() => days([insightsAsked.at(-1)[0], insightsAsked.at(-1)[0]]) === 7, 'the last 7 days');
    assert.equal(days([insightsAsked.at(-1)[1], insightsAsked.at(-1)[1]]), 7);
    // The Overview is the dashboard's first tab.
    await page.step(() => [...doc.querySelectorAll('.mantine-Tabs-tab')].find((t) => t.textContent === 'Overview').click());
    await until(() => dom.window.location.hash === '#demo/dashboard', 'the Overview');
    await until(() => doc.querySelector('.kb-flow-chip'), 'the flow');
    assert.deepEqual(page.errors, []);
  });

  test('the dashboard accepts the agents’ advice on several at once, nothing ticked at first, and the owner says which need no cards (MI-53)', async () => {
    // Several to accept, the exception to one at a time.
    inbox.decisions.push({ project: 'demo', number: 2, key: 'ADR-2', title: 'Back up to GitHub daily', advice: { action: 'memory', reason: '' }, at: '2026-10-27T12:00:00.000Z' });
    await page.step(() => page.legacy.refreshInbox());
    // An old link to the Inbox opens the dashboard.
    await go('#demo/inbox');
    await until('Accept several…');
    await page.step(() => [...dom.window.document.querySelectorAll('button')].find((b) => b.textContent === 'Accept several…').click());
    await until('Accept the agents’ advice');
    const modal = () => [...dom.window.document.querySelectorAll('.mantine-Modal-content')].find((m) => m.textContent.includes('Accept the agents’ advice'));
    assert.ok(modal().textContent.includes('ADR-1 Keep the vault in Postgres') && modal().textContent.includes('Accept it'));
    assert.ok(modal().textContent.includes('Context One database for everything.'), 'one to accept shows its first lines');
    const boxes = () => [...modal().querySelectorAll('input[type="checkbox"]')];
    assert.deepEqual(boxes().map((b) => b.checked), [false, false, false], 'nothing ticked at the start');
    assert.ok([...modal().querySelectorAll('button')].find((b) => b.textContent.trim() === 'Accept').disabled, 'nothing to accept yet');
    await page.step(() => boxes()[0].click());
    await page.step(() => boxes()[1].click());
    await page.step(() => [...modal().querySelectorAll('button')].find((b) => b.textContent === 'Accept 1').click());
    await until(() => sent.some(([m, path]) => m === 'POST' && path === '/api/projects/demo/adrs/confirm'));
    assert.deepEqual(sent.findLast(([m, path]) => m === 'POST' && path === '/api/projects/demo/adrs/confirm')[2], { adrs: [{ number: 1, noCards: true }] });
    await until('The advice on 1 decision accepted.');
    inbox.decisions.pop();
    await page.step(() => page.legacy.refreshInbox());
    assert.deepEqual(page.errors, []);
  });

  test('a gist an agent proposes is among the advice accepted at once, in full beside the one it replaces (MI-157)', async () => {
    inbox.decisions.push({
      project: 'demo',
      number: 2,
      key: 'ADR-2',
      title: 'Back up to GitHub daily',
      advice: { action: 'gist', reason: '', gist: 'Every night the board goes to GitHub, never less often.', from: 'Back up daily.' },
      at: '2026-10-27T12:00:00.000Z',
    });
    await page.step(() => page.legacy.refreshInbox());
    await go('#demo/dashboard');
    await until('An agent advises to write its gist: Every night the board goes to GitHub, never less often.');
    await page.step(() => [...dom.window.document.querySelectorAll('button')].find((b) => b.textContent === 'Accept several…').click());
    await until('Accept the agents’ advice');
    const modal = () => [...dom.window.document.querySelectorAll('.mantine-Modal-content')].find((m) => m.textContent.includes('Accept the agents’ advice'));
    assert.ok(modal().textContent.includes('Its gist: Every night the board goes to GitHub, never less often. (in place of: Back up daily.)'), 'the gist in full, and the one it replaces');
    const row = [...modal().querySelectorAll('.kb-confirm-row')].find((r) => r.textContent.includes('ADR-2'));
    assert.equal(row.querySelectorAll('input[type="checkbox"]').length, 1, 'no question of cards for a gist');
    await page.step(() => row.querySelector('input[type="checkbox"]').click());
    await page.step(() => [...modal().querySelectorAll('button')].find((b) => b.textContent === 'Accept 1').click());
    await until(() => sent.some(([m, path, b]) => m === 'POST' && path === '/api/projects/demo/adrs/confirm' && b.adrs?.[0]?.number === 2), 'the gist confirmed');
    assert.deepEqual(sent.findLast(([m, path]) => m === 'POST' && path === '/api/projects/demo/adrs/confirm')[2], { adrs: [{ number: 2 }] });
    inbox.decisions.pop();
    await page.step(() => page.legacy.refreshInbox());
    assert.deepEqual(page.errors, []);
  });

  test('the owner’s words on what agents propose: Accept or Set aside, on a card and on an advice; and Code review (MI-53)', async () => {
    const doc = dom.window.document;
    // In the card's dialog when one is open, else on the page.
    const button = (name) => [...(doc.querySelector('.mantine-Modal-content') ?? doc).querySelectorAll('button')].find((b) => b.textContent === name);
    // An advice set aside: the decision stays proposed.
    await go('#demo/adrs/1');
    await until('Set it aside');
    await page.step(() => button('Set it aside').click());
    await until(() => sent.some(([m, path]) => m === 'DELETE' && path === '/api/projects/demo/adrs/1/advice'), 'set aside');
    await until('The advice is set aside.');
    // A proposed card: Accept takes it into To do, Set aside deletes it.
    cards.push(card(30, 'Index the exports', 'proposed'), card(31, 'Cache the exports', 'proposed'));
    await page.step(() => page.legacy.reloadProject());
    await page.step(() => page.legacy.openCard('DB-30'));
    await until('An agent proposed this card');
    await page.step(() => button('Accept').click());
    await until(() => sent.some(([m, path, change]) => m === 'PATCH' && path.endsWith('/cards/DB-30') && change.status === 'todo'), 'into To do');
    await until('DB-30 is in To do.');
    await page.step(() => page.legacy.closeDialog());
    await page.step(() => page.legacy.openCard('DB-31'));
    await until(() => doc.querySelector('.kb-dlg-meta .kb-key')?.textContent === 'DB-31', 'the other');
    await page.step(() => button('Set aside').click());
    await until('DB-31 set aside. Settings → Deleted brings it back.');
    assert.ok(!doc.querySelector('.kb-dlg-meta'), 'its dialog closed');
    cards.splice(cards.findIndex((c) => c.key === 'DB-30'), 2);
    await page.step(() => page.legacy.reloadProject());
    // The Reviews page is Code reviews, its tabs Findings and Runs.
    await go('#demo/reviews');
    await until((d) => [...d.querySelectorAll('.kb-title')].some((t) => t.textContent === 'Code reviews'), 'Code reviews');
    assert.ok([...doc.querySelectorAll('[role="tab"]')].some((t) => t.textContent === 'Runs'));
    await sidebarTab('Menu');
    assert.ok([...doc.querySelectorAll('.mantine-NavLink-label')].some((l) => l.textContent === 'Code reviews'), 'in the sidebar too');
    assert.deepEqual(page.errors, []);
  });

  test('the Files in folders: a folder opens onto its documents, and a document dragged onto one goes in it', async () => {
    const doc = dom.window.document;
    await go('#demo');
    await sidebarTab('Files');
    await until((d) => d.querySelector('[aria-label="Folder Reports"]'), 'the folder Reports');
    const expanded = (name) => doc.querySelector(`[aria-label="Folder ${name}"]`).hasAttribute('data-expanded');
    assert.deepEqual([expanded('Memory'), expanded('Reports')], [false, false], 'closed unless opened');
    await page.step(() => doc.querySelector('[aria-label="Folder Reports"]').click());
    await until(() => expanded('Reports'), 'Reports open');
    assert.deepEqual(JSON.parse(dom.window.localStorage.getItem('mem-island-open-folders')), [FOLDER], 'as the browser keeps it');
    assert.ok(text().includes('June'), 'with its document');
    assert.ok(!doc.querySelector('[aria-label="Folder Reports"] [data-rotate]'), 'its count and ⋮ stay as they are when it opens');
    const bodies = [...doc.querySelectorAll('.kb-doc-link .mantine-NavLink-body')];
    assert.ok(bodies.length >= 3 && bodies.every((l) => l.hasAttribute('data-no-wrap')), 'each name on one line, cut with …');
    // Runbook, in no folder, dragged onto Reports.
    const runbook = [...doc.querySelectorAll('.kb-doc-link')].find((l) => l.textContent === 'Runbook');
    const folder = doc.querySelector('[aria-label="Folder Reports"]').closest('.kb-folder');
    await page.step(() => runbook.dispatchEvent(new dom.window.Event('dragstart', { bubbles: true })));
    await page.step(() => folder.dispatchEvent(new dom.window.Event('dragover', { bubbles: true, cancelable: true })));
    assert.ok(folder.hasAttribute('data-over'), 'the folder shows it takes it');
    await page.step(() => folder.dispatchEvent(new dom.window.Event('drop', { bubbles: true, cancelable: true })));
    await until(() => sent.some(([method, path, change]) => method === 'PATCH' && path.endsWith(`/documents/${DOC}`) && change.folder === FOLDER), 'the move');
    // The folder's ⋮, and New folder.
    await page.step(() => doc.querySelector('[aria-label="Folder Reports: more"]').click());
    await until((d) => [...d.querySelectorAll('.mantine-Menu-item')].some((i) => i.textContent === 'New document here'), 'the folder menu');
    assert.deepEqual(
      [...doc.querySelectorAll('.mantine-Menu-item')].map((i) => i.textContent),
      ['New document here', 'Upload hereMarkdown or plain text, up to 1 MB each', 'Rename', 'Delete folder'],
      'and what Files takes, where a file is added (MI-50)',
    );
    await page.step(() => [...doc.querySelectorAll('.mantine-Menu-item')].find((i) => i.textContent === 'Rename').click());
    await until('Rename Reports');
    assert.equal(doc.querySelector('input[placeholder="Reports, Notes, Runbooks…"]')?.value, 'Reports');
    await page.step(() => [...doc.querySelectorAll('button')].find((b) => b.textContent === 'Cancel').click());
    // Memory keeps its name and stays: its ⋮ says so, with no Rename or Delete.
    await page.step(() => doc.querySelector('[aria-label="Folder Memory: more"]').click());
    await until('it keeps its name and stays');
    assert.deepEqual(
      [...doc.querySelector('.kb-folder-kept').closest('.mantine-Menu-dropdown').querySelectorAll('.mantine-Menu-item')].map((i) => i.textContent),
      ['New document here', 'Upload hereMarkdown or plain text, up to 1 MB each'],
    );
    await page.step(() => doc.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    await page.step(() => doc.querySelector('[aria-label="New folder"]').click());
    await until('One level: a folder holds documents, not other folders.');
    await page.step(() => [...doc.querySelectorAll('button')].find((b) => b.textContent === 'Cancel').click());
    // A document on the page opens its folder.
    await page.step(() => doc.querySelector('[aria-label="Folder Reports"]').click());
    await until(() => !expanded('Reports'), 'Reports closed');
    await go(`#demo/files/${FOLDER_DOC}`);
    await until(() => expanded('Reports'), 'Reports open for June');
    // A document's page moves it too.
    await go(`#demo/files/${DOC}`);
    await until((d) => d.querySelector('input[aria-label="Folder"]'), 'the folder of the document');
    assert.equal(doc.querySelector('input[aria-label="Folder"]').value, 'No folder');
    assert.deepEqual(page.errors, []);
  });

  test('the sidebar’s two tabs (MI-94): Menu in two groups, Files with the tree, a document’s address showing Files, and the Menu tab’s count', async () => {
    const doc = dom.window.document;
    const labels = (within) => [...within.querySelectorAll('.mantine-NavLink-label')].map((l) => l.textContent);
    await go('#demo');
    await sidebarTab('Menu');
    // Under the project picker, the two tabs.
    const inner = doc.querySelector('nav.kb-sidebar .kb-sidebar-inner');
    assert.deepEqual([...inner.children].slice(0, 2).map((c) => c.className.split(' ').find((n) => n.startsWith('kb-'))), ['kb-sidebar-project', 'kb-side-tabs']);
    assert.deepEqual(sidebarTabs().map((t) => t.textContent), ['Menu', 'Files'], 'no count on Menu while it shows');
    // Menu: Dashboard and Agents, then Knowledge and Work, each under its heading, with their counts.
    assert.deepEqual(labels(doc.querySelector('.kb-nav-home')), ['Dashboard', 'Agents']);
    assert.deepEqual(
      [...doc.querySelectorAll('.kb-nav-group')].map((g) => [doc.getElementById(g.getAttribute('aria-labelledby')).textContent, labels(g)]),
      [
        // The Map under Decisions, its icon in a colour of its own, on a wide screen (MI-177).
        ['Knowledge', ['Memory', 'Entities', 'Decisions', 'Map']],
        ['Work', ['Tasks', 'Skills', 'Code reviews']],
      ],
    );
    assert.ok(doc.querySelector('.kb-nav-map .kb-map-icon'), 'the Map’s icon in its colour');
    const counts = () => Object.fromEntries([...doc.querySelectorAll('.kb-nav .mantine-NavLink-root')].map((l) => [l.querySelector('.mantine-NavLink-label').textContent, l.querySelector('.mantine-Badge-label')?.textContent ?? '']));
    const waits = counts().Dashboard;
    assert.ok(Number(waits) > 0 && Number(counts().Tasks) > 0, 'the counts they had');
    assert.ok(!doc.querySelector('.kb-docs'), 'no tree under the menu');
    // Files: the tree with the height, and the ways to add one at its top; Memory stays in it.
    await sidebarTab('Files');
    assert.ok(!doc.querySelector('.kb-nav'), 'the menu makes way');
    const panel = doc.querySelector('.kb-side-tabs [role="tabpanel"]:not(:empty)');
    assert.deepEqual([...panel.children].map((c) => c.className.split(' ').find((n) => n.startsWith('kb-'))), ['kb-files-bar', 'kb-docs'], 'the tree alone under its bar');
    assert.deepEqual([...panel.querySelectorAll('.kb-files-bar button')].map((b) => b.getAttribute('aria-label')), ['New document', 'New folder', 'Upload Markdown files']);
    assert.ok(doc.querySelector('[aria-label="Folder Memory"]') && doc.querySelector('[aria-label="Folder Reports"]'), 'the folders, Memory among them');
    // While Files shows, the Menu tab carries what the Dashboard's badge counts.
    assert.deepEqual(sidebarTabs().map((t) => t.textContent), [`Menu${waits}`, 'Files']);
    // Another page leaves the tab where the user put it.
    await go('#demo/adrs');
    await until('Decisions');
    assert.equal(sidebarShows(), 'Files');
    await sidebarTab('Menu');
    await go('#demo/dashboard');
    assert.equal(sidebarShows(), 'Menu');
    // A document's address shows Files with the document marked, however it was opened.
    await go(`#demo/files/${DOC}`);
    await until(() => sidebarShows() === 'Files', 'Files, for the document');
    assert.equal(doc.querySelector('.kb-doc-link[data-active]')?.textContent, 'Runbook');
    // On its page the user may still look at the menu; the next document shows Files again.
    await sidebarTab('Menu');
    assert.ok(!doc.querySelector('.kb-nav .mantine-NavLink-root[data-active]'), 'no page of the menu is the one open');
    await go(`#demo/files/${FOLDER_DOC}`);
    await until(() => sidebarShows() === 'Files', 'Files, for the next document');
    await until(() => doc.querySelector('.kb-doc-link[data-active]')?.textContent === 'June', 'June marked, its folder open');
    // A phone's drawer has the same two tabs, on the one the page left.
    await page.step(() => screen.phone(true));
    try {
      await until((d) => d.querySelector('button[aria-label="Menu"]'), 'the header’s button');
      assert.ok(!doc.querySelector('nav.kb-sidebar'), 'no sidebar beside the page');
      await page.step(() => doc.querySelector('button[aria-label="Menu"]').click());
      await until((d) => d.querySelector('.kb-sidebar-drawer .kb-side-tabs'), 'the drawer');
      assert.deepEqual(sidebarTabs().map((t) => t.textContent), [`Menu${waits}`, 'Files']);
      assert.equal(sidebarShows(), 'Files');
      assert.equal(doc.querySelector('.kb-sidebar-drawer .kb-doc-link[data-active]')?.textContent, 'June');
      await sidebarTab('Menu');
      // A page of the menu closes the drawer. (jsdom then follows the link's missing href to the page's own
      // address without its hash, which no browser does: the address is not read here, and is set again.)
      await page.step(() => [...doc.querySelectorAll('.kb-sidebar-drawer .kb-nav .mantine-NavLink-root')].find((l) => l.textContent.startsWith('Tasks')).click());
      await until((d) => !d.querySelector('.kb-sidebar-drawer'), 'the drawer closed');
      await until((d) => d.querySelector('[data-key="DB-2"]'), 'the tasks');
    } finally {
      await page.step(() => screen.phone(false));
      await go('#demo');
    }
    await until((d) => d.querySelector('nav.kb-sidebar'), 'the sidebar again');
    assert.equal(sidebarShows(), 'Menu', 'as the drawer left it');
    // No address changed, and the foot is as it was.
    assert.deepEqual([...doc.querySelectorAll('.kb-sidebar-foot button')].map((b) => b.getAttribute('aria-label')), ['Account', 'Project settings', 'Vault']);
    assert.deepEqual(page.errors, []);
  });

  test('the search: the header’s button opens it, each kind under its heading, the words marked, and a result opens its page', async () => {
    const doc = dom.window.document;
    await go('#demo');
    await until((d) => d.querySelector('button[aria-label="Search"]'), 'the search button');
    await page.step(() => doc.querySelector('button[aria-label="Search"]').click());
    await until((d) => d.querySelector('input[aria-label="Search the project"]'), 'the search box');
    await until('Type a word or two');
    const box = doc.querySelector('input[aria-label="Search the project"]');
    await page.step(() => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set.call(box, 'export');
      box.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    });
    await until((d) => d.querySelector('.kb-search-action'), 'the results');
    assert.deepEqual(sent.filter(([, path]) => path === '/api/projects/demo/search').map(([, , change]) => change.q), ['export'], 'asked once, after the last key');
    const groups = [...doc.querySelectorAll('.mantine-Spotlight-actionsGroup')].map((g) => g.style.getPropertyValue('--spotlight-label'));
    assert.deepEqual(groups, ["'Cards · 3'", "'Files · 1'", "'Entities · 1'", "'Review findings · 1'"], 'each kind under its heading, in order');
    assert.deepEqual([...doc.querySelectorAll('.kb-search-action mark')].map((m) => m.textContent), ['export', 'export', 'export', 'export', 'export']);
    assert.equal([...doc.querySelectorAll('.kb-search-action')].find((a) => a.textContent.includes('Trading partner')).textContent, 'Trading partnerEntityIts orders go to the export desk', 'an entity, with its own kind');
    assert.ok(text().includes('2 more: another word narrows them.'));
    assert.ok(text().includes('In progress') && text().includes('high'), 'where each stands');
    assert.ok(doc.querySelector('.kb-search-action[data-selected]')?.textContent.includes('Fix the invoice export'), 'Enter opens the first');
    await page.step(() => [...doc.querySelectorAll('.kb-search-action')].find((a) => a.textContent.includes('Runbook')).click());
    await until(() => dom.window.location.hash === `#demo/files/${DOC}`, 'the document opened');
    await until((d) => !d.querySelector('input[aria-label="Search the project"]'), 'the search closed');
    // Again, and a card opens in its dialog.
    await page.step(() => doc.querySelector('button[aria-label="Search"]').click());
    await until((d) => d.querySelector('input[aria-label="Search the project"]'), 'the search box again');
    const again = doc.querySelector('input[aria-label="Search the project"]');
    assert.equal(again.value, '', 'a new search each time');
    await page.step(() => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set.call(again, 'export');
      again.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    });
    await until((d) => d.querySelector('.kb-search-action'), 'the results');
    await page.step(() => [...doc.querySelectorAll('.kb-search-action')].find((a) => a.textContent.includes('Fix the invoice export')).click());
    await until('Which column order?');
    await page.step(() => page.legacy.closeDialog());
    // And an entity opens its page (MI-88).
    await page.step(() => doc.querySelector('button[aria-label="Search"]').click());
    await until((d) => d.querySelector('input[aria-label="Search the project"]'), 'the search box, a third time');
    const third = doc.querySelector('input[aria-label="Search the project"]');
    await page.step(() => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set.call(third, 'export');
      third.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    });
    await until((d) => d.querySelector('.kb-search-action'), 'the results');
    await page.step(() => [...doc.querySelectorAll('.kb-search-action')].find((a) => a.textContent.includes('Trading partner')).click());
    await until(() => dom.window.location.hash === `#demo/entities/${PARTNER}`, 'the entity opened');
    assert.deepEqual(page.errors, []);
  });

  test('the search through every project, a card it found shown on the board, and the board’s own field a filter (MI-52)', async () => {
    const doc = dom.window.document;
    const projects = page.legacy.state.projects;
    const added = !projects.some((p) => p.id === 'other');
    if (added) projects.push({ id: 'other', name: 'Other board', counts: {} });
    await go('#demo');
    await until((d) => d.querySelector('input[aria-label="Filter cards"]'), 'the board’s field');
    assert.equal(doc.querySelector('input[aria-label="Filter cards"]').placeholder, 'Filter cards');
    await page.step(() => doc.querySelector('button[aria-label="Search"]').click());
    await until((d) => d.querySelector('[aria-label="Where to search"]'), 'where to search');
    await page.step(() => [...doc.querySelectorAll('[aria-label="Where to search"] label')].find((l) => l.textContent === 'Every project').click());
    await until((d) => d.querySelector('input[aria-label="Search every project"]'), 'every project');
    const box = doc.querySelector('input[aria-label="Search every project"]');
    await page.step(() => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set.call(box, 'export');
      box.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    });
    await until((d) => d.querySelectorAll('.kb-search-action').length === 2, 'what each project holds');
    assert.ok(sent.some(([, path, change]) => path === '/api/search' && change.q === 'export'), 'one call for every project');
    const groups = [...doc.querySelectorAll('.mantine-Spotlight-actionsGroup')].map((g) => g.style.getPropertyValue('--spotlight-label'));
    assert.deepEqual(groups, ["'Demo board · Cards · 1'", "'Other board · Files · 1'"], 'by project, then kind');
    // A card it found opens at its address, and shows on the board.
    await page.step(() => [...doc.querySelectorAll('.kb-search-action')].find((a) => a.textContent.includes('Fix the invoice export')).click());
    await until(() => dom.window.location.hash === '#demo/cards/DB-1', 'the card at its address');
    await until((d) => [...d.querySelectorAll('button')].some((b) => b.textContent === 'Show on the board'), 'Show on the board');
    await page.step(() => [...doc.querySelectorAll('button')].find((b) => b.textContent === 'Show on the board').click());
    await until(() => dom.window.location.hash === '#demo' && !doc.querySelector('.kb-dlg-meta'), 'the board, the card closed');
    await until((d) => d.querySelector('.kb-board [data-key="DB-1"][data-found]'), 'the card marked on it');
    if (added) projects.splice(projects.findIndex((p) => p.id === 'other'), 1);
    assert.deepEqual(page.errors, []);
  });

  test('the memory: what every session reads, what taking a card adds, and what an agent reads when it asks', async () => {
    const doc = dom.window.document;
    // The memory as a brief first (MI-47): what the agents know, in words, without a tool's name or a count of characters.
    await go('#demo/memory');
    await until('The rest of its memory');
    const brief = () => doc.querySelector('.kb-main [role="tabpanel"]')?.textContent ?? '';
    assert.ok(brief().includes('Where things are') && brief().includes('The DNS is at Cloudflare.'), 'a document by its title and first lines');
    assert.ok(brief().includes('ADR-2') && brief().includes('Back up to GitHub daily'), 'a decision kept in memory, in a line');
    assert.ok(brief().includes('One of them does not fit in what agents read before their work'), 'past the budget, in words');
    assert.ok(!/get_project|characters/.test(brief()), 'no tool’s name, no count of characters');
    await page.step(() => [...doc.querySelectorAll('button')].find((b) => b.textContent === 'Set what goes first').click());
    await until(() => dom.window.location.hash === '#demo/memory/receives', 'the order, in What an agent receives');
    await until('What it knows of the project');
    await sidebarTab('Menu');
    assert.equal(doc.querySelector('.kb-nav .mantine-NavLink-root[data-active]')?.textContent, 'Memory', 'the sidebar’s Memory');
    for (const wanted of ['Every session reads about 14k characters of Mem-Island before it starts', 'Where things are', 'ADR-2 Back up to GitHub daily', 'Name only: past the budget', 'One item of the memory does not fit in its limit of 8.0k tokens (the core) or 4.0k (the brief)', '8 tokens, under 1% of the core’s limit', 'Decisions: 1.2k of 10k tokens, 26 named', 'Documents of Files: 3.0k of 3.0k tokens, 40 named, 5 more past it', 'The MCP server’s instructions', '6.6k characters']) {
      assert.ok(text().includes(wanted), wanted);
    }
    // Each thing it reads opens in place, as the agent reads it.
    assert.ok(!text().includes('Cloudflare'));
    const toggle = (title) => [...doc.querySelectorAll('.kb-memory-toggle')].find((b) => b.textContent.includes(title));
    await page.step(() => toggle('Where things are').click());
    await until(() => doc.querySelector('.kb-memory-text strong')?.textContent === 'Cloudflare', 'the document’s text');
    assert.equal(toggle('Zz long').disabled, true, 'a name alone has no text to open');
    await page.step(() => toggle('get_project').click());
    await until(() => [...doc.querySelectorAll('.kb-memory-raw')].some((c) => c.textContent.includes('"decisionsInMemory"')), 'get_project’s answer');

    // Its owners order it: a decision moved up goes before the document past the budget.
    const titles = () => [...doc.querySelectorAll('.kb-memory-title')].map((t) => t.textContent).filter((t) => t !== 'get_project' && !t.includes('AGENTS') && !t.includes('MCP'));
    assert.deepEqual(titles(), ['Where things are', 'Zz long', 'ADR-2 Back up to GitHub daily']);
    const arrow = (label) => doc.querySelector(`button[aria-label="${label}"]`);
    assert.equal(arrow('Move Where things are up').disabled, true, 'the first goes no higher');
    await page.step(() => arrow('Move ADR-2 up').click());
    await until(() => sent.some(([m, path, change]) => m === 'PATCH' && path === '/api/projects/demo' && change.memory?.order), 'the order saved');
    assert.deepEqual(sent.findLast(([m, path]) => m === 'PATCH' && path === '/api/projects/demo')[2], {
      memory: { order: [DOC, 'ADR-2', '9c3e2a4b-5d6f-4a7b-8c9d-0e1f2a3b4c5d'] },
    });
    await until(() => titles()[1] === 'ADR-2 Back up to GitHub daily', 'the new order');
    // And its budget.
    const budget = doc.querySelector('.kb-memory-budget input');
    assert.equal(budget.value, '8,000');
    await page.step(() => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set.call(budget, '50000');
      budget.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    });
    await page.step(() => [...doc.querySelectorAll('button')].find((b) => b.textContent === 'Save' && b.closest('.mantine-Paper-root')?.contains(budget)).click());
    await until(() => sent.some(([m, path, change]) => m === 'PATCH' && path === '/api/projects/demo' && change.memory?.budget), 'the budget saved');
    assert.deepEqual(sent.findLast(([m, path]) => m === 'PATCH' && path === '/api/projects/demo')[2], { memory: { budget: 50_000 } });
    await until('its limit of 50k tokens');
    delete memoryView.order;
    memoryView.budget = 8_000;

    // Taking a card: the first of To do, unless another is picked.
    await page.step(() => [...doc.querySelectorAll('.mantine-Tabs-tab')].find((t) => t.textContent === 'Taking a card').click());
    await until(() => dom.window.location.hash === '#demo/memory/card', 'its address');
    await until('What taking DB-2 reads');
    assert.ok(sent.some(([, path, q]) => path === '/api/projects/demo/memory' && q.card === 'DB-2'));
    for (const wanted of ['Taking DB-2 adds about 2.5k characters', 'The steps of work_on', 'get_card DB-2', 'get_adr ADR-1 Keep the vault in Postgres']) assert.ok(text().includes(wanted), wanted);

    // What it reads only when it asks.
    await go('#demo/memory/asks');
    await until('1 review, 4 findings');
    for (const wanted of ['June', 'Reports', 'ADR-1', 'Keep the vault in Postgres', 'To do 1']) assert.ok(text().includes(wanted), wanted);
    assert.deepEqual(page.errors, []);
  });

  test('a summary into the memory: the model writes it from a document, never from a decision, and the pages say when it is behind (MI-160)', async () => {
    const doc = dom.window.document;
    const button = (label) => [...doc.querySelectorAll('button')].find((b) => b.textContent === label);
    // Without a model on the Function, no button.
    await go(`#demo/files/${DOC}`);
    await until('Deploy with');
    assert.ok(!button('Summarize'));
    page.legacy.cloud.session = { summaries: { model: 'deepseek-flash', provider: 'api.deepseek.com' } };
    try {
      await go('#demo/adrs/2');
      await go(`#demo/files/${DOC}`);
      await until(() => button('Summarize'), 'the button');
      await page.step(() => button('Summarize').click());
      await until(() => sent.some(([m, path]) => m === 'POST' && path === `/api/projects/demo/documents/${DOC}/summary`), 'the request');
      await until('The summary is in Memory: Runbook (summary)');
      await until('Summarized in memory');
      assert.ok(!button('Summarize'), 'once there, until the document changes');
      // A decision is never summarized: the index gives it by its gist.
      await go('#demo/adrs/1');
      await until('Keep the vault in Postgres');
      assert.ok(!button('Summarize'), 'none for a proposed ADR');
      await go('#demo/adrs/2');
      await until('Back up to GitHub daily');
      assert.ok(!button('Summarize'), 'none for an accepted one either');
      // The Memory page says which of its documents are summaries, and which are behind.
      memoryView.project.answer.memory.push({ id: SUMMARY, name: 'Runbook (summary)', updated: '2026-11-03T10:00:00Z', summaryOf: { document: DOC, name: 'Runbook' }, behind: true, body: 'Deploy.' });
      await go('#demo/memory/receives');
      await until('a summary of Runbook');
      assert.ok(text().includes('Behind its source') && button('Summarize again'), 'and has it written again');
      // An ADR's summary says where its decision stands; one superseded since is not written again.
      memoryView.project.answer.memory.push({
        id: 'b2c3d4e5-0000-4000-8000-000000000000',
        name: 'ADR-2 Back up to GitHub daily (summary)',
        updated: '2026-11-03T10:00:00Z',
        summaryOf: { adr: 'ADR-2', status: 'superseded' },
        behind: true,
        body: 'Daily.',
      });
      await go('#demo/files');
      await go('#demo/memory/receives');
      await until('a summary of ADR-2');
      assert.ok(text().includes('Superseded'), 'its status, as a badge');
      assert.ok(text().includes('A summary of a decision'), 'marked, for its owner to delete');
      assert.ok(text().includes('the memory gives every accepted decision by its gist now'), 'and said in words');
      assert.equal([...doc.querySelectorAll('button')].filter((b) => b.textContent === 'Summarize again').length, 1, 'only the document’s');
    } finally {
      page.legacy.cloud.session = null;
      const { answer } = memoryView.project;
      answer.memory = answer.memory.filter((m) => m.id !== SUMMARY && m.id !== 'b2c3d4e5-0000-4000-8000-000000000000');
      summaryDocs.length = 0;
      await page.step(() => page.legacy.reloadProject());
    }
    assert.deepEqual(page.errors, []);
  });

  test('no projects yet: the empty board has its own New project button (MI-77)', async () => {
    const doc = dom.window.document;
    const { projects, projectId, project: open } = page.legacy.state;
    const draw = (change) =>
      page.step(() => {
        Object.assign(page.legacy.state, change);
        page.legacy.render();
      });
    await go('#demo/tasks');
    try {
      await draw({ projects: [], projectId: null, project: null });
      await until(() => doc.querySelector('.kb-empty'), 'the empty board');
      assert.ok(doc.querySelector('.kb-empty').textContent.includes('No projects yet'));
      const button = [...doc.querySelectorAll('.kb-empty button')].find((b) => b.textContent === 'New project');
      assert.ok(button, 'its button');
      await page.step(() => button.click());
      await until(() => [...doc.querySelectorAll('.mantine-Modal-content label')].some((l) => l.textContent === 'From an export (.zip)'), 'the dialog');
      await page.step(() => doc.querySelector('.mantine-Modal-content .mantine-Modal-close').click());
      await until(() => !doc.querySelector('.mantine-Modal-content'), 'the dialog closed');
    } finally {
      await draw({ projects, projectId, project: open });
    }
    await until(() => doc.querySelector('.kb-board'), 'the board again');
    assert.deepEqual(page.errors, []);
  });

  test('the projects’ page (MI-80): the logo opens it, a row a project with what waits on you, its agents at work and its last change, and a click opens its Dashboard', async () => {
    const doc = dom.window.document;
    await go('#demo/tasks');
    await until(() => doc.querySelector('.kb-board'), 'the board');
    await page.step(() => doc.querySelector('button.kb-brand').click());
    await until(() => doc.querySelector('.kb-projects-grid [data-project="demo"]'), 'the project’s row');
    assert.equal(dom.window.location.hash, '#demo/projects');
    assert.deepEqual([...doc.querySelectorAll('.kb-projects-grid th')].map((th) => th.textContent), ['Project', 'Waiting on you', 'Agents at work', 'Last change']);
    const cells = () => [...doc.querySelectorAll('.kb-projects-grid [data-project="demo"] td')].map((td) => td.textContent);
    // The session holding DB-1 (GET /api/agents), once it is read.
    await until(() => cells()[2] === '1', 'its agent at work');
    assert.ok(cells()[0].startsWith('Demo board') && cells()[0].includes('Cards for the smoke test.'), cells()[0]);
    // What waits on you in it, as the sidebar's Dashboard counts it (the one project there is).
    await sidebarTab('Menu');
    const dashboard = [...doc.querySelectorAll('.kb-nav .mantine-NavLink-root')].find((l) => l.querySelector('.mantine-NavLink-label')?.textContent === 'Dashboard');
    assert.equal(cells()[1], dashboard.querySelector('.mantine-Badge-label').textContent);
    assert.ok(Number(cells()[1]) > 0);
    assert.equal(cells()[3], '2 hours ago');
    // A click on the row: its Dashboard.
    await page.step(() => doc.querySelector('.kb-projects-grid [data-project="demo"] .kb-grid-open').click());
    await until(() => dom.window.location.hash === '#demo/dashboard', 'the Dashboard’s address');
    await until('Waiting on you');
    await go('#demo/tasks');
    assert.deepEqual(page.errors, []);
  });

  test('the board’s language: the new project dialog proposes the browser’s, and its owners change it in Settings', async () => {
    const doc = dom.window.document;
    const labelled = (text) => [...doc.querySelectorAll('label')].find((l) => l.textContent.startsWith(text))?.control;
    // jsdom's browser speaks en-US: English is proposed.
    await page.step(() => doc.querySelector('[aria-label="New project"]').click());
    await until(() => labelled('The board’s language'), 'the dialog');
    assert.equal(labelled('The board’s language').value, 'English (en)');
    // Or from an export (MI-41): what it brings and what does not come back; its id taken here, another given.
    await page.step(() => [...doc.querySelectorAll('label')].find((l) => l.textContent === 'From an export (.zip)').click());
    await until('The export');
    const picker = doc.querySelector('.mantine-Modal-content input[type="file"]');
    await page.step(() => {
      Object.defineProperty(picker, 'files', { value: [new dom.window.File(['PK'], 'demo.zip', { type: 'application/zip' })], configurable: true });
      picker.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    });
    await until('What does not come back');
    for (const wanted of ['3 cards, 2 documents, 1 decision, 0 reviews, 1 skill, and its vault with 2 files', 'demo is taken in this workspace', 'its GitHub link']) assert.ok(text().includes(wanted), wanted);
    const importButton = () => [...doc.querySelectorAll('button')].find((b) => b.textContent === 'Import project');
    assert.equal(importButton().disabled, true, 'not until it has an id');
    await page.step(() => {
      const field = labelled('Its id');
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set.call(field, 'demo-2');
      field.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    });
    await page.step(() => importButton().click());
    await until(() => sent.some(([m, path]) => m === 'POST' && path === '/api/projects/import?id=demo-2&name=Demo+board'), 'imported');
    await page.step(() => doc.querySelector('.mantine-Modal-close')?.click());
    // In Settings, its owners make it Greek.
    await go('#demo/dashboard');
    await go('#demo/settings');
    await until(() => labelled('The board’s language'), 'the setting');
    assert.equal(labelled('The board’s language').value, 'English (en)');
    await page.step(() => labelled('The board’s language').click());
    await until(() => [...doc.querySelectorAll('[role="option"]')].some((o) => o.textContent === 'Greek (el)'), 'the languages');
    await page.step(() => [...doc.querySelectorAll('[role="option"]')].find((o) => o.textContent === 'Greek (el)').click());
    await page.step(() => [...doc.querySelectorAll('.kb-settings-panel button')].find((b) => b.textContent === 'Save').click());
    await until(() => sent.some(([m, path, b]) => m === 'PATCH' && path === '/api/projects/demo' && b.language === 'el'), 'saved');
    assert.deepEqual(page.errors, []);
  });

  test('the Danger zone: its owners delete the project for good, after the export and the GDPR’s word, its id typed again (MI-40)', async () => {
    const doc = dom.window.document;
    const button = (label) => [...doc.querySelectorAll('button')].find((b) => b.textContent === label);
    await go('#demo/dashboard');
    await go('#demo/settings');
    await until('Danger zone');
    await page.step(() => button('Delete this project…').click());
    await until('Delete Demo board?');
    const dialog = () => doc.querySelector('.mantine-Modal-content')?.textContent ?? '';
    for (const wanted of ['What goes with it', 'Download the export first', 'your right to erasure under the GDPR', 'Nothing of it stays with us', 'our encrypted backups', 'up to 14 days', 'Your account and your workspace stay']) {
      assert.ok(dialog().includes(wanted), wanted);
    }
    const field = [...doc.querySelectorAll('label')].find((l) => l.textContent === 'Type demo to delete it').control;
    const typeIn = (value) =>
      page.step(() => {
        Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set.call(field, value);
        field.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
      });
    assert.ok(button('Delete this project for good').disabled, 'not before its id');
    await typeIn('Demo');
    assert.ok(button('Delete this project for good').disabled, 'its id as it is');
    await typeIn('demo');
    assert.ok(!button('Delete this project for good').disabled);
    await page.step(() => button('Delete this project for good').click());
    await until(() => sent.some(([m, path, b]) => m === 'DELETE' && path === '/api/projects/demo' && b.confirm === 'demo'), 'deleted');
    await until('Deleted Demo board');
    // The demo board is the fake API's only project: it comes back for the tests after this one.
    await page.step(() => page.legacy.openProject('demo'));
    assert.deepEqual(page.errors, []);
  });

  test('the memory’s brief: Current state above the rest, made where it is missing, a new memory, and one added from Files', async () => {
    const doc = dom.window.document;
    const button = (label) => [...doc.querySelectorAll('button')].find((b) => b.textContent === label);
    await go('#demo/dashboard');
    await go('#demo/memory');
    await until('this project has no document Current state in Memory yet');
    assert.ok(!button('Add from Files'), 'no Add without a model to summarize');
    await page.step(() => button('Create Current state').click());
    await until(
      () => sent.some(([m, path, b]) => m === 'POST' && path === '/api/projects/demo/documents' && b.name === 'Current state' && b.folder === MEMORY_DIR && b.body.includes('## Now')),
      'the new brief',
    );
    // There, it shows open above the rest.
    summaryDocs.push({ id: BRIEF, name: 'Current state', folder: MEMORY_DIR, created: '2026-11-06T00:00:00Z', updated: '2026-11-06T00:00:00Z', size: 20 });
    memoryView.project.answer.memory.unshift({ id: BRIEF, name: 'Current state', updated: '2026-11-06T00:00:00Z', body: 'Shipping **the brief**.' });
    page.legacy.cloud.session = { summaries: { model: 'deepseek-flash', provider: 'api.deepseek.com' } };
    try {
      await page.step(() => page.legacy.reloadProject());
      await go('#demo/dashboard');
      await go('#demo/memory');
      await until(() => doc.querySelector('.kb-memory-brief strong')?.textContent === 'the brief', 'the brief, as it reads');
      assert.ok(!button('Create Current state'));
      // A new memory: a document of Memory.
      await page.step(() => button('New memory').click());
      await until('New document');
      await page.step(() => doc.querySelector('.mantine-Modal-content button[aria-label="Close"], .mantine-Modal-close')?.click());
      // One added from Files: a model's summary of it.
      await page.step(() => button('Add from Files').click());
      await until('Add to the memory');
      await page.step(() => doc.querySelector('input[aria-label="What to add"]').click());
      await until(() => [...doc.querySelectorAll('[role="option"]')].some((o) => o.textContent === 'Runbook'), 'the documents of Files');
      assert.ok(![...doc.querySelectorAll('[role="option"]')].some((o) => o.textContent === 'Current state'), 'not one of Memory');
      assert.ok(![...doc.querySelectorAll('[role="option"]')].some((o) => o.textContent === 'ADR-2 Back up to GitHub daily'), 'no decision: the index gives it by its gist (MI-160)');
      await page.step(() => [...doc.querySelectorAll('[role="option"]')].find((o) => o.textContent === 'Runbook').click());
      await page.step(() => button('Summarize into memory').click());
      await until(() => sent.some(([m, path]) => m === 'POST' && path === `/api/projects/demo/documents/${DOC}/summary`), 'the summary');
    } finally {
      page.legacy.cloud.session = null;
      summaryDocs.length = 0;
      memoryView.project.answer.memory = memoryView.project.answer.memory.filter((m) => m.id !== BRIEF);
      await page.step(() => page.legacy.reloadProject());
    }
    assert.deepEqual(page.errors, []);
  });

  test('the memory’s changes: who changed what, its lines, the new ones marked and seen, an undo, and a line on the dashboard', async () => {
    const doc = dom.window.document;
    const button = (label) => [...doc.querySelectorAll('button')].find((b) => b.textContent === label);
    inbox.memory = [{ project: 'demo', changes: 1, latest: 'Stack', agents: true, at: '2026-11-03T09:05:00.000Z' }];
    try {
      await page.step(() => page.legacy.refreshInbox());
      // On the dashboard, a line of its queue; and on the Memory page, a word of it and the tab's count.
      await go('#demo/dashboard');
      await until((d) => d.querySelector('.kb-queue-line[data-kind="memory"]'), 'a line of the queue');
      assert.ok(text().includes('1 change to the memory since you looked') && text().includes('The latest to Stack'));
      await go('#demo/memory');
      await until('One change to the memory since you last looked.');
      await page.step(() => [...doc.querySelectorAll('button')].find((b) => b.textContent === 'See what changed').click());
      await until(() => dom.window.location.hash === '#demo/memory/changes', 'the Changes tab');
      await until('Every change to the documents of Memory');
      const items = () => [...doc.querySelectorAll('.kb-memory-item')];
      assert.deepEqual(
        items().map((i) => [i.querySelector('.mantine-Badge-label')?.textContent, i.hasAttribute('data-new')]),
        [
          ['Changed', true],
          ['Added', false],
        ],
        'the agent’s change since the owner last looked is new; their own on the page is not',
      );
      assert.ok(items()[0].textContent.includes('claude-code · claude-opus-5-5') && items()[0].textContent.includes('+1 −1'));
      // Opening it is seeing it.
      await until(() => sent.some(([m, path, b]) => m === 'POST' && path === '/api/projects/demo/memory-changes/seen' && b.at === '2026-11-03T09:05:00.000Z'), 'seen');
      // Its lines, removed and added, around the unchanged ones.
      await page.step(() => items()[0].querySelector('.kb-memory-toggle').click());
      await until(() => doc.querySelector('.kb-diff'), 'the lines');
      assert.deepEqual(
        [...doc.querySelectorAll('.kb-diff-line')].map((l) => [l.dataset.op, l.textContent]),
        [
          ['same', ' Node 24.'],
          ['del', '−Postgres on Neon, a branch for each environment.'],
          ['add', '+Postgres on Neon, one branch: main.'],
          ['same', ' One Function.'],
        ],
      );
      // The latest can be undone; one the document changed after cannot.
      assert.equal(items()[1].querySelectorAll('button').length, 2, 'its toggle and its signature, no Undo');
      await page.step(() => button('Undo').click());
      await until(() => sent.some(([m, path]) => m === 'POST' && path === '/api/projects/demo/memory-changes/2/undo'), 'the undo');
      await until('Undone: Stack');
      // More than a page: Show more brings the older ones.
      memoryOlder.more = true;
      memoryOlder.changes = [{ ...memoryChanges[1], id: 7, name: 'Notes', at: '2026-10-30T09:00:00.000Z', firstAt: '2026-10-30T09:00:00.000Z', became: { name: 'Notes', inMemory: true } }];
      await go('#demo/dashboard');
      await go('#demo/memory/changes');
      await until(() => button('Show more'), 'Show more');
      await page.step(() => button('Show more').click());
      await until(() => items().length === 3, 'the older one');
      assert.ok(items()[2].textContent.includes('Notes'));
      assert.ok(!button('Show more'), 'no more after the last page');
    } finally {
      delete inbox.memory;
      memoryOlder.more = false;
      memoryOlder.changes = [];
      await page.step(() => page.legacy.refreshInbox());
    }
    assert.deepEqual(page.errors, []);
  });

  test('a card, an ADR and a review say where they stand and whose move is next (MI-101)', async () => {
    const doc = dom.window.document;
    const next = () => doc.querySelector('.kb-next');
    const steps = () => [...next().querySelectorAll('.kb-next-step')].map((li) => `${li.textContent}${li.dataset.at ? '*' : ''}${li.dataset.you ? '(you)' : ''}`);
    // DB-1 is in progress, an agent on it: its move is the agent's.
    await page.step(() => page.legacy.openCard('DB-1'));
    await until(() => next(), 'the card’s step');
    assert.deepEqual(steps(), ['Proposed(you)', 'To do', 'In progress*', 'Waiting(you)', 'Review(you)', 'Done']);
    assert.equal(next().dataset.you, undefined);
    assert.match(next().textContent, /An agent’s move: board-ui is on it/);
    // DB-2 is to do, but two findings of its review wait: its move is the owner's.
    await page.step(() => page.legacy.openCard('DB-2'));
    await until(() => next()?.textContent.includes('triage'), 'the card’s step');
    assert.deepEqual(steps(), ['Proposed(you)', 'To do', 'In progress', 'Waiting(you)', 'Review*(you)', 'Done']);
    assert.ok(next().dataset.you !== undefined, 'the user’s move');
    assert.match(next().textContent, /Your move: triage 2 findings of its review/);
    await page.step(() => [...next().querySelectorAll('button')].find((b) => b.textContent === 'Triage').click());
    await until(() => dom.window.location.hash === '#demo/reviews/1', 'the review to triage');
    await until(() => next()?.textContent.includes('triage 2 findings'), 'the review’s step');
    assert.deepEqual(steps(), ['Findings to triage*(you)', 'Triaged']);
    await go('#demo/adrs/1');
    await until(() => next()?.textContent.includes('accept or reject it'), 'the decision’s step');
    assert.deepEqual(steps(), ['Proposed*(you)', 'Accepted', 'Carried out by cards']);
    assert.deepEqual(page.errors, []);
  });

  test('on a phone the bar names the open project, and opens every project (MI-107)', async () => {
    const doc = dom.window.document;
    await go('#demo');
    await until('Fix the invoice export');
    assert.equal(doc.querySelector('.kb-brand-name'), null, 'wider than a phone, the lockup');
    try {
      await page.step(() => screen.phone(true));
      await until((d) => d.querySelector('.kb-brand-name'), 'the project in the bar');
      assert.equal(doc.querySelector('.kb-brand-name').textContent, 'Demo board');
      await page.step(() => doc.querySelector('button.kb-brand').click());
      await until(() => dom.window.location.hash === '#demo/projects', 'every project');
    } finally {
      await page.step(() => screen.phone(false));
    }
    assert.deepEqual(page.errors, []);
  });

  test('on a phone the bar holds search and the menu, and the menu the guide and the colour scheme (MI-108)', async () => {
    const doc = dom.window.document;
    await go('#demo');
    await until('Fix the invoice export');
    const bar = () => doc.querySelector('header.kb-header');
    assert.ok(bar().querySelector('[aria-label="Connect an agent"]'), 'wider than a phone, the guide in the bar');
    assert.ok(bar().querySelector('[aria-label^="Switch to"]'), 'and the colour scheme');
    try {
      await page.step(() => screen.phone(true));
      await until((d) => d.querySelector('header.kb-header [aria-label="Menu"]'), 'the menu in the bar');
      const labels = [...bar().querySelectorAll('.kb-header-inner > .mantine-Group-root button')].map((b) => b.getAttribute('aria-label'));
      assert.deepEqual(labels, ['Search', 'Menu'], 'search and the menu, on the right');
      assert.equal(bar().querySelector('[aria-label^="Switch to"]'), null);
      await page.step(() => bar().querySelector('[aria-label="Menu"]').click());
      await until((d) => d.querySelector('.kb-sidebar-tools'), 'the tools in the menu');
      const tools = doc.querySelector('.kb-sidebar-tools');
      assert.ok(tools.querySelector('[aria-label^="Switch to"]'), 'the colour scheme in the menu');
      await page.step(() => [...tools.querySelectorAll('button')].find((b) => b.textContent.includes('Connect an agent')).click());
      await until((d) => [...d.querySelectorAll('.mantine-Modal-title')].some((t) => t.textContent === 'Connect an agent'), 'the guide');
      await page.step(() => doc.querySelector('.mantine-Modal-close')?.click());
    } finally {
      await page.step(() => screen.phone(false));
    }
    assert.deepEqual(page.errors, []);
  });

  test('a card’s trail: what its agents changed elsewhere, each opening what it changed (MI-100)', async () => {
    const doc = dom.window.document;
    await page.step(() => page.legacy.openCard('DB-2'));
    await until(() => doc.querySelector('.kb-card-trail'), 'the trail');
    const trail = doc.querySelector('.kb-card-trail');
    assert.ok(trail.textContent.includes('claude-code · claude-opus-5-5 · guide'));
    assert.deepEqual(
      [...trail.querySelectorAll('.kb-trail-line')].map((l) => [l.querySelector('.mantine-Badge-label').textContent, l.querySelector('button').textContent]),
      [
        ['Memory', 'Runbook'],
        ['Card', 'DB-9 Translate the guide'],
      ],
    );
    assert.ok(trail.textContent.includes('Nothing outside this card.'), 'a session that changed nothing else says so');
    await page.step(() => trail.querySelector('.kb-trail-line button').click());
    await until(() => dom.window.location.hash === `#demo/files/${DOC}`, 'the document it changed');
    assert.deepEqual(page.errors, []);
  });

  test('a card’s versions: what each changed and who, its text’s lines, and one brought back', async () => {
    const doc = dom.window.document;
    await page.step(() => page.legacy.openCard('DB-2'));
    await until(() => [...doc.querySelectorAll('button')].some((b) => b.textContent === 'Versions'), 'the button');
    await page.step(() => [...doc.querySelectorAll('button')].find((b) => b.textContent === 'Versions').click());
    await until('DB-2: its versions');
    const items = () => [...doc.querySelectorAll('.kb-versions .kb-memory-item')];
    await until(() => items().length === 3, 'its versions');
    assert.deepEqual(
      items().map((i) => i.querySelector('.mantine-Badge-label')?.textContent),
      ['Changed', 'Changed', 'Created'],
    );
    assert.ok(items()[0].textContent.includes('its column') && items()[0].textContent.includes('Current'));
    assert.ok(items()[1].textContent.includes('its text') && items()[1].textContent.includes('claude-code · claude-opus-5-5'));
    // Its text's lines, and the one before brought back.
    await page.step(() => items()[1].querySelector('.kb-memory-toggle').click());
    await until(() => doc.querySelector('.kb-versions .kb-diff'), 'the lines');
    assert.deepEqual(
      [...doc.querySelectorAll('.kb-versions .kb-diff-line')].map((l) => [l.dataset.op, l.textContent]),
      [
        ['del', '−Write it in English.'],
        ['add', '+Write it in Greek.'],
      ],
    );
    assert.equal([...items()[0].querySelectorAll('button')].filter((b) => b.textContent === 'Bring back').length, 0, 'not the current one');
    await page.step(() => [...items()[2].querySelectorAll('button')].find((b) => b.textContent === 'Bring back').click());
    await until(() => sent.some(([m, path]) => m === 'POST' && path === '/api/projects/demo/cards/DB-2/versions/30/restore'), 'the restore');
    await until('Brought back: DB-2');
    await page.step(() => page.legacy.closeDialog());
    assert.deepEqual(page.errors, []);
  });

  test('a document’s versions: who changed it and how, its lines, and one brought back', async () => {
    const doc = dom.window.document;
    const button = (label) => [...doc.querySelectorAll('button')].find((b) => b.textContent === label);
    await go(`#demo/files/${DOC}`);
    await until('Deploy with');
    await page.step(() => doc.querySelector('[aria-label="More"]').click());
    await until(() => [...doc.querySelectorAll('[role="menuitem"]')].some((m) => m.textContent === 'Versions'), 'the menu');
    await page.step(() => [...doc.querySelectorAll('[role="menuitem"]')].find((m) => m.textContent === 'Versions').click());
    await until('Runbook: its versions');
    const items = () => [...doc.querySelectorAll('.kb-versions .kb-memory-item')];
    await until(() => items().length === 2, 'its versions');
    assert.deepEqual(
      items().map((i) => i.querySelector('.mantine-Badge-label')?.textContent),
      ['Changed', 'Created'],
    );
    assert.ok(items()[0].textContent.includes('Current') && items()[0].textContent.includes('claude-code · claude-opus-5-5'));
    // Its lines.
    await page.step(() => items()[0].querySelector('.kb-memory-toggle').click());
    await until(() => doc.querySelector('.kb-versions .kb-diff'), 'the lines');
    assert.deepEqual(
      [...doc.querySelectorAll('.kb-versions .kb-diff-line')].map((l) => l.dataset.op),
      ['del', 'add'],
    );
    // The current one is not brought back; the one before it is.
    assert.equal([...items()[0].querySelectorAll('button')].filter((b) => b.textContent === 'Bring back').length, 0);
    await page.step(() => [...items()[1].querySelectorAll('button')].find((b) => b.textContent === 'Bring back').click());
    await until(() => sent.some(([m, path, b]) => m === 'POST' && path === '/api/projects/demo/versions/40/restore' && b.side === 'became'), 'the restore');
    await until('Brought back: Runbook');
    assert.deepEqual(page.errors, []);
  });

  test('a document’s description: one line under its name, saved when the field is left (MI-151)', async () => {
    const doc = dom.window.document;
    await go(`#demo/files/${DOC}`);
    await until('Deploy with');
    const field = doc.querySelector('input[aria-label="Description"]');
    assert.ok(field, 'the line under the name');
    assert.equal(field.placeholder, 'What it holds, in one line');
    await page.step(() => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set.call(field, 'How to deploy, in a line.');
      field.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    });
    await page.step(() => field.dispatchEvent(new dom.window.FocusEvent('focusout', { bubbles: true })));
    await until(() => sent.some(([m, path, b]) => m === 'PATCH' && path === `/api/projects/demo/documents/${DOC}` && b.description === 'How to deploy, in a line.'), 'the description saved');
    assert.deepEqual(Object.keys(sent.findLast(([m, path]) => m === 'PATCH' && path === `/api/projects/demo/documents/${DOC}`)[2]), ['description'], 'the description alone, not the text');
    assert.deepEqual(page.errors, []);
  });

  test('the Graph tab of Entities (MI-142): none on a phone, a word where WebGL is missing, and with a scene a click flies to an entity, a second opens its contents, Esc brings all back', async () => {
    const doc = dom.window.document;
    const tabs = () => [...doc.querySelectorAll('.kb-adrs [role="tab"]')].map((t) => t.textContent);
    const active = () => doc.querySelector('.kb-adrs [role="tab"][data-active]')?.textContent;
    const button = (label, within = doc) => [...within.querySelectorAll('button')].find((b) => b.textContent === label);
    const contents = () => doc.querySelector('.kb-graph-contents .mantine-Modal-content');
    const real = { ...page.graphScene };
    // The scene as the tab sees it: what it was given, and the handlers it calls back.
    const scene = { calls: [], handlers: null };
    const said = (what) => scene.calls.filter(([kind]) => kind === what).map(([, ...rest]) => rest);
    try {
      // jsdom draws no WebGL: the tab says so, and draws nothing.
      await go('#demo/entities/graph');
      await until((d) => d.querySelector('.kb-graph-none'), 'the word that WebGL is missing');
      assert.deepEqual(tabs(), ['Entities', 'Graph', 'Changes']);
      assert.equal(active(), 'Graph');
      assert.ok(text().includes('This browser draws no 3D graphics'));
      assert.equal(doc.querySelector('.kb-entities-grid'), null, 'not the grid');
      // A phone has no Graph tab, and its address shows the grid there.
      await page.step(() => screen.phone(true));
      await until((d) => d.querySelector('.kb-entities-grid'), 'the grid on a phone');
      assert.deepEqual(tabs(), ['Entities', 'Changes']);
      assert.equal(active(), 'Entities');
      await page.step(() => screen.phone(false));
      await until((d) => d.querySelector('.kb-graph-none'), 'the graph’s tab again');

      // With a scene: the entities and the links between them, each kind its colour, a sphere by its links.
      page.graphScene.webgl = () => true;
      page.graphScene.load = async () => ({
        createGraph(host, handlers) {
          scene.handlers = handlers;
          return {
            setData: (nodes, links) => scene.calls.push(['data', nodes, links]),
            setTheme: (theme) => scene.calls.push(['theme', theme]),
            focus: (id) => scene.calls.push(['focus', id]),
            dispose: () => scene.calls.push(['dispose']),
          };
        },
      });
      await go('#demo/entities');
      await go('#demo/entities/graph');
      await until(() => said('data').length === 1, 'the data drawn');
      const [nodes, links] = said('data')[0];
      assert.deepEqual(
        nodes.map((n) => [n.name, n.kind, n.color, n.radius > 5]).sort(),
        [
          ['Branch', 'Module', '#12b886', true],
          ['Trading partner', 'Entity', '#228be6', true],
        ],
      );
      assert.deepEqual(links, [{ id: 'c0000000-0000-4000-8000-000000000001', source: PARTNER, target: BRANCH, label: 'has many', note: 'Each belongs to one partner.' }]);
      assert.deepEqual(said('theme'), [['light']]);
      assert.deepEqual(said('focus'), [], 'it frames the whole graph itself at first');
      assert.equal(doc.querySelector('.kb-graph-legend').textContent, 'EntityModule');
      // The board reads them again at each change: the same entities are not drawn again.
      await page.step(() => page.legacy.reloadProject());
      await page.step(() => new Promise((resolve) => setTimeout(resolve, 60)));
      assert.equal(said('data').length, 1);

      // Hovering an entity says what it is, by the pointer.
      await page.step(() => scene.handlers.onHover({ type: 'node', data: nodes.find((n) => n.id === BRANCH), x: 100, y: 40 }));
      const tip = doc.querySelector('.kb-graph-tip');
      assert.equal(tip.dataset.shown, 'true');
      assert.equal(tip.textContent, 'BranchModuleWhere a partner trades');
      assert.equal(tip.style.transform, 'translate(114px, 54px)');
      await page.step(() => scene.handlers.onHover(null));
      assert.equal(tip.dataset.shown, 'false');

      // A click flies to it and its neighbours; its panel says what it is.
      await page.step(() => scene.handlers.onPick(PARTNER));
      assert.deepEqual(said('focus'), [[PARTNER]]);
      await until((d) => d.querySelector('.kb-graph-focus'), 'the entity in focus');
      assert.ok(doc.querySelector('.kb-graph-focus').textContent.startsWith('Trading partnerEntityWhom the companies trade withLinked with 1 entity'));
      assert.equal(contents(), null, 'its contents wait for the second click');
      // The second opens its contents, to read: its fields with where each stands, its links, its text.
      await page.step(() => scene.handlers.onPick(PARTNER));
      await until(() => contents()?.querySelector('[data-part="text"] strong'), 'its contents');
      const fieldsShown = [...contents().querySelectorAll('[data-field]')].map((f) => f.textContent);
      assert.deepEqual(fieldsShown, ['Geographic positionEvery one has it.OpenDB-2 To do', 'MobilePrivate individuals have one.No card']);
      assert.equal(contents().querySelector('[data-part="links"] [data-link]').textContent, 'has many → BranchEach belongs to one partner.');
      assert.equal(contents().querySelector('[data-part="text"]').textContent, 'TextShared by every company.');
      assert.equal(contents().querySelector('textarea, [contenteditable="true"], input'), null, 'nothing to change in it');
      // A link's other end: the modal closes and the graph flies there.
      await page.step(() => button('Branch', contents()).click());
      await until(() => !contents(), 'the contents closed');
      assert.deepEqual(said('focus').at(-1), [BRANCH]);
      await until((d) => d.querySelector('.kb-graph-focus')?.textContent.startsWith('BranchModule'), 'Branch in focus');
      // Contents opens them too; this one is linked from the other.
      await page.step(() => button('Contents').click());
      await until(() => contents()?.querySelector('[data-part="links"] [data-link]'), 'Branch’s contents');
      assert.equal(contents().querySelector('[data-part="links"] [data-link]').textContent, 'Trading partner has many → BranchEach belongs to one partner.');
      assert.ok(contents().querySelector('[data-part="fields"]').textContent.endsWith('None yet.'));
      // Esc closes the contents first, and keeps the focus.
      await page.step(() => doc.querySelector('.kb-graph-contents .mantine-Modal-content').dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
      await until(() => !contents(), 'the contents closed by Esc');
      assert.deepEqual(said('focus').at(-1), [BRANCH]);
      // Then Esc brings the whole graph back, and so does a click on nothing.
      await page.step(() => dom.window.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape' })));
      assert.deepEqual(said('focus').at(-1), [null]);
      assert.equal(doc.querySelector('.kb-graph-focus'), null);
      await page.step(() => scene.handlers.onPick(PARTNER));
      await page.step(() => scene.handlers.onEmpty());
      assert.deepEqual(said('focus').slice(-2), [[PARTNER], [null]]);

      // The Kind select leaves the others out of the graph too.
      await page.step(() => doc.querySelector('input[aria-label="Kind"]').click());
      await until((d) => [...d.querySelectorAll('[role="option"]')].some((o) => o.textContent === 'Module'), 'the kinds');
      await page.step(() => [...doc.querySelectorAll('[role="option"]')].find((o) => o.textContent === 'Module').click());
      await until(() => said('data').length === 2, 'the graph of one kind');
      assert.deepEqual(said('data')[1][0].map((n) => n.name), ['Branch']);
      assert.deepEqual(said('data')[1][1], [], 'no link with only one end shown');
      assert.equal(said('data')[1][0][0].color, '#12b886', 'a kind keeps its colour');

      // Its contents lead to its page, where it is changed.
      await page.step(() => scene.handlers.onPick(BRANCH));
      await page.step(() => scene.handlers.onPick(BRANCH));
      await until(() => contents() && button('Open its page', contents()), 'Branch’s contents');
      await page.step(() => button('Open its page', contents()).click());
      await until(() => dom.window.location.hash === `#demo/entities/${BRANCH}`, 'its page');
      await until(() => said('dispose').length === 1, 'the scene let go with the tab');
    } finally {
      Object.assign(page.graphScene, real);
    }
    assert.deepEqual(page.errors, []);
  });

  test('the Map (MI-177): none on a phone, the entities with the decisions as gems, a decision’s contents, and what reaches an agent', async () => {
    const doc = dom.window.document;
    const menu = () => [...doc.querySelectorAll('.kb-nav-group .mantine-NavLink-root')].map((l) => [l.querySelector('.mantine-NavLink-label').textContent, l.hasAttribute('data-active')]);
    const button = (label, within = doc) => [...within.querySelectorAll('button')].find((b) => b.textContent === label);
    const contents = () => doc.querySelector('.kb-map-decision .mantine-Modal-content');
    const real = { ...page.graphScene };
    const scene = { calls: [], handlers: null };
    const said = (what) => scene.calls.filter(([kind]) => kind === what).map(([, ...rest]) => rest);
    const glance = memoryView.project.answer;
    try {
      // A phone has no Map in the menu, and its address shows Decisions there, Decisions lit.
      await go('#demo/tasks');
      await page.step(() => screen.phone(true));
      await go('#demo/map');
      await until((d) => d.querySelector('.kb-adrs') && !d.querySelector('.kb-map') && text().includes('Back up to GitHub daily'), 'Decisions on a phone');
      await page.step(() => doc.querySelector('button[aria-label="Menu"]').click());
      await sidebarTab('Menu');
      await until((d) => d.querySelector('.kb-sidebar-drawer .kb-nav-group'), 'the menu’s drawer');
      assert.ok(!menu().some(([label]) => label === 'Map'), 'no Map on a phone');
      assert.deepEqual(menu().find(([label]) => label === 'Decisions'), ['Decisions', true]);
      await page.step(() => doc.querySelector('button[aria-label="Menu"]').click());
      await page.step(() => screen.phone(false));

      // jsdom draws no WebGL: the Map says so.
      await until((d) => d.querySelector('.kb-map .kb-graph-none'), 'the word that WebGL is missing');
      assert.ok(text().includes('so the Map cannot show here'));
      assert.deepEqual(menu().find(([label]) => label === 'Map'), ['Map', true]);
      assert.equal(doc.querySelector('.kb-map').textContent.includes('2 entities · 1 decision'), true, 'the accepted decisions alone');

      // With a scene: the entities in their kinds' colours, and the accepted decision as a gem in the Map's.
      page.graphScene.webgl = () => true;
      page.graphScene.load = async () => ({
        createGraph(host, handlers) {
          scene.handlers = handlers;
          return {
            setData: (nodes, links) => scene.calls.push(['data', nodes, links]),
            setTheme: (theme) => scene.calls.push(['theme', theme]),
            focus: (id) => scene.calls.push(['focus', id]),
            dispose: () => scene.calls.push(['dispose']),
          };
        },
      });
      await go('#demo/tasks');
      await go('#demo/map');
      await until(() => said('data').length === 1, 'the Map drawn');
      let [nodes, links] = said('data')[0];
      assert.deepEqual(
        nodes.map((n) => [n.id, n.name, n.shape, n.color, n.dim, n.halo]),
        [
          [PARTNER, 'Trading partner', 'sphere', '#228be6', false, 0],
          [BRANCH, 'Branch', 'sphere', '#12b886', false, 0],
          ['ADR-2', 'ADR-2 Back up to GitHub daily', 'decision', '#7950f2', false, 0],
        ],
      );
      assert.deepEqual(links, [{ id: 'c0000000-0000-4000-8000-000000000001', source: PARTNER, target: BRANCH, label: 'has many', note: 'Each belongs to one partner.', dim: false }]);
      assert.equal(doc.querySelector('.kb-graph-legend').textContent, 'EntityModuleDecision');

      // The proposed ones too: ADR-1, a gem linked to what it is about, a thinner line with no arrow.
      await page.step(() => doc.querySelector('input[aria-label="Decisions"]').click());
      await until((d) => [...d.querySelectorAll('[role="option"]')].some((o) => o.textContent === 'Accepted and proposed'), 'the choices');
      await page.step(() => [...doc.querySelectorAll('[role="option"]')].find((o) => o.textContent === 'Accepted and proposed').click());
      await until(() => said('data').length === 2, 'the proposed drawn too');
      [nodes, links] = said('data')[1];
      assert.deepEqual(nodes.map((n) => n.id), [PARTNER, BRANCH, 'ADR-1', 'ADR-2']);
      assert.deepEqual(links[1], { id: `about ADR-1 ${PARTNER}`, source: 'ADR-1', target: PARTNER, label: '', note: '', color: '#b197fc', arrow: false, dim: false });
      assert.ok(nodes.find((n) => n.id === PARTNER).radius > nodes.find((n) => n.id === BRANCH).radius, 'a node by its links');

      // Hovering the decision's line says what it is about.
      await page.step(() => scene.handlers.onHover({ type: 'link', data: { ...links[1], source: nodes[2], target: nodes[0] }, x: 10, y: 10 }));
      assert.equal(doc.querySelector('.kb-graph-tip').textContent, 'ADR-1 is about Trading partner');
      await page.step(() => scene.handlers.onHover(null));

      // A click flies to the decision; a second opens its contents, to read.
      await page.step(() => scene.handlers.onPick('ADR-1'));
      assert.deepEqual(said('focus'), [['ADR-1']]);
      await until((d) => d.querySelector('.kb-graph-focus[data-type="decision"]'), 'the decision in focus');
      assert.ok(doc.querySelector('.kb-graph-focus').textContent.startsWith('ADR-1 Keep the vault in PostgresProposedLinked with 1 entity'));
      await page.step(() => scene.handlers.onPick('ADR-1'));
      await until(() => contents()?.querySelector('[data-part="text"] h2'), 'its contents');
      assert.equal(contents().querySelector('[data-part="entities"]').textContent, 'AboutTrading partner');
      assert.equal(contents().querySelector('[data-part="cards"] [data-card]').textContent, 'DB-2 Write the guide');
      assert.ok(contents().querySelector('[data-part="text"]').textContent.includes('The vault goes in Postgres.'));
      // What it is about: the modal closes and the Map flies there.
      await page.step(() => button('Trading partner', contents()).click());
      await until(() => !contents(), 'the contents closed');
      assert.deepEqual(said('focus').at(-1), [PARTNER]);
      await until((d) => d.querySelector('.kb-graph-focus[data-type="entity"]'), 'the entity in focus');
      assert.ok(doc.querySelector('.kb-graph-focus').textContent.includes('Linked with 1 entity and 1 decision'));
      // Esc brings the whole Map back.
      await page.step(() => dom.window.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape' })));
      assert.deepEqual(said('focus').at(-1), [null]);

      // What reaches an agent: from get_project's answer, ADR-2 whole in the memory glows, the proposed
      // one fades; the entity it names stays, the one past it fades, and so do their lines.
      glance.entities = [{ name: 'Trading partner', kind: 'Entity', line: 'Whom the companies trade with' }];
      await page.step(() => doc.querySelector('.kb-map input[type="checkbox"]').click());
      await until((d) => d.querySelector('.kb-map-panel [data-item]'), 'the panel of what reaches an agent');
      await until(() => said('data').at(-1)[0].some((n) => n.reach), 'the Map with what reaches an agent');
      [nodes, links] = said('data').at(-1);
      assert.deepEqual(
        nodes.map((n) => [n.id, n.reach, n.dim, n.halo]),
        [
          [PARTNER, 'named', false, 0],
          [BRANCH, 'none', true, 0],
          ['ADR-1', 'none', true, 0],
          ['ADR-2', 'whole', false, 1],
        ],
      );
      assert.deepEqual(links.map((l) => [l.id, l.dim]), [
        ['c0000000-0000-4000-8000-000000000001', true],
        [`about ADR-1 ${PARTNER}`, true],
      ]);
      const panel = doc.querySelector('.kb-map-panel');
      assert.deepEqual(
        [...panel.querySelectorAll('[data-item]')].map((i) => i.textContent),
        ['Where things areWhole', 'Zz longBy name', 'ADR-2 Back up to GitHub dailyWhole'],
      );
      assert.deepEqual([...panel.querySelectorAll('[data-tier]')].map((t) => t.dataset.tier), ['decisions', 'documents']);
      assert.ok(panel.querySelector('[data-tier="documents"]').textContent.includes('40 named, 5 past it'));
      // Hovering a node says how it reaches an agent.
      await page.step(() => scene.handlers.onHover({ type: 'node', data: nodes[3], x: 0, y: 0 }));
      assert.ok(doc.querySelector('.kb-graph-tip').textContent.endsWith('Read whole by every session'));
      await page.step(() => scene.handlers.onHover(null));
      // The panel leads to the Memory page, and the scene goes with the Map.
      await page.step(() => [...panel.querySelectorAll('button')].find((b) => b.textContent === 'Memory').click());
      await until(() => dom.window.location.hash === '#demo/memory/receives', 'the Memory page');
      await until(() => said('dispose').length === 1, 'the scene let go with the Map');
    } finally {
      delete glance.entities;
      Object.assign(page.graphScene, real);
      if (screen.narrow) await page.step(() => screen.phone(false));
    }
    assert.deepEqual(page.errors, []);
  });

  test('the memory’s assistant on an entity: said on the dashboard, marked in the grid, on its page, and dismissed by its owner (MI-90)', async () => {
    const doc = dom.window.document;
    const stale = { id: 7, kind: 'stale', source: { kind: 'card', key: 'DB-2', title: 'Write the guide' }, score: 0.9, model: 'jev-1', at: '2026-11-21T12:00:00.000Z' };
    const clash = { id: 8, kind: 'contradiction', source: { kind: 'document', id: DOC, name: 'Runbook' }, score: 0.85, model: 'jev-1', at: '2026-11-21T12:05:00.000Z' };
    entities[PARTNER].advice = [clash, stale];
    inbox.advice = [stale, clash].map((a) => ({ project: 'demo', ...a, entity: { id: PARTNER, name: 'Trading partner' } }));
    const mark = sent.length;
    try {
      await page.step(() => page.legacy.refreshInbox());
      // The dashboard: a line each, about the entity.
      await go('#demo/dashboard');
      await until('Trading partner may be out of date');
      for (const wanted of ['Trading partner may be out of date', 'DB-2 is done: Write the guide', 'Trading partner may contradict the document Runbook']) assert.ok(text().includes(wanted), wanted);
      // The grid marks it.
      await go('#demo/entities');
      await until((d) => d.querySelectorAll('.kb-entities-grid tbody tr').length === 2, 'the grid');
      assert.ok(doc.querySelector(`[data-entity="${PARTNER}"]`).textContent.startsWith('Trading partnerMay be out of date'), 'marked in the grid');
      assert.ok(!doc.querySelector(`[data-entity="${BRANCH}"]`).textContent.includes('May be out of date'));
      // Its page says each, and its owner dismisses one: it is gone from the page.
      await go(`#demo/entities/${PARTNER}`);
      const alerts = () => [...doc.querySelectorAll('.kb-entity-advice .mantine-Alert-root')];
      await until(() => alerts().length === 2, 'its advice');
      assert.ok(alerts()[0].textContent.startsWith('Trading partner may contradict the document Runbook'));
      assert.ok(alerts()[1].textContent.startsWith('Trading partner may be out of dateDB-2 is done: Write the guide'));
      await page.step(() => [...alerts()[1].querySelectorAll('button')].find((b) => b.textContent === 'Dismiss').click());
      await until(() => sent.slice(mark).some(([m, path, b]) => m === 'POST' && path === '/api/projects/demo/advice/7' && b.action === 'dismiss'), 'the advice dismissed');
      await until(() => alerts().length === 1, 'and gone from its page');
    } finally {
      delete entities[PARTNER].advice;
      delete inbox.advice;
      sent.splice(mark);
      await page.step(() => page.legacy.refreshInbox());
    }
    assert.deepEqual(page.errors, []);
  });

  test('a card and a decision name the entities they are about, and an entity shows them (MI-87)', async () => {
    const doc = dom.window.document;
    const option = (label) => [...doc.querySelectorAll('[role="option"]')].find((o) => o.textContent === label);
    const pick = async (field, label) => {
      await page.step(() => doc.querySelector(`input[aria-label="${field}"]`).click());
      await until(() => option(label), `the option ${label}`);
      await page.step(() => option(label).click());
    };
    const named = (path) => sent.filter(([m, at, b]) => m === 'PATCH' && at === path && b.entities).map(([, , b]) => b.entities);
    const before = cards.find((c) => c.key === 'DB-2').entities;
    const carriedBefore = cards.find((c) => c.key === 'DB-2').carriesOut;
    try {
      // A card: its entities in the column on its right, each a way to its page; its pencil names one more, and takes one off.
      await page.step(() => page.legacy.openCard('DB-2'));
      await until((d) => d.querySelector('.kb-dlg-side .kb-card-entities'), 'its entities, in the column');
      assert.equal(doc.querySelector('.kb-dlg-side .kb-card-entities').textContent, 'Trading partnerEntityCarries out: Geographic position');
      await page.step(() => doc.querySelector('[aria-label="Change: Entities"]').click());
      await until('The project’s concepts this card is about');
      await pick('Name an entity it is about', 'Branch · Module');
      await until(() => named('/api/projects/demo/cards/DB-2').length === 1, 'one more named');
      assert.deepEqual(named('/api/projects/demo/cards/DB-2')[0], [PARTNER, BRANCH], 'the whole list, by id');
      assert.equal(typeof sent.findLast(([m, at]) => m === 'PATCH' && at === '/api/projects/demo/cards/DB-2')[2].base, 'string', 'against the card as it was read');
      await until((d) => d.querySelector('[aria-label="No longer about Branch"]'), 'the one named, in the editor');
      // Under each entity its fields, ticked when the card carries them out (MI-89); a tick sends the whole list.
      const carriedSent = () => sent.filter(([m, at, b]) => m === 'PATCH' && at === '/api/projects/demo/cards/DB-2' && b.carriesOut).map(([, , b]) => b.carriesOut);
      const tick = (name) => [...doc.querySelectorAll('.kb-carried-fields input[type="checkbox"]')].find((i) => i.closest('.mantine-Checkbox-root').textContent === name);
      await until(() => tick('Mobile'), 'its fields to tick');
      assert.deepEqual([tick('Geographic position').checked, tick('Mobile').checked], [true, false]);
      assert.equal(doc.querySelector('.kb-dlg-side .kb-card-fields').textContent, 'Carries out: Geographic position', 'and in the column, under its entity');
      await page.step(() => tick('Mobile').click());
      await until(() => carriedSent().length === 1, 'one more ticked');
      assert.deepEqual(carriedSent()[0], [{ entity: PARTNER, fields: ['f0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000002'] }]);
      await until(() => doc.querySelector('.kb-dlg-side .kb-card-fields')?.textContent === 'Carries out: Geographic position, Mobile', 'both in the column');
      await page.step(() => tick('Geographic position').click());
      await until(() => carriedSent().length === 2, 'one unticked');
      assert.deepEqual(carriedSent()[1], [{ entity: PARTNER, fields: ['f0000000-0000-4000-8000-000000000002'] }]);
      assert.equal(doc.querySelector('.kb-dlg-side .kb-card-entities').textContent, 'Trading partnerEntityCarries out: MobileBranchModule', 'and in the column');
      await page.step(() => doc.querySelector('[aria-label="No longer about Trading partner"]').click());
      await until(() => named('/api/projects/demo/cards/DB-2').length === 2, 'one taken off');
      assert.deepEqual(named('/api/projects/demo/cards/DB-2')[1], [BRANCH]);
      await page.step(() => [...doc.querySelectorAll('.mantine-Modal-content button')].find((b) => b.textContent === 'Done').click());
      await page.step(() => [...doc.querySelectorAll('.kb-dlg-side .kb-card-entities button')].find((b) => b.textContent === 'Branch').click());
      await until(() => dom.window.location.hash === `#demo/entities/${BRANCH}`, 'the entity’s page, from the card');

      // A decision: its entities on its page; one more named, one taken off.
      await go('#demo/adrs/1');
      await until((d) => d.querySelector('.kb-adr-entities'), 'the decision’s entities');
      assert.ok(doc.querySelector('.kb-adr-entities').textContent.startsWith('Entities it is aboutTrading partnerWhom the companies trade withEntity'));
      await until((d) => d.querySelector('input[aria-label="Name an entity"]'), 'a way to name one more');
      await pick('Name an entity', 'Branch · Module');
      await until(() => named('/api/projects/demo/adrs/1').length === 1, 'one more named');
      assert.deepEqual(named('/api/projects/demo/adrs/1')[0], [PARTNER, BRANCH]);
      await until((d) => d.querySelector('[aria-label="Take Branch off"]'), 'the one named');
      await page.step(() => doc.querySelector('[aria-label="Take Branch off"]').click());
      await until(() => named('/api/projects/demo/adrs/1').length === 2, 'one taken off');
      assert.deepEqual(named('/api/projects/demo/adrs/1')[1], [PARTNER]);

      // An entity: the cards that name it, by column in the board's order, and its decisions.
      await go(`#demo/entities/${PARTNER}`);
      await until((d) => d.querySelectorAll('.kb-entity-column').length === 2, 'its cards, by column');
      assert.deepEqual([...doc.querySelectorAll('.kb-entity-column')].map((c) => c.textContent), ['To do · 1DB-2Write the guide', 'In progress · 1DB-1Fix the invoice export']);
      assert.ok(text().includes('ADR-1Keep the vault in Postgres'), 'and its decisions');
      await go(`#demo/entities/${BRANCH}`);
      await until('No card names it yet.');
      assert.ok(text().includes('No decision names it yet.'));
      await go(`#demo/entities/${PARTNER}`);
      await until((d) => d.querySelector('.kb-entity-column'), 'the first again');
      await page.step(() => [...doc.querySelectorAll('.kb-entity-section button')].find((b) => b.textContent === 'ADR-1').click());
      await until(() => dom.window.location.hash === '#demo/adrs/1', 'a decision’s page, from the entity');
    } finally {
      // The board as it was, for the tests that follow.
      cards.find((c) => c.key === 'DB-2').entities = before;
      cards.find((c) => c.key === 'DB-2').carriesOut = carriedBefore;
      adrChanges.delete(1);
      await page.step(() => page.legacy.reloadProject());
    }
    assert.deepEqual(page.errors, []);
  });

  test('the entities (MI-86): the grid by kind, a new one, an entity with its fields, links and text, its versions, and the changes with their undo and their line on the dashboard', async () => {
    const doc = dom.window.document;
    const button = (label, within = doc) => [...within.querySelectorAll('button')].find((b) => b.textContent === label);
    const type = (input, value) => {
      const proto = input.tagName === 'TEXTAREA' ? dom.window.HTMLTextAreaElement.prototype : dom.window.HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(input, value);
      input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    };
    const labelled = (label, within = doc) => within.querySelector(`[aria-label="${label}"]`);
    const field = (label, within = doc) => [...within.querySelectorAll('.mantine-InputWrapper-root')].find((w) => w.querySelector('label')?.textContent === label)?.querySelector('input, textarea');
    inbox.entities = [{ project: 'demo', changes: 1, latest: 'Trading partner', agents: true, at: '2026-11-21T10:00:00.000Z' }];
    try {
      await page.step(() => page.legacy.refreshInbox());
      // A line of the dashboard's queue: what an agent wrote since the owner looked. The sidebar counts none of it (MI-104).
      await go('#demo/dashboard');
      await until((d) => d.querySelector('.kb-queue-line[data-kind="entities"]'), 'a line of the queue');
      assert.ok(text().includes('1 change to the entities since you looked') && text().includes('The latest to Trading partner'));
      await sidebarTab('Menu');
      const link = [...doc.querySelectorAll('.kb-nav .mantine-NavLink-root')].find((l) => l.textContent.startsWith('Entities'));
      assert.equal(link.textContent, 'Entities', 'a badge is what waits on you, or how many a set holds: changes are neither');
      const decisions = [...doc.querySelectorAll('.kb-nav .mantine-NavLink-root')].find((l) => l.textContent.startsWith('Decisions'));
      assert.equal(decisions.textContent, 'Decisions', 'nor does Decisions show the proposed ones (MI-106): the Dashboard does');
      // The grid: a row an entity, with its kind, its fields and links by count, and who changed it last; by kind when asked.
      await go('#demo/entities');
      await until((d) => d.querySelectorAll('.kb-entities-grid tbody tr').length === 2, 'the grid');
      // Its foot says how many records it shows (MI-105); it and the header stay in sight by the page's CSS.
      const foot = () => doc.querySelector('.kb-entities-grid').closest('.kb-grid-box').querySelector('.kb-grid-foot').textContent;
      assert.equal(foot(), '2 records');
      const rows = () => [...doc.querySelectorAll('.kb-entities-grid tbody tr')].map((r) => [...r.querySelectorAll('td')].map((td) => td.textContent));
      assert.deepEqual(rows().map((r) => r.slice(0, 4)), [
        ['BranchWhere a partner trades', 'Module', '0', '1'],
        ['Trading partnerWhom the companies trade with', 'Entity', '2', '1'],
      ]);
      assert.deepEqual(rows().map((r) => r[4]), ['0', '1'], 'how many of its fields no card carries out (MI-89)');
      assert.ok(rows()[1][5].endsWith('claude-code · claude-opus-5-5'), 'who changed it last');
      await page.step(() => labelled('Kind').click());
      await until((d) => [...d.querySelectorAll('[role="option"]')].some((o) => o.textContent === 'Module'), 'the kinds');
      await page.step(() => [...doc.querySelectorAll('[role="option"]')].find((o) => o.textContent === 'Module').click());
      await until((d) => d.querySelectorAll('.kb-entities-grid tbody tr').length === 1, 'one kind');
      assert.ok(text().includes('1 of 2'));
      assert.equal(foot(), '1 of 2 records', 'and of how many, filtered');
      // On a phone each entity is a card (MI-138): its name and line on the whole width, its kind
      // below, the counts left out, and a select to sort; the page no table.
      await page.step(() => screen.phone(true));
      await until((d) => d.querySelectorAll('.kb-entities-grid .kb-grid-card').length === 1, 'a phone’s cards');
      assert.equal(doc.querySelector('.kb-entities-grid thead'), null, 'no table on a phone');
      const phoneCard = doc.querySelector('.kb-entities-grid .kb-grid-card');
      assert.ok(phoneCard.querySelector('.kb-grid-card-title').textContent.startsWith('Branch'), 'its name first');
      assert.ok(phoneCard.querySelector('.kb-grid-card-details').textContent.includes('Module'), 'its kind below');
      assert.ok(doc.querySelector('input[aria-label="Sort by"]'), 'a select sorts them');
      assert.equal(doc.querySelector('.kb-grid-foot').textContent, '1 of 2 records', 'the foot as before');
      await page.step(() => screen.phone(false));
      await until((d) => d.querySelectorAll('.kb-entities-grid thead th').length === 6, 'every column');

      // A new one: its name, its kind and its line; then its own page.
      await page.step(() => button('New entity').click());
      await until('The concept, as the project calls it.');
      const modal = () => doc.querySelector('.mantine-Modal-content');
      assert.ok(button('Create it', modal()).disabled, 'it needs a name');
      await page.step(() => type(field('Name', modal()), 'Site'));
      await page.step(() => type(field('What it is, in a line', modal()), 'Where goods are kept'));
      await page.step(() => button('Create it', modal()).click());
      await until(() => dom.window.location.hash === `#demo/entities/${SITE}`, 'the new entity’s page');
      assert.deepEqual(sent.find(([m, path]) => m === 'POST' && path === '/api/projects/demo/entities')[2], { name: 'Site', kind: '', line: 'Where goods are kept' });
      await until('No fields yet.');
      assert.ok(text().includes('No links yet.') && text().includes('Nothing written yet.'));

      // An entity: its name, kind and line where they show, its fields in their order, its links, its text.
      await go(`#demo/entities/${PARTNER}`);
      await until('Geographic position');
      assert.deepEqual([labelled('Entity name').value, labelled('Kind').value, labelled('What it is, in a line').value], ['Trading partner', 'Entity', 'Whom the companies trade with']);
      const fieldRows = () => [...doc.querySelectorAll('[data-field]')].map((r) => r.textContent);
      assert.deepEqual(fieldRows(), ['Geographic positionEvery one has it.OpenDB-2 To do', 'MobilePrivate individuals have one.No card'], 'each with where it stands, by its cards (MI-89)');
      assert.equal(doc.querySelector('[data-link]').textContent, 'has many → BranchEach belongs to one partner.');
      assert.ok(doc.querySelector('.kb-entity .kb-doc-body strong')?.textContent === 'every', 'its text, as Markdown shows');
      // Its line, changed where it shows.
      await page.step(() => type(labelled('What it is, in a line'), 'Whom the companies buy from and sell to'));
      await page.step(() => labelled('What it is, in a line').dispatchEvent(new dom.window.FocusEvent('focusout', { bubbles: true })));
      await until(() => sent.some(([m, path, b]) => m === 'PATCH' && path === `/api/projects/demo/entities/${PARTNER}` && b.line === 'Whom the companies buy from and sell to'), 'the line saved');
      // Its name and its kind likewise.
      const leave = (input) => page.step(() => input.dispatchEvent(new dom.window.FocusEvent('focusout', { bubbles: true })));
      await page.step(() => type(labelled('Kind'), 'Master data'));
      await leave(labelled('Kind'));
      await until(() => sent.some(([m, path, b]) => m === 'PATCH' && path === `/api/projects/demo/entities/${PARTNER}` && b.kind === 'Master data'), 'the kind saved');
      await page.step(() => type(labelled('Entity name'), '  Business   partner '));
      await leave(labelled('Entity name'));
      await until(() => sent.some(([m, path, b]) => m === 'PATCH' && path === `/api/projects/demo/entities/${PARTNER}` && b.name === 'Business partner'), 'the name saved, as one line');
      await page.step(() => type(labelled('Entity name'), ' '));
      await leave(labelled('Entity name'));
      await until(() => labelled('Entity name').value === 'Business partner', 'an entity keeps a name');
      await page.step(() => type(labelled('Entity name'), 'Trading partner'));
      await leave(labelled('Entity name'));
      await until(() => sent.some(([m, path, b]) => m === 'PATCH' && path === `/api/projects/demo/entities/${PARTNER}` && b.name === 'Trading partner'), 'its name again');
      // Its text, written as a document's: saved a moment after the writing stops, against the entity it was written on.
      await page.step(() => [...doc.querySelectorAll('.kb-entity .mantine-SegmentedControl-label')].find((l) => l.textContent === 'Edit').click());
      await until((d) => d.querySelector('.kb-entity .ProseMirror')?.textContent.includes('Shared by every company.'), 'its text in the editor');
      await page.step(() => doc.querySelector('.kb-entity .ProseMirror').editor.commands.insertContent('Always. '));
      await until(() => sent.some(([m, path, b]) => m === 'PATCH' && path === `/api/projects/demo/entities/${PARTNER}` && /Always\./.test(b.body ?? '') && typeof b.base === 'string'), 'the text saved');
      await until((d) => d.querySelector('.kb-entity .kb-doc-status')?.textContent === 'Saved', 'Saved');
      await page.step(() => [...doc.querySelectorAll('.kb-entity .mantine-SegmentedControl-label')].find((l) => l.textContent === 'View').click());
      await until((d) => d.querySelector('.kb-entity .kb-doc-body')?.textContent.includes('Always.'), 'the text as it reads');
      // A field changed in its row.
      await page.step(() => labelled('Change Mobile').click());
      await until('What must hold');
      await page.step(() => type(field('What must hold', doc.querySelector('.kb-entity-form')), 'Private individuals have at least one.'));
      await page.step(() => button('Save', doc.querySelector('.kb-entity-form')).click());
      await until(() => fieldRows()[1] === 'MobilePrivate individuals have at least one.No card', 'the field changed');
      assert.deepEqual(sent.find(([m, path]) => m === 'PATCH' && path.startsWith(`/api/projects/demo/entities/${PARTNER}/fields/`))[2], { name: 'Mobile', text: 'Private individuals have at least one.' });
      // A field added, moved up and removed.
      await page.step(() => button('Add a field').click());
      await until('What must hold');
      await page.step(() => type(field('Name', doc.querySelector('.kb-entity-form')), 'VAT number'));
      await page.step(() => type(field('What must hold', doc.querySelector('.kb-entity-form')), 'Checked against VIES.'));
      await page.step(() => button('Add the field').click());
      await until(() => fieldRows().length === 3, 'the new field');
      assert.deepEqual(sent.find(([m, path]) => m === 'POST' && path === `/api/projects/demo/entities/${PARTNER}/fields`)[2], { name: 'VAT number', text: 'Checked against VIES.' });
      await page.step(() => labelled('Move VAT number up').click());
      await until(() => fieldRows()[1]?.startsWith('VAT number'), 'moved up');
      const moved = sent.findLast(([m, path, b]) => m === 'PATCH' && path === `/api/projects/demo/entities/${PARTNER}` && b.fields);
      assert.deepEqual([moved[2].fields.map((f) => f.name), typeof moved[2].base], [['Geographic position', 'VAT number', 'Mobile'], 'string'], 'the whole list, in its new order');
      assert.ok(labelled('Move Geographic position up').disabled && labelled('Move Mobile down').disabled, 'the first goes no higher, the last no lower');
      await page.step(() => labelled('Remove VAT number').click());
      await until(() => fieldRows().length === 2, 'removed');
      // A link to another entity, and one removed; the other side shows it as its own.
      await page.step(() => button('Add a link').click());
      await until('A label, read from this entity to the other.');
      await page.step(() => field('To', doc.querySelector('.kb-entity-form')).click());
      await until((d) => [...d.querySelectorAll('[role="option"]')].some((o) => o.textContent === 'Site'), 'the other entities');
      await page.step(() => [...doc.querySelectorAll('[role="option"]')].find((o) => o.textContent === 'Site').click());
      await page.step(() => type(field('How', doc.querySelector('.kb-entity-form')), 'delivers to'));
      await page.step(() => button('Add the link').click());
      await until(() => doc.querySelectorAll('[data-link]').length === 2, 'the new link');
      assert.deepEqual(sent.find(([m, path]) => m === 'POST' && path === `/api/projects/demo/entities/${PARTNER}/links`)[2], { to: SITE, label: 'delivers to', note: '' });
      await page.step(() => labelled('Remove the link to Site').click());
      await until(() => doc.querySelectorAll('[data-link]').length === 1, 'the link removed');
      await page.step(() => button('Branch', doc.querySelector('[data-link]')).click());
      await until(() => dom.window.location.hash === `#demo/entities/${BRANCH}`, 'the other entity');
      await until((d) => d.querySelector('[data-linked-from]'), 'the link from the other side');
      assert.equal(doc.querySelector('[data-linked-from]').textContent, 'Trading partner has many → BranchEach belongs to one partner.from there');

      // Its versions: what each changed, whole when opened, and one brought back.
      await go(`#demo/entities/${PARTNER}`);
      await until('Geographic position');
      await page.step(() => doc.querySelector('.kb-entity [aria-label="More"]').click());
      await until(() => [...doc.querySelectorAll('[role="menuitem"]')].some((m) => m.textContent === 'Versions'), 'the menu');
      await page.step(() => [...doc.querySelectorAll('[role="menuitem"]')].find((m) => m.textContent === 'Versions').click());
      await until('Trading partner: its versions');
      const versions = () => [...doc.querySelectorAll('.kb-versions .kb-memory-item')];
      await until(() => versions().length === 2, 'its versions');
      assert.deepEqual(versions().map((v) => v.querySelector('.mantine-Badge-label')?.textContent), ['Changed', 'Created']);
      assert.ok(versions()[0].textContent.includes('line, 1 field added') && versions()[0].textContent.includes('Current') && versions()[0].textContent.includes('claude-code · claude-opus-5-5'));
      await page.step(() => versions()[0].querySelector('.kb-memory-toggle').click());
      await until(() => doc.querySelector('.kb-versions .kb-diff'), 'what it changed');
      assert.deepEqual(
        [...doc.querySelectorAll('.kb-versions .kb-diff-line')].map((l) => [l.dataset.op, l.textContent]),
        [
          ['del', '−Line: Whom they trade with'],
          ['add', '+Line: Whom the companies trade with'],
          ['add', '+Mobile: Private individuals have one.'],
        ],
      );
      assert.ok(!button('Bring back', versions()[0]), 'the current one is not brought back');
      await page.step(() => button('Bring back', versions()[1]).click());
      await until(() => sent.some(([m, path, b]) => m === 'POST' && path === `/api/projects/demo/entities/${PARTNER}/versions/11/restore` && b.side === 'became'), 'the restore');
      await until('Brought back: Trading partner');
      await page.step(() => doc.querySelector('.mantine-Modal-close').click());

      // Changes: every entity's, the agent's since the owner looked marked new, seen by opening them, and undone.
      await go('#demo/entities/changes');
      await until('Every change to this project’s entities');
      const changes = () => [...doc.querySelectorAll('.kb-memory-item')];
      await until(() => changes().length === 2, 'the changes');
      assert.deepEqual(
        changes().map((c) => [c.querySelector('.mantine-Badge-label')?.textContent, c.querySelector('.kb-memory-title').textContent, c.hasAttribute('data-new')]),
        [
          ['Changed', 'Trading partner', true],
          ['Created', 'Trading partner', false],
        ],
        'the agent’s change since the owner last looked is new; their own on the page is not',
      );
      assert.ok(changes()[0].textContent.includes('line, 1 field added · claude-code · claude-opus-5-5'));
      await until(() => sent.some(([m, path, b]) => m === 'POST' && path === '/api/projects/demo/entity-changes/seen' && b.at === '2026-11-21T10:00:00.000Z'), 'seen');
      assert.ok(button('Undo', changes()[0]) && !button('Undo', changes()[1]), 'undone while the entity is as the change left it');
      await page.step(() => button('Undo', changes()[0]).click());
      await until(() => sent.some(([m, path]) => m === 'POST' && path === '/api/projects/demo/entity-changes/12/undo'), 'the undo');
      await until('Undone: Trading partner');
      await page.step(() => button('Open', changes()[1]).click());
      await until(() => dom.window.location.hash === `#demo/entities/${PARTNER}`, 'the change’s entity');

      // Deleted, it is in Settings → Deleted, which brings it back.
      await until('Geographic position');
      await page.step(() => doc.querySelector('.kb-entity [aria-label="More"]').click());
      await until(() => [...doc.querySelectorAll('[role="menuitem"]')].some((m) => m.textContent === 'Delete'), 'the menu');
      await page.step(() => [...doc.querySelectorAll('[role="menuitem"]')].find((m) => m.textContent === 'Delete').click());
      await until('Delete Trading partner?');
      await page.step(() => button('Delete', doc.querySelector('.mantine-Modal-content')).click());
      await until(() => dom.window.location.hash === '#demo/entities', 'back to the entities');
      await until('Trading partner deleted.');
      await go('#demo/settings/deleted');
      await until('Old thing');
      const old = [...doc.querySelectorAll('.kb-deleted tbody tr')].find((r) => r.textContent.includes('Old thing'));
      await page.step(() => button('Bring back', old).click());
      await until('Old thing is back among the entities.');
      // One that is not there says so.
      await go('#demo/entities/a1b2c3d4-0000-4000-8000-0000000000ff');
      await until('That entity is no longer here.');
    } finally {
      delete inbox.entities;
      screen.phone(false);
      await page.step(() => page.legacy.refreshInbox());
    }
    assert.deepEqual(page.errors, []);
  });

  test('the agents: who holds a card now, each session, and the cards by model', async () => {
    await go('#demo/agents');
    await until('At work now');
    const cells = (grid) => [...dom.window.document.querySelectorAll(`${grid} tbody tr:first-child td`)].map((td) => td.textContent);
    // Each list a grid: who holds a card now, each session, the cards by model.
    assert.deepEqual(cells('.kb-agent-now').slice(0, 5), ['DB-1', 'Fix the invoice export', 'board-ui', 'claude-code · some-model', 'Demo board']);
    assert.deepEqual(cells('.kb-agent-sessions').slice(0, 4), ['board-ui', 'claude-code 2.1.0 · some-model', 'a/b @ db-1-export', '3 card changes, 1 comment']);
    assert.ok(text().includes('Sessions, the last 30 days'));
    assert.ok(dom.window.document.querySelector('a[href="https://claude.ai/code/session_x"]'), 'a link to the session');
    // A session's cards open below it.
    assert.ok(!dom.window.document.querySelector('.kb-agent-cards'));
    await page.step(() => [...dom.window.document.querySelectorAll('.kb-agent-sessions button')].find((b) => b.textContent === '1 card').click());
    await until((d) => d.querySelector('.kb-agent-cards')?.textContent === 'DB-1', 'the session’s cards');
    // And what it changed, in order (MI-103), each opening what it changed.
    await until((d) => d.querySelectorAll('.kb-session-trail .kb-trail-line').length === 3, 'the session’s trail');
    assert.deepEqual(
      [...dom.window.document.querySelectorAll('.kb-session-trail .kb-trail-line')].map((l) => [l.querySelector('.mantine-Badge-label').textContent, l.querySelector('button').textContent]),
      [
        ['Card', 'DB-1 Fix the invoice export'],
        ['Entity', 'Trading partner'],
        ['Comment', 'DB-1 Fix the invoice export'],
      ],
    );
    assert.deepEqual([...dom.window.document.querySelectorAll('.kb-agent-models tbody td')].map((td) => td.textContent).slice(0, 4), ['some-model', 'claude-code', '2', '1']);
    // One project at a time (MI-172): All projects first, and the one picked narrows every section.
    const pickInput = () => dom.window.document.querySelector('.kb-agents-project input');
    assert.equal(pickInput().value, 'All projects', 'every project, at first');
    const before = sent.length;
    const choose = async (label) => {
      await page.step(() => pickInput().click());
      await until(() => [...dom.window.document.querySelectorAll('[role="option"]')].some((o) => o.textContent === label), `the option ${label}`);
      await page.step(() => [...dom.window.document.querySelectorAll('[role="option"]')].find((o) => o.textContent === label).click());
    };
    await choose('Demo board');
    await until(() => sent.slice(before).some(([m, r]) => r === '/api/agents?project=demo'), 'its own read');
    await until('No agent holds a card in Demo board now.');
    assert.ok(text().includes('No agent changed anything in Demo board in the last 30 days.'));
    assert.ok(text().includes('No model has held a card in Demo board yet.'));
    assert.equal(pickInput().value, 'Demo board');
    await choose('All projects');
    await until(() => dom.window.document.querySelector('.kb-agent-now tbody tr'), 'every project again');
    assert.equal(pickInput().value, 'All projects');
    assert.deepEqual(page.errors, []);
  });

  test('the vault, the account and signing in', async () => {
    await go('#demo/vault');
    await until('This project has no vault yet');
    await page.step(() => dom.window.document.querySelector('[aria-label="Connect an agent"]').click());
    await until('the prompt init demo');
    assert.match(text(), /<!-- mem-island:start v12 [0-9a-f]{8} -->/);
    assert.ok(text().includes('project `demo` (cards like `DB-12`)'), 'the guide shows the lines init writes');
    assert.match(text(), /<!-- mem-island v12 [0-9a-f]{8}: written by Mem-Island's init prompt/);
    assert.ok(text().includes('How this repository keeps to the board.'), 'and the board’s file');
    assert.ok(text().includes('work_on DB-12') && !text().includes('next_card demo'), 'and prompts that need no project');
    assert.ok(text().includes('https://mem-island.test/mcp'), 'MCP at the page’s address, without a session that names another');
    await page.step(() => dom.window.document.querySelector('.mantine-Modal-close')?.click());
    // The account's colours: a card a theme, one click and the page is in it.
    page.legacy.cloud.session = { mcp: 'https://mcp.mem-island.test/mcp' };
    await go('#demo/account');
    await until('The page’s colours, on every device you sign in on.');
    assert.ok(text().includes('https://mcp.mem-island.test/mcp') && !text().includes('claude mcp add'), 'the MCP server the session names, for any agent');
    page.legacy.cloud.session = null;
    assert.deepEqual([...dom.window.document.querySelectorAll('.kb-theme')].map((b) => b.textContent), ['Ocean', 'Forest', 'Grape', 'Sunset', 'Contrast']);
    await page.step(() => [...dom.window.document.querySelectorAll('.kb-theme')].find((b) => b.textContent === 'Forest').click());
    await until(() => dom.window.document.documentElement.getAttribute('data-kb-theme') === 'forest', 'the page in Forest');
    await until(() => sent.some(([method, path, change]) => method === 'PUT' && path === '/api/session/theme' && change.theme === 'forest'), 'kept with the account');
    await page.step(() => [...dom.window.document.querySelectorAll('.kb-theme')].find((b) => b.textContent === 'Ocean').click());
    await until(() => !dom.window.document.documentElement.hasAttribute('data-kb-theme'), 'and back in Ocean');
    await go('#demo/account/notifications');
    await until('Within minutes');
    for (const wanted of ['Once a day', 'Europe/Athens', 'Chrome on Linux', 'Also by email, to owner@mem-island.test', 'This browser cannot get notifications from the board']) {
      assert.ok(text().includes(wanted), wanted);
    }
    // MI-136: Once a day holds push too, and a device nothing reached for days while news went out is marked, a test beside it.
    assert.ok(text().includes('Web push and email alike: once a day'), 'the cadence holds push too');
    assert.ok(text().includes('Not reached for days'), 'the device nothing reached');
    await page.step(() => [...dom.window.document.querySelectorAll('button')].find((b) => b.textContent === 'Send a test').click());
    await until(() => sent.some(([m, path]) => m === 'POST' && path === '/api/notify/test'), 'a test from beside the device');
    // Push not set up on the board: said plainly, and no device is asked.
    notify.push = false;
    await go('#demo/account');
    await go('#demo/account/notifications');
    await until('Web push is not set up on this board');
    assert.ok(text().includes('No device gets notifications from it'));
    notify.push = true;
    // A browser that can get push (jsdom has none, so a fake): asked once, by a notice; subscribed again on its own; left off where turned off.
    {
      const w = dom.window;
      let permission = 'default';
      let current = null;
      let made = 0;
      const pushManager = {
        getSubscription: async () => current,
        subscribe: async () => {
          made += 1;
          const sub = {
            endpoint: `https://push.test/${made}`,
            toJSON: () => ({ endpoint: sub.endpoint, keys: { p256dh: 'P', auth: 'A' } }),
            unsubscribe: async () => {
              if (current === sub) current = null;
              return true;
            },
          };
          current = sub;
          return sub;
        },
      };
      const reg = { pushManager };
      const notification = { get permission() { return permission; }, requestPermission: async () => (permission = 'granted') };
      Object.defineProperty(w.navigator, 'serviceWorker', { value: { getRegistration: async () => reg, register: async () => reg, ready: Promise.resolve(reg) }, configurable: true });
      w.PushManager = function PushManager() {};
      w.Notification = notification;
      globalThis.Notification = notification;
      const look = () => page.step(() => w.document.dispatchEvent(new w.Event('visibilitychange')));
      const notice = () => w.document.querySelector('[aria-label="Notifications on this device"]');
      const subscribed = () => sent.filter(([m, path]) => m === 'POST' && path === '/api/notify/subscriptions').length;
      await go('#demo');
      await look();
      await until(notice, 'the notice on a device never asked');
      assert.ok(text().includes('Get notifications on this device?'));
      // Not now: remembered on the device, and it does not come back.
      await page.step(() => [...notice().querySelectorAll('button')].find((b) => b.textContent === 'Not now').click());
      await until(() => !notice(), 'the notice gone');
      await look();
      await page.step(() => new Promise((resolve) => setTimeout(resolve, 50)));
      assert.equal(notice(), null, 'Not now holds on this device');
      // Yes asks for the browser's permission from that click, and subscribes.
      w.localStorage.removeItem('mem-island-push-not-now');
      await look();
      await until(notice, 'the notice again, Not now forgotten');
      await page.step(() => [...notice().querySelectorAll('button')].find((b) => b.textContent === 'Yes').click());
      await until(() => subscribed() === 1 && !notice(), 'subscribed from the notice');
      assert.equal(permission, 'granted');
      assert.equal(sent.find(([m, path]) => m === 'POST' && path === '/api/notify/subscriptions')[2].endpoint, 'https://push.test/1');
      // The browser drops its subscription: the page subscribes again on its own, with no question.
      current = null;
      await look();
      await until(() => subscribed() === 2, 'subscribed again on its own');
      assert.equal(notice(), null, 'without asking');
      // The board forgot the device (its push service said it is gone): a new subscription, the old one let go.
      notify.devices = notify.devices.filter((d) => d.id !== w.localStorage.getItem('mem-island-push-device'));
      await look();
      await until(() => subscribed() === 3, 'subscribed again when the board forgot it');
      assert.equal(current.endpoint, 'https://push.test/3');
      // Turned off here: left off, even with the permission standing.
      await go('#demo/account/notifications');
      await until('This device gets them.');
      await page.step(() => [...w.document.querySelectorAll('button')].find((b) => b.textContent === 'Turn off here').click());
      await until('Turned off here: the board leaves it off until you turn it on.');
      assert.equal(current, null);
      await look();
      await page.step(() => new Promise((resolve) => setTimeout(resolve, 50)));
      assert.equal(subscribed(), 3, 'not subscribed again after Turn off here');
      assert.equal(notice(), null);
      // Turned on again from the tab: the page keeps it on once more.
      await page.step(() => [...w.document.querySelectorAll('button')].find((b) => b.textContent === 'Turn on for this device').click());
      await until('This device gets them.');
      assert.equal(subscribed(), 4);
      delete w.navigator.serviceWorker;
      delete w.PushManager;
      delete w.Notification;
      delete globalThis.Notification;
    }
    await go('#demo/account/tokens');
    await until('laptop');
    const tokens = [...dom.window.document.querySelectorAll('.kb-tokens tbody tr')].map((r) => [...r.querySelectorAll('td')].slice(0, 4).map((td) => td.textContent));
    assert.deepEqual(tokens[0], ['laptop', 'every project', 'read only', 'never expires']);
    assert.deepEqual(tokens[1].slice(0, 3), ['demo-ci', 'Demo board', 'read and change']);
    assert.ok(tokens[1][3].startsWith('until '));
    // A new token reaches every project of the workspace unless narrowed (MI-176): nothing is picked for it.
    const picked = [...dom.window.document.querySelectorAll('.mantine-Pill-label')].map((e) => e.textContent);
    assert.deepEqual(picked, [], 'a new token starts at every project');
    assert.ok(text().includes('Empty: every project of this workspace, those made later too.'));
    assert.ok(!text().includes('Workspace'), 'one workspace: no column for it');
    const tokenName = dom.window.document.querySelector('input[placeholder="laptop, CI…"]');
    await page.step(() => {
      const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set;
      setter.call(tokenName, 'codex');
      tokenName.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    });
    await page.step(() => [...dom.window.document.querySelectorAll('button')].find((b) => b.textContent === 'Make token').click());
    await until('codex: copy it now');
    const madeToken = sent.findLast(([m, path]) => m === 'POST' && path === '/api/tokens');
    assert.equal(madeToken[2].projects, null, 'sent for every project');
    // The admin's tenants are Workspaces to people (MI-28), each with its plan.
    const trialEnds = new Date(Date.now() + 10.5 * 86_400_000).toISOString();
    page.legacy.cloud.session = {
      user: { name: 'Owner', email: 'owner@mem-island.test', isAdmin: true },
      tenant: { slug: 'main', name: 'Mem-Island', role: 'admin', plan: 'comp', status: 'active' },
      tenants: [
        { slug: 'main', name: 'Mem-Island', role: 'admin', plan: 'comp', status: 'active' },
        { slug: 'side', name: 'Side', role: 'admin', plan: 'team', status: 'trialing', trialEnds },
      ],
    };
    // With several workspaces, the list names each token's (MI-176), and the form the one it is for.
    await go('#demo/account/tokens');
    await until('Empty: every project of Mem-Island, those made later too.');
    assert.ok([...dom.window.document.querySelectorAll('.kb-tokens th')].some((th) => th.textContent === 'Workspace'));
    // The workspace the page works in, the person's others, and a new one of their own (MI-31).
    await go('#demo/account');
    await until((d) => d.querySelector('[aria-label="New workspace"]'), 'the new workspace’s field');
    assert.equal(dom.window.document.querySelector('[aria-label="Work in"]').value, 'Mem-Island · Comp');
    assert.ok(text().includes('Mem-Island · Comp'));
    // Account holds the person's own alone: the operator's tabs are the console's (MI-33).
    assert.deepEqual([...dom.window.document.querySelectorAll('.kb-main .mantine-Tabs-tab')].map((t) => t.textContent), ['Account', 'Notifications', 'Tokens', 'Workspace']);
    // The workspace's settings, its admin's (MI-34): its plan, its use, its members, an invitation.
    await go('#demo/account/workspace?billing=done');
    await until(PLANS_HERE ? 'Choose Team' : '4 projects · 2 people · 1 invited');
    const planned = PLANS_HERE ? ['trial, 6 days left', 'Personal does not fit this workspace yet: 4 projects of 3'] : [];
    for (const wanted of [...planned, '4 projects · 2 people · 1 invited', 'ann@mem-island.test', 'bob@mem-island.test']) assert.ok(text().includes(wanted), wanted);
    if (PLANS_HERE) assert.equal([...dom.window.document.querySelectorAll('button')].find((b) => b.textContent === 'Choose Personal').disabled, true, 'Personal does not fit');
    const invite = dom.window.document.querySelector('[aria-label="Invite to the workspace"]');
    await page.step(() => {
      const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set;
      setter.call(invite, 'cy@mem-island.test');
      invite.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    });
    await page.step(() => [...dom.window.document.querySelectorAll('button')].find((b) => b.textContent === 'Invite').click());
    await until('cy@mem-island.test is invited, by email.');
    assert.ok(sent.some(([m, path, b]) => m === 'POST' && path === '/api/workspace/invitations' && b.email === 'cy@mem-island.test' && b.role === 'member'));
    if (PLANS_HERE) {
      await page.step(() => [...dom.window.document.querySelectorAll('button')].find((b) => b.textContent === 'Choose Team').click());
      await until('Payments are not open yet');
      await go('#demo/account');
      // A read-only workspace (MI-35): its member is told who can make it whole; its admin, the way to a plan.
      const session = page.legacy.cloud.session;
      page.legacy.cloud.session = { ...session, tenant: { ...session.tenant, role: 'member', status: 'read_only' }, admins: [{ email: 'ada@acme.test', name: 'Ada' }] };
      await go('#demo/account/notifications');
      await until('Its admins can choose one: Ada.');
      assert.ok(text().includes('This workspace is read only'));
      page.legacy.cloud.session = { ...session, tenant: { ...session.tenant, status: 'trialing', trialEnds: new Date(Date.now() + 2.5 * 86_400_000).toISOString() } };
      await go('#demo/account/tokens');
      await until('The trial ends in 3 days');
      assert.ok(text().includes('Choose a plan'));
      page.legacy.cloud.session = session;
    }
    await go('#demo/account');
    if (CONSOLE_HERE) {
      // The console opens on its Overview (MI-43): counts alone.
      await go('#demo/console');
      await until('Revenue a month');
      assert.deepEqual([...dom.window.document.querySelectorAll('.kb-main .mantine-Tabs-tab')].map((t) => t.textContent), ['Overview', 'Workspaces', 'Subscriptions', 'Accounts', 'Email', 'Service', 'Audit']);
      for (const wanted of ['$45.00', 'from 2 subscriptions', 'Acme', '1 waiting to be let in', '52calls', '2 in their trial']) assert.ok(text().includes(wanted), wanted);
      // The service: the operator's switch, sign-up by invitation, then open; the plans with Stripe's prices; an announcement.
      await go('#demo/console/service');
      await until('Anyone can sign up');
      assert.ok(text().includes('By invitation only'));
      await page.step(() => dom.window.document.querySelector('.mantine-Switch-input').click());
      await until('A verified account gets a workspace of its own');
      assert.ok(sent.some(([m, path, b]) => m === 'PUT' && path === '/api/admin/service' && b.signup === 'open'));
      await until('$15.00 a member');
      assert.ok(text().includes('$120.00') && text().includes('no price'));
      const announcement = dom.window.document.querySelector('[aria-label="Announcement"]');
      await page.step(() => {
        const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype, 'value').set;
        setter.call(announcement, 'Maintenance on Sunday.');
        announcement.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
      });
      await page.step(() => [...dom.window.document.querySelectorAll('button')].find((b) => b.textContent === 'Announce').click());
      await until('Take down');
      assert.ok(sent.some(([m, path, b]) => m === 'PUT' && path === '/api/admin/service' && b.announcement === 'Maintenance on Sunday.' && b.level === 'info'));
      // The console's workspaces: plan, status, people and projects by count, the month's models; one opened.
      await go('#demo/console/workspaces');
      await until('Add workspace');
      for (const wanted of ['New workspace', 'read only', '12 Jev, 40 embeddings', 'none']) assert.ok(text().includes(wanted), wanted);
      assert.equal(dom.window.document.querySelector('[aria-label="Plan of Mem-Island"]').value, 'Comp');
      assert.ok(!/tenant/i.test(text()), 'the page says workspace, never tenant');
      await page.step(() => [...dom.window.document.querySelectorAll('tbody tr')].find((r) => r.textContent.includes('Acme')).click());
      await until('Extend the trial');
      for (const wanted of ['ada@acme.test', 'Invited: new@acme.test', '$45.00', 'past_due', 'payment failed', 'In Stripe']) assert.ok(text().includes(wanted), wanted);
      await page.step(() => [...dom.window.document.querySelectorAll('button')].find((b) => b.textContent === 'Make whole').click());
      await until(() => sent.some(([m, path, b]) => m === 'PATCH' && path === '/api/admin/tenants/acme' && b.status === 'active'), 'Acme made whole');
      await page.step(() => [...dom.window.document.querySelectorAll('button')].find((b) => b.textContent === 'Extend the trial').click());
      await until(() => sent.some(([m, path, b]) => m === 'PATCH' && path === '/api/admin/tenants/acme' && b.trialDays === 7), 'its trial extended');
      await page.step(() => dom.window.document.querySelector('.mantine-Modal-close').click());
      // The subscriptions, and Stripe's events below.
      await go('#demo/console/subscriptions');
      await until('Stripe’s events');
      assert.ok(text().includes('$45.00') && text().includes('past due') && text().includes('payment failed'));
      // The accounts, the invitations among them (Invited), and how each signs in.
      await go('#demo/console/accounts');
      await until('wes@acme.test');
      assert.ok(text().includes('GitHub') && text().includes('new@acme.test'));
      await page.step(() => [...dom.window.document.querySelectorAll('label')].find((l) => l.textContent.startsWith('Invited')).click());
      await until(() => !text().includes('wes@acme.test'), 'the invitations alone');
      assert.ok(text().includes('Acme, as member'));
      await go('#demo/console/invitations');
      await until('new@acme.test');
      // The emails (MI-44): one a tab on the left, its template, its placeholders and its preview.
      await go('#demo/console/email');
      await until('Placeholders:');
      const emailTabs = [...dom.window.document.querySelectorAll('[aria-label="Emails"] .mantine-Tabs-tab')].map((t) => t.textContent);
      assert.deepEqual(emailTabs.slice(0, 3), ['Welcome', 'Invitation', 'Verification code']);
      assert.ok(emailTabs.includes('Notifications · off') && emailTabs.at(-1) === 'Sent');
      assert.equal(dom.window.document.querySelector('[aria-label="Preview"] .kb-email-content a').getAttribute('href'), 'https://app.mem-island.com/');
      assert.ok(text().includes('Welcome to Mem-Island') && text().includes('{{mcp}}'));
      const subject = [...dom.window.document.querySelectorAll('input')].find((i) => i.value === 'Welcome to Mem-Island');
      await page.step(() => {
        const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set;
        setter.call(subject, 'Hi {{code}}');
        subject.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
      });
      await until('This email has no {{code}}');
      await page.step(() => [...dom.window.document.querySelectorAll('.mantine-Tabs-tab')].find((t) => t.textContent === 'Sent').click());
      await until('E_RECIPIENT_SUPPRESSED');
      // The console's audit (MI-42), and the console locked behind Cloudflare Access until unlocked.
      await go('#demo/console/audit');
      await until('PUT /api/admin/service');
      assert.ok(text().includes('203.0.113.9'));
      fake.accessLocked = true;
      await go('#demo/console/workspaces');
      await go('#demo/tasks');
      await go('#demo/console');
      await until('Unlock the console');
      assert.equal([...dom.window.document.querySelectorAll('a')].find((a) => a.textContent.includes('Unlock the console')).getAttribute('href'), '/access/console');
      fake.accessLocked = false;
      assert.ok(dom.window.document.querySelector('[aria-label="Console"]'), 'the sidebar leads the operator to it');
    }
    page.legacy.cloud.session = null;
    await page.step(() => Object.assign(page.legacy.state, { signedOut: true }));
    await until('Forgot your password?');
    // With GitHub too: GitHub, then back to this page.
    await until('Continue with GitHub');
    await page.step(() => [...dom.window.document.querySelectorAll('button')].find((b) => b.textContent === 'Continue with GitHub').click());
    await until(() => sent.some(([m, path, b]) => m === 'POST' && path === '/auth/sign-in/social' && b.provider === 'github' && b.callbackURL.startsWith('http')), 'GitHub asked');
    await page.step(() => (page.legacy.state.auth.view = 'signup'));
    await until('Create account');
    // The sign-up form says how an account gets in (MI-76): by invitation, the admin lets it in;
    await until('The admin approves new accounts');
    // with sign-up open, a workspace of its own on its trial, and what comes after it.
    fake.signup = 'open';
    try {
      await page.step(() => Object.assign(page.legacy.state, { signedOut: false }));
      await page.step(() => Object.assign(page.legacy.state, { signedOut: true }));
      await until('a workspace of its own on a 15-day trial, with no card asked');
      const shown = dom.window.document.body.textContent;
      assert.ok(shown.includes('read only until you choose a plan') && shown.includes('Someone who shared a project with this address'));
      assert.ok(!shown.includes('The admin approves'), 'no approval where sign-up is open');
      // Signed in and not yet verified, with sign-up open: the code, and no word of the admin.
      const claims = page.legacy.cloud.claims;
      try {
        page.legacy.cloud.claims = { email: 'new@mem-island.test', emailVerified: false };
        await page.step(() => (page.legacy.state.auth.view = 'pending'));
        await until('Enter the code sent to new@mem-island.test.');
        assert.ok(!dom.window.document.body.textContent.includes('the admin'), 'no word of the admin');
      } finally {
        page.legacy.cloud.claims = claims;
        await page.step(() => (page.legacy.state.auth.view = 'signup'));
      }
    } finally {
      delete fake.signup;
    }
    assert.deepEqual(page.errors, []);
  });

  test('after a deploy: a part whose chunk is gone says a new version is out, any other error says so too, and the banner offers Refresh (MI-161)', async () => {
    const { version } = page;
    const banner = () => dom.window.document.querySelector('.kb-new-version');
    try {
      // The same build as the page's: nothing to say.
      fake.build = '';
      await page.step(() => version.checkVersion({ force: true }));
      assert.equal(banner(), null);
      // A newer build is out: the banner above the page, with Refresh, before anything fails.
      fake.build = 'newer';
      await page.step(() => version.checkVersion({ force: true }));
      await until(() => banner(), 'the new-version banner');
      assert.match(banner().textContent, /A new version of Mem-Island is out/);
      assert.ok([...banner().querySelectorAll('button')].some((b) => b.textContent.includes('Refresh')));
      await page.step(() => version.resetVersion());
      assert.equal(banner(), null);

      // A view whose import fails, as a browser says it after a deploy: the notice in its place, and the banner.
      const gone = new TypeError('Failed to fetch dynamically imported module: https://app.mem-island.com/assets/AdrsView-Old1.js');
      assert.ok(version.isChunkError(gone));
      assert.ok(version.isChunkError(new TypeError('Importing a module script failed.')));
      assert.ok(version.isChunkError(new Error('error loading dynamically imported module')));
      assert.ok(!version.isChunkError(new TypeError('x is undefined')));
      const chunk = await page.drawBroken(gone);
      assert.match(chunk.text(), /A new version of Mem-Island is out/);
      assert.match(chunk.text(), /Refresh/);
      await page.step(() => {});
      await until(() => banner(), 'the banner after a chunk failed');
      await chunk.remove();
      await page.step(() => version.resetVersion());

      // Any other error: a notice with Refresh, never a blank page, and no banner.
      const other = await page.drawBroken(new TypeError('x is undefined'));
      assert.match(other.text(), /Something went wrong/);
      assert.match(other.text(), /Refresh/);
      assert.equal(banner(), null);
      await other.remove();
      // In a part of a page, a line of its own.
      const small = await page.drawBroken(gone, { compact: true });
      assert.match(small.text(), /comes with its new version/);
      await small.remove();
    } finally {
      delete fake.build;
      await page.step(() => version.resetVersion());
    }
    assert.deepEqual(page.errors, []);
  });
});
