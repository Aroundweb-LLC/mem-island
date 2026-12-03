// The hooks for Claude Code (hooks/claude-code/), MI-92: node --test test/hooks.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { HOOKS, antigravityCommand, claudeCommand, codexCommand, cursorCommand, hooksDigest, shippedHooks } from '../core/hooks.mjs';
import { boardOf, decide, readOf, stateFile } from '../hooks/claude-code/claude-hooks.mjs';

const SCRIPT = fileURLToPath(new URL('../hooks/claude-code/claude-hooks.mjs', import.meta.url));
const tool = (name) => ({ tool_name: name });

test('the gate refuses a change until the memory is read, naming the tool', () => {
  const { out } = decide('gate', tool('Edit'), {});
  assert.equal(out.hookSpecificOutput.permissionDecision, 'deny');
  assert.match(out.hookSpecificOutput.permissionDecisionReason, /get_project/);
  assert.match(out.hookSpecificOutput.permissionDecisionReason, /mem-island MCP server/);
  let { state } = decide('board', tool('mcp__mem-island__get_project'), {});
  assert.equal(state.read, true);
  assert.equal(decide('gate', tool('Write'), state).out, null, 'after it, edits pass');
});

test('only the board’s get_project counts as reading the memory', () => {
  for (const name of ['mcp__mem-island__get_card', 'mcp__other__get_project', 'get_project', 'Read']) {
    assert.ok(!decide('board', tool(name), {}).state.read, name);
  }
});

test('after a compaction the memory is to be read again, and the session is told so', () => {
  const { out, state } = decide('forget', { source: 'compact' }, { read: true, changed: true });
  assert.equal(state.read, false);
  assert.equal(state.changed, true, 'what the session did stays');
  assert.match(out.hookSpecificOutput.additionalContext, /get_project/);
  assert.equal(decide('gate', tool('Edit'), state).out.hookSpecificOutput.permissionDecision, 'deny');
});

test('the reminder comes once, and only after changes with no write to the board', () => {
  assert.equal(decide('stop', {}, {}).out, null, 'nothing changed');
  assert.equal(decide('stop', {}, { changed: true, wrote: true }).out, null, 'the board was written to');
  const first = decide('stop', {}, { changed: true });
  assert.equal(first.out.decision, 'block');
  assert.match(first.out.reason, /just stop/);
  assert.equal(decide('stop', {}, first.state).out, null, 'not twice');
  assert.equal(decide('stop', { stop_hook_active: true }, { changed: true }).out, null, 'never while a stop hook continues it');
});

test('reads, claims and releases are not writes to the board; the rest are', () => {
  for (const name of ['get_card', 'get_board', 'list_documents', 'list_reviews', 'search', 'related', 'agents_md', 'release_notes', 'claim_card']) {
    assert.ok(!decide('board', tool(`mcp__mem-island__${name}`), {}).state.wrote, name);
  }
  for (const name of ['add_comment', 'update_card', 'check_criteria', 'create_card', 'update_document', 'set_entity_field', 'link_entities', 'edit_adr_category', 'create_review']) {
    assert.ok(decide('board', tool(`mcp__mem-island__${name}`), {}).state.wrote, name);
  }
});

test('a session’s file is named by a digest of its id', () => {
  const file = stateFile('../../etc/passwd', '/x');
  assert.match(file, /^[\\/]x[\\/][0-9a-f]{32}\.json$/);
});

/** A repository on the board, as init leaves it: the board's file, and AGENTS.md naming the project. */
function repository(project = 'aegis') {
  const dir = mkdtempSync(join(tmpdir(), 'mih-repo-'));
  mkdirSync(join(dir, '.memisland'));
  writeFileSync(join(dir, '.memisland', 'AGENTS.md'), '# Mem-Island\n');
  writeFileSync(join(dir, 'AGENTS.md'), `<!-- mem-island:start v12 00000000 -->\n\n## Mem-Island\n\nThis repository's work and memory are on Mem-Island, project \`${project}\` (cards like \`AE-12\`), through the \`mem-island\` MCP server.\n`);
  return dir;
}

const run = (mode, input, env = {}) =>
  spawnSync(process.execPath, [SCRIPT, mode], {
    input: JSON.stringify(input),
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: env.CLAUDE_PROJECT_DIR ?? repository(), TMPDIR: env.TMPDIR, TEMP: env.TMPDIR, TMP: env.TMPDIR, ...env },
  });

