// The board's rules for card files (core/board.mjs), and bin/env.mjs: what is left on this
// machine once the board lives in the cloud.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createCipheriv, pbkdf2Sync, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { decryptEnv, dotenv } from '../bin/env.mjs';
import { AGENTS_START, agentsBlock, agentsFile, agentsHash, agentsLines } from '../core/agents.mjs';
import {
  addRepeat,
  TIERS,
  countTokens,
  withinTier,
  BRIEF,
  briefProblems,
  CURRENT_STATE,
  adrProgress,
  agentAccessForFile,
  criteriaInput,
  criteriaText,
  agentAccessInput,
  entityFieldsInput,
  entityFileName,
  entityLinksInput,
  entityName,
  parseEntity,
  serializeEntity,
  findingStatus,
  findingsCardBody,
  normalizeProject,
  parseAdr,
  parseCard,
  parseCriteria,
  parseRepeat,
  parseReview,
  skillInput,
  MEMORY,
  memoryForFile,
  memoryInput,
  RELATED,
  relatedForFile,
  relatedInput,
  RELEASE_NOTES,
  releaseName,
  releaseNotesForFile,
  releaseNotesInput,
  releasePattern,
  repeatInput,
  repeatText,
  reviewInput,
  reviewState,
  serializeAdr,
  serializeCard,
  overlapsOf,
  mentionsIn,
  pathsOverlap,
  scopeInput,
} from '../core/board.mjs';
import { migrationFiles } from '../bin/migrate.mjs';
import { SKILL_TEMPLATES } from '../core/skills.mjs';
import { parseSkillMd, referenceName, skillMd } from '../core/skillmd.mjs';

describe('who on a card (ADR-4)', () => {
  test('a comment mentions a member by @ and their email or name, the longest name meant (MI-73)', () => {
    const members = [
      { id: 'a', name: 'Ann', email: 'ann@x.test' },
      { id: 'b', name: 'Ann Lee', email: 'lee@x.test' },
      { id: 'c', name: 'Μανώλης', email: 'm@x.test' },
    ];
    assert.deepEqual(mentionsIn('Can you look, @ann?', members), ['a'], 'whatever its case');
    assert.deepEqual(mentionsIn('@Ann Lee, and @ann@x.test too', members), ['b', 'a']);
    assert.deepEqual(mentionsIn('(@μανώλης)', members), ['c'], 'in any language');
    assert.deepEqual(mentionsIn('@ANN@X.TEST.', members), ['a'], 'an address at the end of a sentence');
    assert.deepEqual(mentionsIn('@anna, me@ann, @ann@x.test.org, @Lee, no one', members), [], 'none in a longer word, an address or a name of no member');
  });

  test('a card file keeps whom it waits on by email, in Waiting alone (MI-72)', () => {
    const text = serializeCard({ title: 'Ask', status: 'waiting', waitingOn: { name: 'Ann', email: 'ann@x.test' }, body: '' });
    assert.match(text, /^waitingOn: ann@x\.test$/m);
    assert.deepEqual(parseCard('DB-1', text, ['todo', 'waiting']).waitingOn, { name: 'ann@x.test', email: 'ann@x.test' });
    assert.doesNotMatch(serializeCard({ title: 'Ask', status: 'todo', waitingOn: { email: 'ann@x.test' }, body: '' }), /waitingOn/);
    assert.equal(parseCard('DB-1', '---\ntitle: Ask\nstatus: todo\nwaitingOn: ann@x.test\n---\n', ['todo', 'waiting']).waitingOn, undefined);
  });
});

describe('what a card touches (MI-110)', () => {
  test('paths and globs overlap when they may name the same file', () => {
    assert.ok(pathsOverlap('web/Sidebar.jsx', 'web/Sidebar.jsx'));
    assert.ok(pathsOverlap('web', 'web/Sidebar.jsx'), 'a folder holds its files');
    assert.ok(pathsOverlap('web/', 'web/Sidebar.jsx'));
    assert.ok(!pathsOverlap('web/Side', 'web/Sidebar.jsx'), 'a start of a name is not its folder');
    assert.ok(pathsOverlap('cloud/migrations/**', 'cloud/migrations/061_card_scope.sql'));
    assert.ok(pathsOverlap('web/*.jsx', 'web/**'));
    assert.ok(!pathsOverlap('cloud/**', 'web/App.jsx'));
    assert.ok(!pathsOverlap('web/*.css', 'cloud/x.css'));
  });

  test('a card overlaps the live cards that touch its paths or name its entities', () => {
    const live = { key: 'AE-1', title: 'One', status: 'doing', scope: ['web/**'], entities: [{ id: 'e1', name: 'Card' }], claim: { holder: 's1', branch: 'ae-1' } };
    const idle = { key: 'AE-2', title: 'Two', status: 'todo', scope: ['web/App.jsx'] };
    const card = { key: 'AE-3', title: 'Three', status: 'todo', scope: ['web/App.jsx'], entities: [{ id: 'e1', name: 'Card' }] };
    assert.deepEqual(overlapsOf(card, [live, idle, card]), [{ key: 'AE-1', title: 'One', holder: 's1', branch: 'ae-1', paths: ['web/**'], entities: ['Card'] }]);
    assert.deepEqual(overlapsOf({ key: 'AE-4', scope: ['cloud/x.mjs'] }, [live]), [], 'neither paths nor entities');
    assert.deepEqual(scopeInput([' ./web/App.jsx ', 'web/App.jsx', 'cloud/**']), ['web/App.jsx', 'cloud/**'], 'trimmed, once each');
    assert.throws(() => scopeInput(['a,b']), /invalid_scope/);
    assert.throws(() => scopeInput(Array.from({ length: 31 }, (_, i) => `f${i}`)), /invalid_scope/);
  });
});