test('as Claude Code runs it: JSON in on stdin, the answer on stdout, the state kept between calls', () => {
  const TMPDIR = mkdtempSync(join(tmpdir(), 'mih-'));
  const session = `s-${Date.now()}`;
  const denied = run('gate', { session_id: session, tool_name: 'Edit' }, { TMPDIR });
  assert.equal(denied.status, 0);
  assert.equal(JSON.parse(denied.stdout).hookSpecificOutput.permissionDecision, 'deny');
  assert.equal(run('board', { session_id: session, tool_name: 'mcp__mem-island__get_project', tool_input: { project: 'aegis' } }, { TMPDIR }).stdout, '');
  assert.equal(run('gate', { session_id: session, tool_name: 'Edit' }, { TMPDIR }).stdout, '', 'it passes now');
  assert.equal(run('gate', { session_id: `${session}-other`, tool_name: 'Edit' }, { TMPDIR }).stdout === '', false, 'another session has not read it');
  assert.deepEqual(JSON.parse(readFileSync(stateFile(session, join(TMPDIR, 'mem-island-hooks')), 'utf8')), { read: true });
});

test('off the board they decide nothing, as a plugin’s hooks run in every project (MI-130)', () => {
  const TMPDIR = mkdtempSync(join(tmpdir(), 'mih-'));
  const elsewhere = mkdtempSync(join(tmpdir(), 'mih-elsewhere-'));
  for (const [mode, input] of [['gate', { tool_name: 'Edit' }], ['changed', { tool_name: 'Edit' }], ['forget', { source: 'compact' }], ['stop', {}]]) {
    const out = run(mode, { session_id: `off-${mode}`, ...input }, { TMPDIR, CLAUDE_PROJECT_DIR: elsewhere });
    assert.equal(out.status, 0);
    assert.equal(out.stdout, '', mode);
  }
  assert.equal(boardOf(elsewhere), null);
  const repo = repository('aegis');
  mkdirSync(join(repo, 'web', 'deep'), { recursive: true });
  assert.deepEqual(boardOf(join(repo, 'web', 'deep')), { root: repo, project: 'aegis' }, 'found from a folder below the root');
  const nameless = mkdtempSync(join(tmpdir(), 'mih-nameless-'));
  mkdirSync(join(nameless, '.memisland'));
  writeFileSync(join(nameless, '.memisland', 'AGENTS.md'), '# Mem-Island\n');
  assert.deepEqual(boardOf(nameless), { root: nameless, project: null }, 'on the board, its project unnamed');
});

test('where the repository has its own copy, another (the plugin’s) leaves the deciding to it', () => {
  const TMPDIR = mkdtempSync(join(tmpdir(), 'mih-'));
  const repo = repository();
  copyFileSync(SCRIPT, join(repo, '.memisland', 'claude-hooks.mjs'));
  assert.equal(run('gate', { session_id: 'twice', tool_name: 'Edit' }, { TMPDIR, CLAUDE_PROJECT_DIR: repo }).stdout, '', 'this copy steps aside');
  const own = spawnSync(process.execPath, [join(repo, '.memisland', 'claude-hooks.mjs'), 'gate'], {
    input: JSON.stringify({ session_id: 'twice', tool_name: 'Edit' }),
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: repo, TMPDIR, TEMP: TMPDIR, TMP: TMPDIR },
  });
  assert.equal(JSON.parse(own.stdout).hookSpecificOutput.permissionDecision, 'deny', 'the repository’s own decides');
});

test('only a get_project of the repository’s project that answered opens the gate (MI-130)', () => {
  const call = (input, response) => ({ tool_name: 'mcp__mem-island__get_project', tool_input: input, ...(response === undefined ? {} : { tool_response: response }), project: 'aegis' });
  assert.equal(decide('board', call({ project: 'aegis' }), {}).state.read, true, 'by its argument');
  assert.equal(decide('board', call({ project: 'main/aegis' }), {}).state.read, true, 'with its workspace');
  assert.ok(!decide('board', call({ project: 'other' }), {}).state.read, 'another project does not open this one');
  assert.ok(!decide('board', call({ project: 'xaegis' }), {}).state.read);
  assert.equal(decide('board', call({ project: 'x' }, [{ type: 'text', text: '{"id":"aegis","name":"Aegis"}' }]), {}).state.read, true, 'its answer names it');
  assert.ok(!decide('board', call({ project: 'aegis' }, [{ type: 'text', text: '{"id":"other"}' }]), {}).state.read, 'its answer wins');
  assert.ok(!decide('board', call({ project: 'aegis' }, { content: [{ type: 'text', text: 'Refused: not_found' }], isError: true }), {}).state.read, 'a call that failed');
  assert.ok(!decide('board', call({ project: 'aegis' }, 'Error: unauthorized'), {}).state.read);
  assert.equal(decide('board', call({ project: 'aegis' }, 'Output too large, saved to a file'), {}).state.read, true, 'a cut answer: its argument says');
  const saved = 'Error: result (76,225 characters) exceeds maximum allowed tokens. Output has been saved to /home/x/.claude/projects/p/tool-results/mcp-mem-island-get_project-1.txt.\nFormat: JSON with schema: {id: string, …}';
  assert.equal(decide('board', call({ project: 'aegis' }, saved), {}).state.read, true, 'an answer Claude Code saved to a file, as it gives it to the hook');
  assert.ok(!decide('board', call({ project: 'other' }, saved), {}).state.read, 'saved, of another project');
  assert.equal(readOf({ tool_input: { project: 'anything' } }, null), true, 'with no project named, any that answered');
  const gate = decide('gate', { tool_name: 'Edit', project: 'aegis' }, {}).out.hookSpecificOutput.permissionDecisionReason;
  assert.match(gate, /the project `aegis`/);
});