describe('card files', () => {
  test('round-trip header and body', () => {
    const card = {
      title: 'Point the domain: with a colon',
      status: 'waiting',
      tag: 'setup',
      group: 'Product name and domains',
      order: 1500.5,
      created: '2026-10-14',
      started: '2026-10-15',
      updated: '2026-10-14T10:00:00.000Z',
      done: '',
      due: '2026-10-30',
      repeat: { every: 2, unit: 'week' },
      follows: 'AE-7',
      criteria: [
        { text: 'The export rounds once', done: true },
        { text: 'A test says so', done: false },
      ],
      scope: ['web/Sidebar.jsx', 'cloud/migrations/**'],
      body: '- one\n  - two\n\n`code`',
    };
    const text = serializeCard(card);
    assert.match(text, /^scope: web\/Sidebar\.jsx, cloud\/migrations\/\*\*\n/m);
    assert.match(text, /^due: 2026-10-30\nrepeat: every 2 weeks\nfollows: AE-7\ncriteria: "- \[x\] The export rounds once\\n- \[ \] A test says so"\n/m);
    assert.match(text, /^---\ntitle: Point the domain: with a colon\n/);
    assert.doesNotMatch(text, /^done:/m);
    assert.match(text, /^created: 2026-10-14\nstarted: 2026-10-15\n/m);
    assert.deepEqual(parseCard('AE-1', text), { key: 'AE-1', ...card, extra: {}, problems: [] });
  });

  test('quotes a title that starts with a quote', () => {
    const text = serializeCard({ title: '"Secure" first', status: 'todo', order: 1, body: '' });
    assert.match(text, /^title: "\\"Secure\\" first"$/m);
    assert.equal(parseCard('AE-2', text).title, '"Secure" first');
  });

  test('tolerates hand edits and lists what it could not read', () => {
    const card = parseCard('AE-3', '---\r\ntitle: Hand made\r\nstatus: someday\r\n---\r\nBody\r\n');
    assert.equal(card.title, 'Hand made');
    assert.equal(card.status, 'todo');
    assert.equal(card.body, 'Body');
    assert.deepEqual(card.problems, ['Unknown status "someday": use proposed, todo, doing, waiting or done. Shown in To do.']);

    const bare = parseCard('AE-4', 'Just text');
    assert.equal(bare.title, 'AE-4');
    assert.equal(bare.body, 'Just text');
    assert.deepEqual(bare.problems, ['No header: the file has to start with a --- header (see the README).']);
  });

  test('names each kind of header mistake', () => {
    const text = [
      '---',
      'status: todo',
      'stauts: done',
      'just words',
      'tag: Set-up',
      'order: soon',
      'created: 14/10/2026',
      'done: 2026-10-14',
      'updated: yesterday',
      'group: "unclosed',
      'status: waiting',
      '---',
      'Body',
    ].join('\n');
    const card = parseCard('AE-5', text);
    assert.equal(card.status, 'waiting');
    assert.equal(card.tag, '');
    assert.equal(card.order, 0);
    assert.deepEqual(card.extra, { stauts: 'done' });
    assert.deepEqual(card.problems, [
      'Unknown field "stauts": kept, but the board does not use it.',
      'Header line 4 cannot be read: write it as name: value.',
      'The value of "group" starts with a quote but does not end as quoted text.',
      '"status" appears twice; the last one counts.',
      'No title.',
      '"Set-up" is not a tag id: use lowercase letters, digits and dashes.',
      'Order "soon" is not a number.',
      'Created "14/10/2026" is not a day (YYYY-MM-DD).',
      'It has a done day but is not in Done.',
      'Updated "yesterday" is not a date and time.',
    ]);
  });

  test('takes the statuses of the project it is in', () => {
    const text = '---\ntitle: Call the registrar\nstatus: no-code\n---\n';
    const card = parseCard('AE-7', text, ['todo', 'doing', 'no-code', 'waiting', 'done']);
    assert.equal(card.status, 'no-code');
    assert.deepEqual(card.problems, []);
    const elsewhere = parseCard('AE-7', text);
    assert.equal(elsewhere.status, 'todo');
    assert.deepEqual(elsewhere.problems, ['Unknown status "no-code": use proposed, todo, doing, waiting or done. Shown in To do.']);
  });

  test('keeps unknown fields when it writes a card again', () => {
    const card = parseCard('AE-6', '---\ntitle: T\nstatus: todo\ndue: 2026-11-01\n---\n');
    const text = serializeCard({ ...card, status: 'doing' });
    assert.match(text, /^status: doing$/m);
    assert.match(text, /^due: 2026-11-01$/m);
  });
});

/** A top-level function or one-line const of the page's web/legacy.js, read as text. */
function pageCode(source, name) {
  const start = source.search(new RegExp(`^(?:(?:async )?function ${name}\\(|const ${name} = )`, 'm'));
  assert.notEqual(start, -1, `web/legacy.js has no ${name}`);
  const end = source.startsWith('const', start) ? source.indexOf(';\n', start) + 2 : source.indexOf('\n}\n', start) + 3;
  return source.slice(start, end);
}

describe('due days and repeats', () => {
  test('a repeat is read in words, and its next day computed', () => {
    assert.deepEqual(parseRepeat('every 90 days'), { every: 90, unit: 'day' });
    assert.deepEqual(parseRepeat('Every week'), { every: 1, unit: 'week' });
    assert.equal(parseRepeat('every 0 days'), null);
    assert.equal(parseRepeat('fortnightly'), null);
    assert.equal(repeatText({ every: 1, unit: 'month' }), 'every month');
    assert.equal(addRepeat('2026-11-25', { every: 90, unit: 'day' }), '2027-02-23');
    assert.equal(addRepeat('2026-01-31', { every: 1, unit: 'month' }), '2026-02-28', 'a month later, or the month’s last day');
    assert.equal(addRepeat('2026-12-28', { every: 1, unit: 'week' }), '2027-01-04');
    assert.deepEqual(repeatInput({ every: 3, unit: 'month' }), { every: 3, unit: 'month' });
    assert.equal(repeatInput(null), null);
    for (const bad of [{ every: 0, unit: 'day' }, { every: 2, unit: 'year' }, 'soon', 5]) assert.throws(() => repeatInput(bad), /invalid_repeat/);
  });

  test('a card file with a bad due day or repeat says so', () => {
    const card = parseCard('AE-3', '---\ntitle: X\nstatus: todo\ndue: soon\nrepeat: often\nfollows: nope\n---\n');
    assert.deepEqual([card.due, card.repeat, card.follows], ['', null, '']);
    assert.equal(card.problems.length, 3);
  });
});