test('the board’s tools count under the plugin’s name too (ADR-26)', () => {
  const plugin = (tool) => ({ tool_name: `mcp__plugin_mem-island_mem-island__${tool}`, tool_input: { project: 'aegis' }, project: 'aegis' });
  assert.equal(decide('board', plugin('get_project'), {}).state.read, true);
  assert.equal(decide('board', plugin('add_comment'), {}).state.wrote, true);
  assert.ok(!decide('board', plugin('get_card'), {}).state.wrote);
  assert.ok(!decide('board', { tool_name: 'mcp__plugin_other_mem-island__get_project', project: 'aegis' }, {}).state.read, 'another plugin');
  const stamped = decide('stamp', { tool_name: 'mcp__plugin_mem-island_mem-island__get_card', tool_input: { agent: { harness: 'claude-code' } }, machine: { id: 'x', name: '', os: 'linux' } }, {});
  assert.equal(stamped.out.hookSpecificOutput.updatedInput.agent.os, 'linux');
  for (const event of ['PreToolUse', 'PostToolUse']) {
    const matcher = new RegExp(`^(?:${HOOKS['claude-code'].entries[event][1].matcher})$`);
    assert.ok(matcher.test('mcp__mem-island__get_project') && matcher.test('mcp__plugin_mem-island_mem-island__get_project'), event);
    assert.ok(!matcher.test('mcp__github__get_project'), event);
  }
});

test('MEM_ISLAND_HOOKS=off turns them off, and input that is not Claude Code’s decides nothing', () => {
  const TMPDIR = mkdtempSync(join(tmpdir(), 'mih-'));
  assert.equal(run('gate', { session_id: 'x', tool_name: 'Edit' }, { TMPDIR, MEM_ISLAND_HOOKS: 'off' }).stdout, '');
  const bad = spawnSync(process.execPath, [SCRIPT, 'gate'], { input: 'not json', encoding: 'utf8', env: { ...process.env, TMPDIR } });
  assert.equal(bad.status, 0);
  assert.equal(bad.stdout, '');
});

test('another harness that reads Claude Code’s settings gets no decision from them (Cursor, MI-124)', () => {
  const TMPDIR = mkdtempSync(join(tmpdir(), 'mih-'));
  const out = run('gate', { session_id: 'c', conversation_id: 'c', cursor_version: '2.0', tool_name: 'Write' }, { TMPDIR });
  assert.equal(out.status, 0);
  assert.equal(out.stdout, '');
});