describe('release notes: by dates, named as a project writes them', () => {
  test('a pattern names a month or a day, text in [ ] as it is', () => {
    const named = (pattern) => releaseName('2026-08-08', pattern);
    assert.deepEqual(['YY.MM', 'YYYY-MM', 'MM/YY', 'MMM YYYY', '[v ]YY.MM', 'D MMM YYYY', 'YY.M.D'].map(named), ['26.08', '2026-08', '08/26', 'Aug 2026', 'v 26.08', '8 Aug 2026', '26.8.8']);
    assert.ok(releasePattern('[Month ]MM YY', 'month'));
    assert.ok(!releasePattern('YY', 'month') && !releasePattern('YY.MM', 'day') && !releasePattern('[YY.MM]', 'month'), 'a year and a month, and a day for a day');
    assert.deepEqual(normalizeProject('x', { name: 'X', prefix: 'X' }).releaseNotes, RELEASE_NOTES);
    const bad = normalizeProject('x', { name: 'X', prefix: 'X', releaseNotes: { by: 'day', day: 'YY' } });
    assert.deepEqual([bad.releaseNotes, bad.problems.length], [{ ...RELEASE_NOTES, by: 'day' }, 1]);
    assert.deepEqual(releaseNotesInput({ month: ' MMM YYYY ' }), { ...RELEASE_NOTES, month: 'MMM YYYY' });
    assert.throws(() => releaseNotesInput({ by: 'week' }), /invalid_release_notes/);
    assert.throws(() => releaseNotesInput({ day: 'YY.MM' }), /invalid_release_name/);
    assert.deepEqual(releaseNotesForFile({ ...RELEASE_NOTES, day: 'D MMM YYYY' }), { day: 'D MMM YYYY' }, 'only what is not the default');
  });
});

describe('Current state is the present only (ADR-28, MI-153)', () => {
  test('the page’s starting text is within its limits, and an addition over them is told by how much', () => {
    assert.deepEqual(briefProblems(CURRENT_STATE.body), []);
    const lines = (n) => Array.from({ length: n }, (_, i) => `- MI-${i + 1}: in progress`).join('\n');
    assert.deepEqual(briefProblems(`## Now\n${lines(BRIEF.sectionLines)}\n\n## Next\n${lines(2)}\n\n## Waiting on\n`), []);
    const over = briefProblems(`## Now\n${lines(BRIEF.sectionLines + 3)}\n`);
    assert.deepEqual(over, [`Now has ${BRIEF.sectionLines + 3} lines, 3 over its ${BRIEF.sectionLines}.`]);
    assert.match(briefProblems('## Now\n\n## Done\n- MI-1: shipped').join(' '), /"Done" is not one of Now, Next, Waiting on/);
    const long = `## Now\n- ${'a long line of words '.repeat(300)}\n`;
    assert.match(briefProblems(long).join(' '), /Now is \d+ tokens, \d+ over its 1200/);
    const log = Array.from({ length: 4 }, (_, i) => `## Waiting on\n- ${'x'.repeat(4_000)}${i}\n`).join('\n');
    assert.match(briefProblems(log).join(' '), /It is \d+ tokens, \d+ over its limit of 4000/);
  });
});

describe('the memory in tiers, counted in tokens (ADR-28)', () => {
  test('a token is an estimate of the board’s own, the same for every language', () => {
    assert.equal(countTokens(''), 0);
    assert.equal(countTokens('abcd'), 1, 'four ASCII characters');
    assert.equal(countTokens('ε'.repeat(5)), 3, 'five Greek letters: 3 of 5 tenths');
    assert.equal(countTokens('日'.repeat(4)), 4);
    assert.ok(countTokens('Η μνήμη είναι σε επίπεδα') > countTokens('The memory is in tiers') / 2, 'Greek costs more than its characters suggest');
  });

  test('a tier takes the items that fit its limit, in order, and counts the rest', () => {
    const items = ['aaaa', 'bbbbbbbb', 'cccc', 'dddd'];
    const got = withinTier(items, 3, countTokens);
    assert.deepEqual([got.kept, got.more, got.tokens], [['aaaa', 'bbbbbbbb'], 2, 3], 'the first that does not fit ends it: nothing after goes past it');
    assert.deepEqual(withinTier([], 10, countTokens), { kept: [], more: 0, tokens: 0 });
    assert.deepEqual(Object.keys(TIERS), ['brief', 'decisions', 'entities', 'documents', 'skills']);
  });
});

describe('the memory: in its owners’ order, within their budget', () => {
  test('by name and 8,000 tokens of core unless the project says otherwise; a change is checked', () => {
    const DOC = '3f2b8c1a-9d4e-4f6a-8b7c-1e2d3c4b5a69';
    assert.deepEqual(normalizeProject('x', { name: 'X', prefix: 'X' }).memory, { order: [], budget: 8_000 });
    assert.deepEqual(normalizeProject('x', { name: 'X', prefix: 'X', memory: { order: ['Where things are', 'ADR-2'], budget: 50_000 } }).memory, {
      order: ['Where things are', 'ADR-2'],
      budget: 50_000,
    });
    const bad = normalizeProject('x', { name: 'X', prefix: 'X', memory: { order: 'ADR-2', budget: 5 } });
    assert.deepEqual([bad.memory, bad.problems.length], [MEMORY, 2], 'an order that is not a list, a budget out of bounds: the defaults');
    assert.deepEqual(memoryInput({ order: [DOC.toUpperCase(), 'ADR-2', DOC] }), { order: [DOC, 'ADR-2'], budget: 8_000 }, 'an id once, in lower case');
    assert.deepEqual(memoryInput({ budget: 100_000 }, { order: ['ADR-1'], budget: 8_000 }), { order: ['ADR-1'], budget: 100_000 });
    for (const wrong of [null, [], { budget: 999 }, { budget: 100_001 }, { budget: 50_000.5 }, { order: ['Where things are'] }, { order: 'ADR-1' }, { size: 1 }]) {
      assert.throws(() => memoryInput(wrong), /invalid_memory/);
    }
    assert.deepEqual(memoryForFile({ order: [], budget: 8_000 }), {}, 'only what is not the default');
    assert.deepEqual(memoryForFile({ order: ['ADR-1'], budget: 8_000 }), { order: ['ADR-1'] });
  });
});