test('core/hooks.mjs: its digest is the script’s and its entries’, so agentsHash changes with them', () => {
  for (const [harness, h] of Object.entries(HOOKS)) {
    const text = readFileSync(new URL(`../${h.source}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    const digest = createHash('sha256').update(`${text}\n${JSON.stringify(h.entries ?? h.profile)}`).digest('hex').slice(0, 8);
    assert.equal(h.digest, digest, `HOOKS['${harness}'].digest: set it to ${digest}`);
  }
});

test('the settings’ command runs the script from the project, in sh, Git Bash and PowerShell alike', () => {
  const project = repository();
  copyFileSync(SCRIPT, join(project, '.memisland', 'claude-hooks.mjs'));
  const TMPDIR = mkdtempSync(join(tmpdir(), 'mih-'));
  const shells =
    process.platform === 'win32'
      ? [['powershell.exe', ['-NoProfile', '-Command']], ['bash', ['-c']]]
      : [['sh', ['-c']]];
  for (const [shell, args] of shells) {
    if (spawnSync(shell, [...args, 'exit 0']).error) continue; // not installed here
    const env = { ...process.env, CLAUDE_PROJECT_DIR: project, TMPDIR, TEMP: TMPDIR, TMP: TMPDIR };
    const input = JSON.stringify({ session_id: `cmd-${shell}`, tool_name: 'Edit' });
    const gate = HOOKS['claude-code'].entries.PreToolUse[0].hooks[0].command;
    const out = spawnSync(shell, [...args, gate], { input, encoding: 'utf8', env, cwd: tmpdir() });
    assert.equal(out.status, 0, `${shell}: ${out.stderr}`);
    assert.equal(JSON.parse(out.stdout).hookSpecificOutput.permissionDecision, 'deny', shell);
  }
  assert.equal(claudeCommand('gate').includes('$'), false, 'nothing a shell would expand');
});

// Codex's own (hooks/codex/, MI-123).
const CODEX = fileURLToPath(new URL('../hooks/codex/codex-hooks.mjs', import.meta.url));

test('Codex: the gate refuses until get_project, apply_patch counts as a change, and Stop always answers JSON', async () => {
  const codex = await import('../hooks/codex/codex-hooks.mjs');
  assert.equal(codex.decide('gate', tool('apply_patch'), {}).out.hookSpecificOutput.permissionDecision, 'deny');
  const read = codex.decide('board', tool('mcp__mem-island__get_project'), {}).state;
  assert.equal(codex.decide('gate', tool('apply_patch'), read).out, null);
  assert.equal(codex.decide('stop', {}, { changed: true }).out.decision, 'block');
  const TMPDIR = mkdtempSync(join(tmpdir(), 'mih-'));
  const stop = spawnSync(process.execPath, [CODEX, 'stop'], { input: JSON.stringify({ session_id: 'x', turn_id: 't' }), encoding: 'utf8', env: { ...process.env, TMPDIR, TEMP: TMPDIR, TMP: TMPDIR } });
  assert.equal(stop.stdout, '{}', 'nothing to say is still JSON');
  assert.notEqual(codex.stateFile('x'), stateFile('x'), 'its state is its own');
});

test('Codex: the command finds the script from a folder below the repository’s root, in sh, Git Bash and PowerShell alike', () => {
  const project = mkdtempSync(join(tmpdir(), 'mih-codex-'));
  mkdirSync(join(project, '.memisland'));
  mkdirSync(join(project, 'src', 'deep'), { recursive: true });
  copyFileSync(CODEX, join(project, '.memisland', 'codex-hooks.mjs'));
  const TMPDIR = mkdtempSync(join(tmpdir(), 'mih-'));
  const shells = process.platform === 'win32' ? [['powershell.exe', ['-NoProfile', '-Command']], ['bash', ['-c']]] : [['sh', ['-c']]];
  for (const [shell, args] of shells) {
    if (spawnSync(shell, [...args, 'exit 0']).error) continue;
    const env = { ...process.env, TMPDIR, TEMP: TMPDIR, TMP: TMPDIR };
    const gate = HOOKS.codex.entries.PreToolUse[0].hooks[0].command;
    const out = spawnSync(shell, [...args, gate], { input: JSON.stringify({ session_id: `codex-${shell}`, tool_name: 'apply_patch' }), encoding: 'utf8', env, cwd: join(project, 'src', 'deep') });
    assert.equal(out.status, 0, `${shell}: ${out.stderr}`);
    assert.equal(JSON.parse(out.stdout).hookSpecificOutput.permissionDecision, 'deny', shell);
  }
  assert.equal(codexCommand('gate').includes('$'), false, 'nothing a shell would expand');
});

// The stamp (MI-120): the machine and the hooks, in each call's `agent`.
test('the stamp adds the machine and the hooks to a board call’s agent, and changes no permission', async () => {
  const { stamped, decide: claudeDecide, VERSION } = await import('../hooks/claude-code/claude-hooks.mjs');
  const machine = { id: '0e8f2a64-6a0d-4c6b-9f4e-2a6f1c1d2b3a', name: 'laptop', os: 'linux' };
  const one = stamped({ project: 'aegis', agent: { harness: 'claude-code', model: 'm', session: 's' } }, machine);
  assert.match(one.agent.machine, /^[0-9a-f]{16}$/);
  assert.equal(one.agent.machineName, 'laptop');
  assert.equal(one.agent.os, 'linux');
  assert.equal(one.agent.hooks, `claude-code ${VERSION}`);
  assert.equal(one.agent.session, 's', 'the rest of the agent stays');
  assert.notEqual(stamped({ project: 'other', agent: {} }, machine).agent.machine, one.agent.machine, 'another project sees another id');
  assert.equal(JSON.stringify(one).includes(machine.id), false, 'the id itself never leaves the machine');
  assert.equal(stamped({ project: 'aegis' }, machine), null, 'a call with no agent is left as it is');
  const out = claudeDecide('stamp', { tool_name: 'mcp__mem-island__get_project', tool_input: { project: 'aegis', agent: {} }, machine }, {}).out;
  assert.equal(out.hookSpecificOutput.hookEventName, 'PreToolUse');
  assert.equal('permissionDecision' in out.hookSpecificOutput, false, 'Claude Code asks for the call as before');
  assert.equal(claudeDecide('stamp', { tool_name: 'mcp__other__get_project', tool_input: { agent: {} }, machine }, {}).out, null);
});

test('the machine’s id is made once in the person’s home, and its name comes from them', async () => {
  const { machineOf } = await import('../hooks/claude-code/claude-hooks.mjs');
  const home = mkdtempSync(join(tmpdir(), 'mih-home-'));
  const file = join(home, '.memisland', 'machine.json');
  const first = machineOf(file);
  assert.match(first.id, /^[0-9a-f-]{36}$/);
  assert.equal(machineOf(file).id, first.id, 'the same each time');
  const before = process.env.MEM_ISLAND_MACHINE;
  process.env.MEM_ISLAND_MACHINE = 'desk';
  try {
    assert.equal(machineOf(file).name, 'desk');
  } finally {
    if (before === undefined) delete process.env.MEM_ISLAND_MACHINE;
    else process.env.MEM_ISLAND_MACHINE = before;
  }
});

/** The shells a harness may run a hook's command in, here: the ones installed. */
const shellsOf = (windows) =>
  (process.platform === 'win32' ? windows : [['sh', ['-c']]]).filter(([shell, args]) => !spawnSync(shell, [...args, 'exit 0']).error);
const tmpEnv = () => {
  const TMPDIR = mkdtempSync(join(tmpdir(), 'mih-'));
  return { ...process.env, TMPDIR, TEMP: TMPDIR, TMP: TMPDIR };
};

// Antigravity's own (hooks/antigravity/, MI-125), as tried in its CLI (agy 1.5.18).
const ANTIGRAVITY = fileURLToPath(new URL('../hooks/antigravity/antigravity-hooks.mjs', import.meta.url));
const agCall = (name, args = {}) => ({ conversationId: 'c', hookEventName: 'PostToolUse', toolCall: { name, args } });

test('Antigravity: the gate refuses a change of a file until get_project, and lets the rest pass', async () => {
  const ag = await import('../hooks/antigravity/antigravity-hooks.mjs');
  for (const name of ['write_file', 'edit_file', 'write_to_file', 'replace_file_content', 'multi_replace_file_content']) {
    const { out } = ag.decide('gate', agCall(name), {});
    assert.equal(out.decision, 'deny', name);
    assert.match(out.reason, /get_project[\s\S]*mem-island MCP server/);
  }
  assert.deepEqual(ag.decide('gate', agCall('read_file'), {}).out, { decision: 'allow' }, 'a read is not gated');
  assert.deepEqual(ag.decide('gate', agCall('edit_file'), { read: true }).out, { decision: 'allow' });
});

test('Antigravity: an MCP call is read by its server and tool, lazily or eagerly; a failed call counts for nothing', async () => {
  const ag = await import('../hooks/antigravity/antigravity-hooks.mjs');
  const lazy = (server, tool) => agCall('call_mcp_tool', { ServerName: server, ToolName: tool, Arguments: {} });
  assert.equal(ag.decide('after', lazy('mem-island', 'get_project'), {}).state.read, true);
  assert.equal(ag.decide('after', agCall('mcp_mem-island_get_project'), {}).state.read, true, 'eagerly');
  assert.equal(ag.decide('after', agCall('mcp_mem_island_get_project'), {}).state.read, true, 'with the hyphen as an underscore');
  assert.ok(!ag.decide('after', lazy('other', 'get_project'), {}).state.read, 'another server');
  assert.ok(!ag.decide('after', { ...lazy('mem-island', 'get_project'), error: 'unreachable' }, {}).state.read, 'a call that failed');
  assert.equal(ag.decide('after', lazy('mem-island', 'add_comment'), {}).state.wrote, true);
  assert.ok(!ag.decide('after', lazy('mem-island', 'get_card'), {}).state.wrote, 'a read is not a write');
  assert.equal(ag.decide('after', agCall('edit_file'), {}).state.changed, true);
  assert.ok(!ag.decide('after', { ...agCall('edit_file'), error: 'no such file' }, {}).state.changed);
});

test('Antigravity: the reminder comes once; a /compact the person types means the memory is read again', async () => {
  const ag = await import('../hooks/antigravity/antigravity-hooks.mjs');
  const stop = (more = {}) => ({ conversationId: 'c', hookEventName: 'Stop', lastUserInput: 'Fix it', ...more });
  assert.deepEqual(ag.decide('stop', stop(), {}).out, {}, 'nothing changed');
  assert.deepEqual(ag.decide('stop', stop(), { changed: true, wrote: true }).out, {});
  const first = ag.decide('stop', stop(), { changed: true });
  assert.equal(first.out.decision, 'continue');
  assert.match(first.out.reason, /just stop/);
  assert.deepEqual(ag.decide('stop', stop(), first.state).out, {}, 'not twice');
  assert.deepEqual(ag.decide('stop', stop({ continuationActive: true }), { changed: true }).out, {});
  const compacted = ag.decide('stop', stop({ lastUserInput: ' /compact ' }), { read: true, changed: true });
  assert.deepEqual([compacted.out, compacted.state.read, compacted.state.changed], [{}, false, true]);
  assert.equal(ag.decide('gate', agCall('edit_file'), compacted.state).out.decision, 'deny');
});

test('Antigravity: the command finds the script from .agents/, answers JSON, and decides nothing on what is not its own', () => {
  const project = mkdtempSync(join(tmpdir(), 'mih-agy-'));
  mkdirSync(join(project, '.memisland'));
  mkdirSync(join(project, '.agents'));
  copyFileSync(ANTIGRAVITY, join(project, '.memisland', 'antigravity-hooks.mjs'));
  const env = tmpEnv();
  // Antigravity passes a command to cmd.exe as it is written on Windows, and to sh elsewhere.
  const shells = shellsOf([['cmd.exe', ['/d', '/s', '/c']]]);
  assert.ok(shells.length > 0);
  const gate = HOOKS.antigravity.entries.PreToolUse[0].hooks[0].command;
  for (const [shell, args] of shells) {
    const run = (input, cwd = join(project, '.agents')) =>
      spawnSync(shell, [...args, gate], { input: JSON.stringify(input), encoding: 'utf8', env, cwd, windowsVerbatimArguments: shell === 'cmd.exe' });
    const out = run({ conversationId: `agy-${shell}`, hookEventName: 'PreToolUse', toolCall: { name: 'write_file', args: {} } });
    assert.equal(out.status, 0, `${shell}: ${out.stderr}`);
    assert.equal(JSON.parse(out.stdout).decision, 'deny', shell);
    const claude = run({ session_id: 's', tool_name: 'Write' });
    assert.deepEqual([claude.status, claude.stdout], [0, ''], 'Claude Code’s input decides nothing');
    const nowhere = run({ conversationId: 'x', hookEventName: 'PreToolUse', toolCall: { name: 'write_file' } }, tmpdir());
    assert.deepEqual([nowhere.status, nowhere.stdout], [0, ''], 'no script found: nothing decided, and exit 0 (Antigravity refuses on a failure)');
  }
  assert.equal(antigravityCommand('gate').includes('$'), false, 'nothing a shell would expand');
  assert.equal(/[%^]/.test(antigravityCommand('gate')), false, 'nothing cmd.exe would expand');
  const off = spawnSync(process.execPath, [ANTIGRAVITY, 'gate'], { input: JSON.stringify({ conversationId: 'o', hookEventName: 'PreToolUse', toolCall: { name: 'write_file' } }), encoding: 'utf8', env: { ...env, MEM_ISLAND_HOOKS: 'off' } });
  assert.equal(off.stdout, '', 'MEM_ISLAND_HOOKS=off');
});

// Cursor's own (hooks/cursor/, MI-124), from its documentation: not yet tried, so not written by init.
const CURSOR = fileURLToPath(new URL('../hooks/cursor/cursor-hooks.mjs', import.meta.url));
const cur = (more) => ({ conversation_id: 'c', cursor_version: '2.0', ...more });

test('Cursor: the gate tells the agent, the board is read by its server’s key, preCompact forgets, the reminder comes once', async () => {
  const c = await import('../hooks/cursor/cursor-hooks.mjs');
  const gate = c.decide('gate', cur({ hook_event_name: 'preToolUse', tool_name: 'Write' }), {}).out;
  assert.equal(gate.permission, 'deny');
  assert.match(gate.agent_message, /get_project[\s\S]*mem-island MCP server/);
  const mcp = (tool, more = {}) => cur({ hook_event_name: 'afterMCPExecution', mcp_server_name: 'mem-island', tool_name: tool, result_json: '{}', ...more });
  const read = c.decide('board', mcp('get_project'), {}).state;
  assert.equal(read.read, true);
  assert.deepEqual(c.decide('gate', cur({ tool_name: 'Write' }), read).out, { permission: 'allow' });
  assert.ok(!c.decide('board', mcp('get_project', { mcp_server_name: 'github' }), {}).state.read, 'another server');
  assert.ok(!c.decide('board', mcp('get_project', { result_json: '{"isError":true}' }), {}).state.read, 'a call that failed');
  assert.equal(c.decide('board', mcp('MCP:get_project'), {}).state.read, true);
  assert.equal(c.decide('board', mcp('add_comment'), {}).state.wrote, true);
  assert.equal(c.decide('forget', cur({ hook_event_name: 'preCompact', trigger: 'auto' }), read).state.read, false);
  const stop = (more = {}) => cur({ hook_event_name: 'stop', status: 'completed', loop_count: 0, ...more });
  const first = c.decide('stop', stop(), { changed: true });
  assert.match(first.out.followup_message, /just stop/);
  assert.deepEqual(c.decide('stop', stop(), first.state).out, {}, 'not twice');
  assert.deepEqual(c.decide('stop', stop({ loop_count: 1 }), { changed: true }).out, {});
  assert.deepEqual(c.decide('stop', stop({ status: 'aborted' }), { changed: true }).out, {});
  assert.equal(c.ours({ session_id: 's', tool_name: 'Write' }), false, 'Claude Code’s input is not Cursor’s');
  assert.notEqual(c.stateFile('x'), stateFile('x'), 'its state is its own');
});

test('Cursor: the command runs the script from CURSOR_PROJECT_DIR, in sh and PowerShell alike', () => {
  const project = mkdtempSync(join(tmpdir(), 'mih-cursor-'));
  mkdirSync(join(project, '.memisland'));
  copyFileSync(CURSOR, join(project, '.memisland', 'cursor-hooks.mjs'));
  const env = { ...tmpEnv(), CURSOR_PROJECT_DIR: project };
  const gate = HOOKS.cursor.entries.preToolUse[0].command;
  for (const [shell, args] of shellsOf([['powershell.exe', ['-NoProfile', '-Command']]])) {
    const out = spawnSync(shell, [...args, gate], { input: JSON.stringify(cur({ conversation_id: `cur-${shell}`, tool_name: 'Write' })), encoding: 'utf8', env, cwd: tmpdir() });
    assert.equal(out.status, 0, `${shell}: ${out.stderr}`);
    assert.equal(JSON.parse(out.stdout).permission, 'deny', shell);
  }
  assert.equal(cursorCommand('gate').includes('$'), false, 'nothing a shell would expand');
});

// The DeepSeek Harness's plugin (hooks/dsh/, MI-127), as tried in dsh 0.2.1-rc.3, native and PTC.
test('dsh: the plugin’s decisions: the gate, the read, the reread after a compaction, the reminder once', async () => {
  const d = await import('../hooks/dsh/dsh-plugin.mjs');
  assert.equal(d.decide('pre', { name: 'edit', arguments: {} }, {}).out.kind, 'deny');
  assert.match(d.decide('pre', { name: 'write', arguments: {} }, {}).out.reason, /get_project[\s\S]*mem-island MCP server/);
  assert.equal(d.decide('pre', { name: 'str_replace_editor', arguments: { command: 'view' } }, {}).out, null, 'a view only reads');
  assert.equal(d.decide('pre', { name: 'run_code', arguments: {} }, {}).out, null, 'PTC’s program: its own calls are gated');
  assert.equal(d.decide('pre', { name: 'bash', arguments: {} }, {}).out, null);
  const read = d.decide('result', { name: 'mcp__mem-island__get_project', isError: false }, {}).state;
  assert.equal(read.read, true);
  assert.ok(!d.decide('result', { name: 'mcp__mem-island__get_project', isError: true }, {}).state.read, 'a call that failed');
  assert.equal(d.decide('pre', { name: 'edit', arguments: {} }, read).out, null);
  assert.equal(d.decide('result', { name: 'mcp__mem-island__move_card' }, {}).state.wrote, true);
  assert.ok(!d.decide('result', { name: 'mcp__mem-island__search' }, {}).state.wrote);
  assert.equal(d.decide('result', { name: 'str_replace_editor', arguments: { command: 'insert' } }, {}).state.changed, true);
  const compacted = d.decide('compacted', {}, read);
  assert.deepEqual([compacted.state.read, /get_project/.test(compacted.out)], [false, true]);
  const first = d.decide('stopping', {}, { changed: true });
  assert.match(first.out, /just stop/);
  assert.equal(d.decide('stopping', {}, first.state).out, null, 'not twice');
  assert.equal(d.decide('stopping', {}, { changed: true, wrote: true }).out, null);
});

test('dsh: in dsh’s process, on the board alone; a subagent shares its parent’s read; MEM_ISLAND_HOOKS=off', async () => {
  const d = await import('../hooks/dsh/dsh-plugin.mjs');
  const board = mkdtempSync(join(tmpdir(), 'mih-dsh-'));
  mkdirSync(join(board, '.memisland'));
  writeFileSync(join(board, '.memisland', 'AGENTS.md'), '# Mem-Island\n');
  mkdirSync(join(board, 'src'));
  assert.equal(d.onBoard(join(board, 'src')), true);
  assert.equal(d.onBoard(mkdtempSync(join(tmpdir(), 'mih-off-'))), false);
  const plugin = () => {
    const on = {};
    d.apply({ on: (name, fn) => (on[name] = fn) });
    return on;
  };
  const on = plugin();
  const steered = [];
  const injected = [];
  const agentOf = (id, header) => ({ id, session: { id, header }, steer: (m) => steered.push(m), inject: (m) => injected.push(m) });
  const root = agentOf('s1', { cwd: join(board, 'src') });
  const sub = agentOf('s2', { cwd: board, origin: 'subagent', parentSession: 's1', delegationDepth: 1 });
  const allow = { kind: 'allow' };
  const pre = (agent, name) => on['tools/pre-execute']({ agent, name, arguments: {} }, async () => allow);
  assert.equal((await pre(root, 'edit')).kind, 'deny');
  assert.equal((await pre(sub, 'write')).kind, 'deny', 'a subagent too, before the memory is read');
  on['tools/result']({ agent: sub, name: 'mcp__mem-island__get_project' }, { isError: false });
  assert.equal(await pre(root, 'edit'), allow, 'its subagent read it for the session');
  on['tools/result']({ agent: root, name: 'edit', arguments: {} }, { isError: false });
  await on['agent/turn-stopping']({ agent: sub });
  assert.equal(steered.length, 0, 'a subagent is not reminded');
  await on['agent/turn-stopping']({ agent: root });
  await on['agent/turn-stopping']({ agent: root });
  assert.equal(steered.length, 1, 'the reminder, once');
  assert.deepEqual([steered[0].role, steered[0].source.kind, typeof steered[0].id], ['user', 'mem-island', 'string']);
  assert.match(steered[0].content[0].text, /wrote nothing to the board/);
  on['session/event'](root.session, { type: 'compaction/end', data: { error: 'failed' } });
  assert.equal(injected.length, 0, 'a compaction that failed changes nothing');
  on['session/event'](root.session, { type: 'compaction/end', data: {} });
  assert.equal(injected.length, 1);
  assert.match(injected[0].content[0].text, /compacted/);
  assert.equal((await pre(root, 'edit')).kind, 'deny', 'after a compaction, the memory is read again first');
  const outside = agentOf('s3', { cwd: mkdtempSync(join(tmpdir(), 'mih-off-')) });
  assert.equal(await pre(outside, 'edit'), allow, 'outside a repository on the board it decides nothing');
  const before = process.env.MEM_ISLAND_HOOKS;
  process.env.MEM_ISLAND_HOOKS = 'off';
  try {
    assert.deepEqual(plugin(), {}, 'nothing listened to');
  } finally {
    if (before === undefined) delete process.env.MEM_ISLAND_HOOKS;
    else process.env.MEM_ISLAND_HOOKS = before;
  }
});

test('init writes the hooks of the harnesses tried in a running copy: not Cursor’s yet, and dsh’s for the person to install', async () => {
  const { hooksForRepository } = await import('../cloud/mcp.mjs');
  const hooks = hooksForRepository();
  assert.deepEqual(hooks.map((h) => h.harness), ['claude-code', 'codex', 'antigravity', 'dsh']);
  assert.deepEqual(shippedHooks().map(([harness]) => harness), hooks.map((h) => h.harness));
  assert.equal(hooksDigest().includes('cursor'), false, 'a change of Cursor’s brings no repository up to date');
  const ag = hooks.find((h) => h.harness === 'antigravity');
  assert.deepEqual([ag.settings.path, ag.settings.key, 'hooks' in ag.settings], ['.agents/hooks.json', 'mem-island', false]);
  assert.deepEqual(Object.keys(ag.settings.value), ['PreToolUse', 'PostToolUse', 'Stop']);
  const dsh = hooks.find((h) => h.harness === 'dsh');
  assert.equal('settings' in dsh, false, 'nothing of it in the repository’s settings');
  assert.match(dsh.profile.row, /name: \.\/mem-island\.mjs/);
  assert.match(dsh.note, /copy \.memisland\/dsh-plugin\.mjs/);
  for (const h of hooks) {
    assert.ok(h.note, `${h.harness} says what the person should know`);
    assert.match(h.file.text, /^(#!\/usr\/bin\/env node\n)?\/\/ Mem-Island's (hooks|plugin) for /);
  }
});