describe('related: a project asks Jev once its owners turn it on', () => {
  test('off, at 0.5, unless the project says otherwise; a change is checked', () => {
    assert.deepEqual(normalizeProject('x', { name: 'X', prefix: 'X' }).related, { on: false, threshold: 0.5 });
    assert.deepEqual(normalizeProject('x', { name: 'X', prefix: 'X', related: { on: true, threshold: 0.7 } }).related, { on: true, threshold: 0.7 });
    const bad = normalizeProject('x', { name: 'X', prefix: 'X', related: { on: 'yes', threshold: 2 } });
    assert.deepEqual([bad.related, bad.problems.length], [RELATED, 1], 'only true turns it on; a threshold out of bounds is the default');
    assert.deepEqual(relatedInput({ on: true }), { on: true, threshold: 0.5 });
    assert.deepEqual(relatedInput({ threshold: 0.333 }, { on: true, threshold: 0.5 }), { on: true, threshold: 0.33 });
    for (const wrong of [null, [], { on: 1 }, { threshold: 0.99 }, { threshold: '0.5' }, { model: 'x' }]) assert.throws(() => relatedInput(wrong), /invalid_related/);
    assert.deepEqual(relatedForFile({ on: true, threshold: 0.5 }), { on: true }, 'only what is not the default');
    assert.deepEqual(relatedForFile(RELATED), {});
  });

  test("the board's file is the repository's part: the board's rules are the server's, said once", () => {
    const project = { id: 'aegis', prefix: 'AE' };
    assert.equal(agentsFile({ ...project, related: { on: true } }), agentsFile(project), 'Related is in the server’s instructions');
    assert.match(agentsFile(project), /come with the `mem-island` MCP server, in its instructions\.\n/);
    assert.doesNotMatch(agentsFile(project), /playbook/i, 'no playbook tool (MI-169)');
    assert.match(agentsFile(project), /the memory, the entities \(the project's concepts, and what must hold of each\), and notes, plans/, 'entities are on the board too (MI-85)');
  });

  test("the board's text carries a fingerprint that changes with it, and only with it", () => {
    const project = { id: 'aegis', prefix: 'AE' };
    const hash = agentsHash(project);
    assert.match(hash, /^[0-9a-f]{8}$/);
    assert.equal(AGENTS_START.exec(agentsBlock(project))[2], hash, 'in the marker of the AGENTS.md lines');
    assert.ok(agentsFile(project).startsWith(`<!-- mem-island v12 ${hash}: `), 'and in the first line of the file');
    for (const same of [{ ...project, agentAccess: { tasks: true } }, { ...project, related: { on: true } }, { ...project, agentAccess: { reviews: false, files: false } }]) {
      assert.equal(agentsHash(same), hash, 'settings that change no line change nothing');
    }
    for (const other of [{ ...project, agentAccess: { tasks: false } }, { ...project, prefix: 'AG' }, { id: 'notes', prefix: 'AE' }]) {
      assert.notEqual(agentsHash(other), hash);
    }
  });
});

describe('what done means for a card', () => {
  test('criteria are lines to tick, read from a card file and checked from the API', () => {
    assert.deepEqual(parseCriteria('- [x] One\n- [ ] Two\nnot a line\n- [X] Three'), [
      { text: 'One', done: true },
      { text: 'Two', done: false },
      { text: 'Three', done: true },
    ]);
    assert.equal(criteriaText([{ text: 'One', done: true }, { text: 'Two', done: false }]), '- [x] One\n- [ ] Two');
    assert.deepEqual(criteriaInput([{ text: '  Tests   pass ' }, { text: 'Docs', done: true, via: 'mcp' }]), [
      { text: 'Tests pass', done: false },
      { text: 'Docs', done: true },
    ], 'who ticked one is the store’s to say');
    for (const bad of [null, [{}], [{ text: '' }], [{ text: 'x', done: 'yes' }], Array.from({ length: 31 }, () => ({ text: 'x' }))]) {
      assert.throws(() => criteriaInput(bad), /invalid_criteria/);
    }
    assert.match(parseCard('AE-3', '---\ntitle: X\nstatus: todo\ncriteria: nothing to tick\n---\n').problems[0], /Criteria cannot be read/);
  });
});

describe('what a project lets its agents read', () => {
  test('every part is open to agents unless project.json keeps it', () => {
    const all = { tasks: true, decisions: true, reviews: true, files: true, memory: true, skills: true, entities: true };
    assert.deepEqual(normalizeProject('x', { name: 'X', prefix: 'X' }).agentAccess, all);
    assert.equal(normalizeProject('x', { name: 'X', prefix: 'X', agentAccess: { playbooks: false } }).agentAccess.skills, true, 'playbooks is no part (MI-169)');
    const some = normalizeProject('x', { name: 'X', prefix: 'X', agentAccess: { reviews: false, decisions: true, later: false } });
    assert.deepEqual([some.agentAccess, some.problems], [{ ...all, reviews: false }, []], 'one it does not know is left alone');
    const bad = normalizeProject('x', { name: 'X', prefix: 'X', agentAccess: ['reviews'] });
    assert.deepEqual(bad.agentAccess, all);
    assert.match(bad.problems[0], /"agentAccess" in project.json is not an object/);
    assert.deepEqual(agentAccessForFile({ ...all, reviews: false }), { reviews: false }, 'the file names only the parts kept');
    assert.deepEqual(agentAccessInput({ tasks: false }, { ...all, reviews: false }), { tasks: false, decisions: true, reviews: false, files: true, memory: true, skills: true, entities: true });
    for (const input of [null, [], { wiki: false }, { tasks: 'off' }, { playbooks: false }]) assert.throws(() => agentAccessInput(input), /invalid_agent_access/);
  });

  test('the board’s file says what the repository keeps and what goes to the board, and names cards only where agents read them', () => {
    const open = agentsFile({ id: 'aegis', prefix: 'AE' });
    assert.match(open, /^- On Mem-Island: the work \(cards\), the decisions \(ADRs\), the code reviews, the memory/m);
    assert.match(open, /^- In this repository: what changes with the code/m);
    assert.match(open, /^- A secret .* goes to neither/m);
    assert.match(open, /^- Name the card in every commit message and pull request title \(`AE-12`\)/m);
    for (const tool of ['claim_card', 'propose_adr', 'create_review', 'get_document']) assert.ok(!open.includes(tool), `${tool}: the server’s instructions say it`);
    const notes = agentsFile({ id: 'notes', prefix: 'NT', agentAccess: { tasks: false } });
    assert.ok(!notes.includes('NT-12'), 'no card to name where agents do not read the tasks');
    // The AGENTS.md lines: where the project is, the file to read, and what holds even without the board.
    const lines = agentsLines({ id: 'aegis', prefix: 'AE' });
    assert.match(lines, /^## Mem-Island\n\n.*project `aegis` \(cards like `AE-12`\).*Read `\.memisland\/AGENTS\.md` before you start/);
    assert.match(lines, /\n@\.memisland\/AGENTS\.md\n/, 'Claude Code imports the file from a line of its own');
    assert.match(lines, /no PLAN\.md[\s\S]*If you cannot reach Mem-Island, say so and stop/);
  });
});

describe('skills and their templates', () => {
  test('a skill is on unless it says not, carries documents by their ids, and Mem-Island’s templates are skills that stand', () => {
    const base = { name: 'Deep-Review', description: 'How it is reviewed', extends: 'review', body: '## Steps' };
    assert.deepEqual(skillInput(base), { name: 'deep-review', description: 'How it is reviewed', extends: 'review', body: '## Steps', enabled: true, files: [] });
    assert.deepEqual(skillInput({ enabled: false }, { partial: true }), { enabled: false });
    assert.deepEqual(skillInput({ body: 'x' }, { partial: true }), { body: 'x' }, 'a change leaves it as it was');
    assert.throws(() => skillInput({ ...base, enabled: 'no' }), /invalid_enabled/);
    const doc = '0946D8C0-0476-4AD2-89C4-108DE3DD113D';
    assert.deepEqual(skillInput({ files: [doc] }, { partial: true }), { files: [doc.toLowerCase()] });
    for (const files of ['x', ['not-an-id'], [doc, doc.toLowerCase()], Array.from({ length: 21 }, () => crypto.randomUUID())]) {
      assert.throws(() => skillInput({ files }, { partial: true }), /invalid_skill_files/);
    }
    assert.ok(SKILL_TEMPLATES.length >= 4);
    const names = SKILL_TEMPLATES.map((t) => t.name);
    assert.equal(new Set(names).size, names.length, 'each name once');
    for (const t of SKILL_TEMPLATES) {
      assert.deepEqual(skillInput(t), { ...t, enabled: true, files: [] }, t.name);
      assert.ok(t.description && t.body.length > 200, `${t.name} says what it is for, and its steps`);
    }
  });
});

describe('a skill as a SKILL.md (MI-115)', () => {
  test('read in: its name and description above its steps; what a skill does not take is named', () => {
    const read = parseSkillMd(
      '---\nname: PDF-Tools\ndescription: >\n  Extract text and tables\n  from PDFs.\nlicense: Apache-2.0\nallowed-tools: Read Bash\nmetadata:\n  author: someone\n  version: "1.0"\n---\n# PDF\n\n- Run `scripts/extract.py`.\n',
    );
    assert.deepEqual(read, {
      name: 'pdf-tools',
      description: 'Extract text and tables from PDFs.',
      body: '# PDF\n\n- Run `scripts/extract.py`.',
      references: [],
      dropped: ['license', 'allowed-tools', 'metadata'],
    });
    assert.equal(parseSkillMd('---\nname: "quoted: yes"\ndescription: \'it\'\'s\'\n---\nx').description, "it's");
    assert.equal(parseSkillMd('# No frontmatter'), null);
  });

  test('written out and read back: the same name, description and steps; its documents by their paths', () => {
    const skill = { name: 'ship', description: 'When a release goes out: tag, notes, announce', body: '- Tag it.\n- Write the notes.' };
    const files = [{ name: 'Deploy notes', path: `references/${referenceName('Deploy notes')}` }];
    const md = skillMd(skill, files);
    assert.match(md, /^---\nname: ship\ndescription: "When a release goes out: tag, notes, announce"\n---\n\n- Tag it\.\n- Write the notes\.\n\n## Documents\n\nRead these when the steps need them:\n\n- \[Deploy notes\]\(references\/Deploy%20notes\.md\)\n$/);
    const back = parseSkillMd(md);
    assert.deepEqual([back.name, back.description, back.body, back.references, back.dropped], [skill.name, skill.description, skill.body, ['references/Deploy notes.md'], []]);
    assert.deepEqual(parseSkillMd(skillMd({ ...skill, description: 'true' })).description, 'true', 'a value YAML would read otherwise is quoted');
    assert.equal(referenceName('a/b: c?'), 'a-b- c-.md');
  });
});

describe('ADR files and progress', () => {
  test('round-trip an ADR, and read a hand-written one leniently', () => {
    const adr = {
      title: 'Keep the vault in Postgres',
      status: 'accepted',
      gist: 'The vault is one table in Postgres.',
      supersedes: 1,
      cards: ['AE-3', 'AE-5'],
      noCards: false,
      inMemory: true,
      reason: '',
      decided: '2026-10-20T10:00:00.000Z',
      decidedBy: 'owner@example.com',
      created: '2026-10-19T10:00:00.000Z',
      updated: '2026-10-20T10:00:00.000Z',
      deleted: '',
      body: '## Context\n\nOne table.',
    };
    const text = serializeAdr(adr);
    assert.match(text, /^gist: The vault is one table in Postgres\.$/m, 'the rule it states');
    assert.match(text, /^supersedes: ADR-1$/m);
    assert.match(text, /^cards: AE-3 AE-5$/m);
    assert.match(text, /^in-memory: true$/m, 'kept always in memory');
    const back = parseAdr(2, text);
    assert.deepEqual(back.problems, []);
    assert.deepEqual({ ...back, number: undefined, problems: undefined }, { ...adr, number: undefined, problems: undefined });
    const odd = parseAdr(4, '---\ntitle: X\nstatus: maybe\ncards: AE-1, nope\nsupersedes: 2\ncolour: red\n---\n');
    assert.equal(odd.status, 'proposed');
    assert.deepEqual(odd.cards, ['AE-1']);
    assert.equal(odd.supersedes, null);
    assert.equal(odd.problems.length, 4, odd.problems.join(' | '));
  });

  test('an accepted ADR is carried out by all its live cards, or by the owner’s word that it needs none', () => {
    const cards = [{ status: 'done' }, { status: 'doing' }, { status: 'todo', deleted: true }];
    assert.deepEqual(adrProgress({ status: 'accepted' }, cards), { progress: { done: 1, total: 2, deleted: 1 }, state: 'in-progress', implemented: false });
    assert.equal(adrProgress({ status: 'accepted' }, cards.slice(0, 1)).state, 'implemented');
    assert.equal(adrProgress({ status: 'accepted' }, []).state, 'needs-cards');
    assert.equal(adrProgress({ status: 'accepted', noCards: true }, []).state, 'implemented');
    assert.equal(adrProgress({ status: 'proposed' }, cards.slice(0, 1)).implemented, false, 'a proposed one is never carried out');
    assert.equal(adrProgress({ status: 'superseded' }, []).state, 'superseded');
  });
});

describe('code reviews in the common format', () => {
  const base = { title: 'Review', commit: 'ABCDEF1', harness: 'codex', model: 'm' };

  test('reads what any harness sends, and refuses what cannot stand', () => {
    const review = reviewInput({
      ...base,
      repo: 'https://github.com/Acme/Aegis.git',
      pr: '7',
      findings: [
        { severity: 'P0', title: 'Crash', scenario: 'An empty body.', file: 'a.ts', line: 3, endLine: 5 },
        { severity: 'Low', title: '  A   typo  ', body: 'line\r\nnext' },
      ],
    });
    assert.deepEqual([review.repo, review.pr, review.commit], ['acme/aegis', 7, 'abcdef1']);
    assert.deepEqual(review.findings.map((f) => [f.number, f.severity, f.title]), [
      [1, 'critical', 'Crash'],
      [2, 'low', 'A typo'],
    ]);
    assert.equal(review.findings[1].body, 'line\nnext');
    const refused = (change) => {
      try {
        reviewInput({ ...base, ...change });
      } catch (err) {
        return [err.code, err.details ?? null];
      }
      return null;
    };
    assert.deepEqual(refused({ findings: [{ severity: 'high', title: 'x' }] }), ['scenario_required', { finding: 1 }]);
    assert.deepEqual(refused({ findings: [{ severity: 'low', title: 'x' }, { severity: 'P9', title: 'y' }] }), ['invalid_finding', { finding: 2, field: 'severity' }]);
    assert.deepEqual(refused({ findings: [{ severity: 'low', title: 'x', line: 9, endLine: 3 }] }), ['invalid_finding', { finding: 1, field: 'endLine' }]);
    assert.deepEqual(refused({ commit: 'HEAD' }), ['invalid_commit', null]);
    assert.deepEqual(refused({ repo: 'not a repo' }), ['invalid_repo', null]);
    assert.deepEqual(refused({ model: ' ' }), ['invalid_model', null]);
  });

  test('a finding stands as its card goes, and a review as its findings', () => {
    assert.equal(findingStatus({ state: 'untriaged' }), 'untriaged');
    assert.equal(findingStatus({ state: 'accepted', cardStatus: 'doing' }), 'open');
    assert.equal(findingStatus({ state: 'accepted', cardStatus: 'done' }), 'resolved');
    assert.equal(findingStatus({ state: 'accepted', cardStatus: 'done', cardDeleted: true }), 'orphaned');
    assert.equal(reviewState(['untriaged', 'resolved']).state, 'triage');
    assert.equal(reviewState(['orphaned', 'rejected']).state, 'open');
    assert.deepEqual(reviewState([]), { counts: { untriaged: 0, open: 0, resolved: 0, rejected: 0, orphaned: 0, total: 0 }, state: 'closed' });
  });

  test('the card made of findings says where they come from', () => {
    const body = findingsCardBody({ number: 7, title: 'Upload', commit: 'abcdef1234' }, [
      { number: 2, severity: 'high', file: 'a.ts', line: 3, endLine: 5, title: 'Cut', body: 'Late check.', scenario: '6 MB.' },
      { number: 4, severity: 'low', file: '', line: null, endLine: null, title: 'Name', body: '', scenario: '' },
    ]);
    assert.match(body, /^From CR-7 \(#2, #4\): Upload, at abcdef1\n/);
    assert.match(body, /### #2 · high · `a\.ts:3-5`\n\nCut\n\nLate check\.\n\n\*\*Fails when:\*\* 6 MB\./);
    assert.match(body, /### #4 · low\n\nName$/);
  });

  test('reads a review file back, a triage that cannot stand as untriaged', () => {
    const { review, problems } = parseReview(
      3,
      JSON.stringify({ ...base, cards: ['AE-1', 'x'], findings: [{ severity: 'low', title: 'x', state: 'accepted' }, { severity: 'low', title: 'y', state: 'rejected', reason: 'No.' }] }),
    );
    assert.deepEqual(review.cards, ['AE-1']);
    assert.deepEqual(review.findings.map((f) => f.state), ['untriaged', 'rejected']);
    assert.equal(problems.length, 1);
    assert.equal(parseReview(4, '{').review, null);
    assert.equal(parseReview(5, JSON.stringify({ title: 'x' })).review, null);
  });
});

describe('entities: a project’s concepts, as the board takes them and the export keeps them (ADR-7, MI-84)', () => {
  const partner = '11111111-1111-4111-8111-111111111111';
  const branch = '22222222-2222-4222-8222-222222222222';
  const entity = {
    id: partner,
    name: 'Trading partner / Συναλλασσόμενος',
    kind: 'Entity',
    line: 'Whom the companies trade with',
    created: '2026-11-21T10:00:00.000Z',
    updated: '2026-11-21T11:00:00.000Z',
    body: '\nShared by every company.\n\n---\n\nA rule under a line.\n',
    fields: [
      { id: '33333333-3333-4333-8333-333333333333', name: 'Geographic position', text: 'Every one has it.' },
      { id: '44444444-4444-4444-8444-444444444444', name: 'Mobile', text: 'Private individuals have one:\nat least one.\u2028And "quoted".' },
    ],
    links: [{ id: '55555555-5555-4555-8555-555555555555', to: branch, toName: 'Branch', label: 'has many', note: 'Each belongs to one partner.' }],
  };

  test('a name, a kind, a line, fields and links: one line each, a field’s and a link’s name once', () => {
    assert.equal(entityName('  Trading \n partner '), 'Trading partner', 'one line');
    for (const bad of ['', '   ', 7, null, 'x'.repeat(121), 'a\u0001b']) assert.throws(() => entityName(bad), { code: 'invalid_entity_name' });
    assert.deepEqual(entityFieldsInput([{ name: ' Mobile ', text: ' One.\r\nTwo. ' }, { id: partner.toUpperCase(), name: 'VAT' }]), [
      { name: 'Mobile', text: 'One.\nTwo.' },
      { id: partner, name: 'VAT', text: '' },
    ]);
    assert.throws(() => entityFieldsInput([{ name: 'Mobile' }, { name: 'mobile' }]), { code: 'field_exists' });
    assert.throws(() => entityFieldsInput([{ name: 'a', id: 'x' }]), { code: 'invalid_fields' });
    assert.throws(() => entityFieldsInput([{ name: 'a', text: 'x'.repeat(2001) }]), { code: 'invalid_field' });
    assert.throws(() => entityFieldsInput('Mobile'), { code: 'invalid_fields' });
    assert.deepEqual(entityLinksInput([{ to: branch.toUpperCase(), label: ' has  many ' }]), [{ to: branch, label: 'has many', note: '' }]);
    assert.throws(() => entityLinksInput([{ to: branch, label: 'Has many' }, { to: branch, label: 'has many' }]), { code: 'link_exists' });
    assert.throws(() => entityLinksInput([{ to: 'Branch' }]), { code: 'invalid_links' });
  });

  test('the export’s file reads back as it was: its text whole, its fields and links in their order', () => {
    const file = serializeEntity(entity);
    assert.match(file, /^---\nid: 11111111-1111-4111-8111-111111111111\nname: Trading partner \/ Συναλλασσόμενος\nkind: Entity\n/);
    const { entity: back, problems } = parseEntity(file);
    assert.deepEqual(problems, []);
    assert.deepEqual(back, { ...entity, links: [{ id: entity.links[0].id, to: branch, label: 'has many', note: 'Each belongs to one partner.' }] });
    // Bare: a name alone, and one that a header would not take as it is.
    assert.deepEqual(parseEntity(serializeEntity({ id: partner, name: '"Quoted" thing', body: '' })).entity, {
      id: partner,
      name: '"Quoted" thing',
      kind: '',
      line: '',
      created: '',
      updated: '',
      body: '',
      fields: [],
      links: [],
    });
    // What it cannot keep is left out, and said.
    const odd = parseEntity('---\nname: Thing\nfields: [{"name":"a"},{"name":"A"},{"name":""}]\nlinks: [{"to":"Branch"}]\n---\n\nText.');
    assert.deepEqual([odd.entity.id, odd.entity.fields.map((f) => f.name), odd.entity.links, odd.entity.body], [null, ['a'], [], 'Text.']);
    assert.equal(odd.problems.length, 3);
    assert.equal(parseEntity('Just text.').entity, null);
    assert.equal(parseEntity('---\nkind: Entity\n---\n').entity, null, 'no name');
    assert.match(parseEntity('---\nname: Thing\nfields: {oops\n---\n').problems[0], /fields cannot be read/);
  });

  test('its file’s name is one every system takes, each once whatever its case', () => {
    const taken = new Set();
    assert.equal(entityFileName('Trading partner / Συναλλασσόμενος', taken), 'Trading partner - Συναλλασσόμενος');
    assert.equal(entityFileName('trading partner : συναλλασσόμενος', taken), 'trading partner - συναλλασσόμενος (2)');
    assert.equal(entityFileName('...', taken), 'entity');
  });
});

describe('migrations (bin/migrate.mjs)', () => {
  test('no two migrations share a number (MI-167)', async () => {
    const files = await migrationFiles();
    assert.ok(files.length > 70);
    assert.equal(new Set(files.map((f) => f.version)).size, files.length);
  });

  test('two with the same number are refused, both named', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'migrations-'));
    try {
      for (const name of ['071_a.sql', '072_notified_own.sql', '072_session_cursors.sql', 'README.md']) await writeFile(path.join(dir, name), 'select 1;');
      await assert.rejects(migrationFiles(dir), /numbered 072: 072_notified_own\.sql and 072_session_cursors\.sql/);
      await rm(path.join(dir, '072_session_cursors.sql'));
      assert.deepEqual((await migrationFiles(dir)).map((f) => f.version), [71, 72]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('environment variables outside the board (bin/env.mjs)', () => {
  const script = fileURLToPath(new URL('../bin/env.mjs', import.meta.url));
  const passphrase = 'καλή μέρα σε όλους';
  const vars = [
    { name: 'PLAIN', value: 'abc-123/x.y@z' },
    { name: 'SPACED', value: 'two words and $HOME' },
    { name: 'QUOTES', value: `it's "quoted" \\ and\r\non two lines` },
    { name: 'GREEK', value: 'Καλημέρα' },
    { name: 'EMPTY', value: '' },
  ];
  const lists = [
    { name: 'Production', vars: [{ name: 'A', value: '1' }] },
    { name: 'Στάδιο δοκιμών', vars: [{ name: 'B', value: '2' }] },
  ];
  let dir;
  let page;

  /** env.json as the page saves it, encrypted here with node:crypto. */
  function encrypt(lists, phrase, version = 2) {
    const salt = randomBytes(16);
    const passphraseKey = pbkdf2Sync(phrase.normalize('NFC'), salt, 1000, 32, 'sha256');
    const seal = (key, plain) => {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      return Buffer.concat([iv, cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
    };
    // Version 2 encrypts with a data key, kept encrypted with the passphrase's key.
    const dataKey = version === 2 ? randomBytes(32) : passphraseKey;
    const data = seal(dataKey, JSON.stringify({ lists, notes: [{ title: 'n', body: 'b' }], files: [] }));
    return {
      version,
      cipher: 'AES-256-GCM',
      kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: 1000, salt: salt.toString('base64') },
      ...(version === 2 ? { key: seal(passphraseKey, dataKey).toString('base64') } : {}),
      iv: data.subarray(0, 12).toString('base64'),
      data: data.subarray(12).toString('base64'),
      updated: '2026-10-15T12:00:00.000Z',
    };
  }

  /** Runs bin/env.mjs on the test's data, with the passphrase in MEM_ISLAND_ENV_PASSPHRASE unless it is null. */
  async function cli(args, phrase = passphrase, options = {}) {
    const env = { ...process.env, MEM_ISLAND_DATA: dir, MEM_ISLAND_ENV_PASSPHRASE: phrase ?? '' };
    const child = spawn(process.execPath, [script, ...args], { env, ...options });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (chunk) => (stdout += chunk));
    child.stderr.setEncoding('utf8').on('data', (chunk) => (stderr += chunk));
    const [code] = await once(child, 'close');
    return { code, stdout, stderr };
  }

  before(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'mem-island-env-'));
    await mkdir(path.join(dir, 'vault'));
    await writeFile(path.join(dir, 'vault', 'env.json'), JSON.stringify(encrypt([{ name: 'Production', vars }], passphrase)));
    await mkdir(path.join(dir, 'two'));
    await writeFile(path.join(dir, 'two', 'env.json'), JSON.stringify(encrypt(lists, passphrase)));
    await mkdir(path.join(dir, 'none'));
    await writeFile(path.join(dir, 'none', 'env.json'), JSON.stringify(encrypt([], passphrase)));
    await mkdir(path.join(dir, 'bare'));
    // A Windows checkout has CRLF line ends.
    const source = (await readFile(new URL('../web/legacy.js', import.meta.url), 'utf8')).replace(/\r\n/g, '\n');
    const names = ['toBase64', 'fromBase64', 'deriveEnvKey', 'sealBytes', 'encryptEnv', 'closingQuote', 'parseDotenv', 'dotenvValue', 'dotenv'];
    page = new Function(`${names.map((name) => pageCode(source, name)).join('\n')}\nreturn { ${names.join(', ')} };`)();
  });
  after(() => rm(dir, { recursive: true, force: true }));

  test('decrypts what the page encrypts, with its passphrase only', async () => {
    const kdf = { name: 'PBKDF2', hash: 'SHA-256', iterations: 1000, salt: randomBytes(16).toString('base64') };
    const dataKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
    const env = await page.encryptEnv({ lists, notes: [], files: [] }, dataKey, await page.deriveEnvKey(passphrase, kdf), kdf);
    assert.equal(env.version, 2);
    assert.deepEqual(decryptEnv(env, passphrase), lists);
    // The page normalizes the passphrase, so an accent typed as two characters is the same one.
    assert.deepEqual(decryptEnv(env, passphrase.normalize('NFD')), lists);
    assert.equal(decryptEnv(env, 'καλή μέρα σε όλους!'), null);
    assert.deepEqual(decryptEnv(encrypt(lists, passphrase), passphrase), lists);
    // A vault saved before the data key came in is still read.
    assert.deepEqual(decryptEnv(encrypt(lists, passphrase, 1), passphrase), lists);
  });

  test('writes .env as the page does, and the page reads it back', () => {
    assert.equal(dotenv(vars), page.dotenv(vars));
    assert.equal(dotenv(vars).split('\n')[0], 'PLAIN=abc-123/x.y@z');
    assert.deepEqual(page.parseDotenv(dotenv(vars)), vars);
  });

  test('prints, writes and runs with the variables', async () => {
    assert.deepEqual(await cli(['vault']), { code: 0, stdout: dotenv(vars), stderr: '' });

    const file = path.join(dir, 'written.env');
    await writeFile(file, 'old', { mode: 0o644 });
    assert.equal((await cli(['vault', '-o', file])).code, 0);
    assert.equal(await readFile(file, 'utf8'), dotenv(vars));
    if (process.platform !== 'win32') assert.equal((await stat(file)).mode & 0o777, 0o600);

    const json = await cli(['vault', '--json']);
    assert.match(json.stdout, /^[\x20-\x7e]*\n$/);
    assert.deepEqual(JSON.parse(json.stdout), Object.fromEntries(vars.map((v) => [v.name, v.value])));

    const show = 'const e = process.env; console.log(JSON.stringify([e.GREEK, e.QUOTES, e.MEM_ISLAND_ENV_PASSPHRASE ?? null])); process.exit(3)';
    const ran = await cli(['vault', '--', process.execPath, '-e', show]);
    assert.equal(ran.code, 3);
    assert.deepEqual(JSON.parse(ran.stdout), ['Καλημέρα', vars[2].value, null]);
  });

  test('picks a list by its name when there are several', async () => {
    assert.deepEqual(await cli(['two', '--list', 'Στάδιο δοκιμών']), { code: 0, stdout: 'B=2\n', stderr: '' });
    assert.equal((await cli(['two', '-l', 'production'])).stdout, 'A=1\n');
    const ran = await cli(['two', '--list', 'Production', '--', process.execPath, '-e', 'console.log(process.env.A, process.env.B)']);
    assert.equal(ran.stdout, '1 undefined\n');

    const both = await cli(['two']);
    assert.equal(both.code, 2);
    assert.equal(both.stdout, '');
    assert.match(both.stderr, /two has 2 lists: Production, Στάδιο δοκιμών\. Choose one with --list <name>\./);
    const missing = await cli(['two', '--list', 'Staging']);
    assert.equal(missing.code, 1);
    assert.match(missing.stderr, /two has no list called "Staging"\. Its lists: Production, Στάδιο δοκιμών\./);
    assert.match((await cli(['none'])).stderr, /none has no lists of variables yet/);
  });

  test('reads the vault from the cloud board with MEM_ISLAND_URL and MEM_ISLAND_TOKEN, or their names of before', async () => {
    const env = encrypt([{ name: 'Production', vars }], passphrase);
    const server = http.createServer((req, res) => {
      const ok = req.url === '/api/projects/vault/env' && req.headers.authorization === 'Bearer mi_test';
      res.writeHead(ok ? 200 : 401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(ok ? { env } : { error: 'unauthorized' }));
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${server.address().port}`;
    try {
      const read = await cli(['vault'], passphrase, { env: { ...process.env, MEM_ISLAND_URL: url, MEM_ISLAND_TOKEN: 'mi_test', MEM_ISLAND_ENV_PASSPHRASE: passphrase } });
      assert.deepEqual(read, { code: 0, stdout: dotenv(vars), stderr: '' });
      const refused = await cli(['vault'], passphrase, { env: { ...process.env, MEM_ISLAND_URL: url, MEM_ISLAND_TOKEN: 'mi_other', MEM_ISLAND_ENV_PASSPHRASE: passphrase } });
      assert.equal(refused.code, 1);
      assert.match(refused.stderr, /not a token of this board/);
    } finally {
      server.close();
    }
  });

  test('says what is wrong and exits with an error', async () => {
    const wrong = await cli(['vault'], 'not the passphrase');
    assert.equal(wrong.code, 1);
    assert.equal(wrong.stdout, '');
    assert.match(wrong.stderr, /That is not the passphrase these variables were saved with/);

    assert.match((await cli(['nowhere'])).stderr, /There is no project "nowhere"/);
    assert.match((await cli(['../vault'])).stderr, /There is no project/);
    const bare = await cli(['bare']);
    assert.equal(bare.code, 1);
    assert.match(bare.stderr, /bare has no environment variables yet/);
    for (const args of [[], ['vault', '--'], ['vault', '-o'], ['vault', 'extra'], ['vault', '--list'], ['vault', '--list', 'x', 'extra']]) {
      const usage = await cli(args);
      assert.equal(usage.code, 2, args.join(' '));
      assert.match(usage.stderr, /^Usage: bin\/env <project>/);
    }

    // Without MEM_ISLAND_ENV_PASSPHRASE it asks on the terminal, and here there is none.
    const alone = await cli(['vault'], null, { detached: process.platform !== 'win32' });
    assert.equal(alone.code, 1);
    assert.match(alone.stderr, /no terminal to ask for the passphrase on: set MEM_ISLAND_ENV_PASSPHRASE/);
  });
});
