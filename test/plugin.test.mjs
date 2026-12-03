// The Claude Code plugin mem-island and its marketplace (bin/plugin.mjs; ADR-26, MI-129): made from the
// hooks' script and HOOKS['claude-code'], so a change of either changes the plugin, and its hooks run
// the plugin's own copy of the script, which decides only in a repository on the board.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { HOOKS } from '../core/hooks.mjs';
import { FOLDER, hooksJson, ICON, NAME, pluginFiles, versionOf } from '../bin/plugin.mjs';

const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url));
const SCRIPT = read(HOOKS['claude-code'].source).toString('utf8');
const files = pluginFiles(SCRIPT, read(ICON));
const file = (to) => files.find((f) => f.to === to);
const json = (to) => JSON.parse(file(to).content.toString('utf8'));

test('the marketplace lists the plugin by its folder, both at the hooks’ version', () => {
  const version = versionOf(SCRIPT);
  assert.match(version, /^\d+\.\d+\.\d+$/);
  const market = json('.claude-plugin/marketplace.json');
  assert.deepEqual([market.name, market.plugins.length, market.plugins[0].name, market.plugins[0].source, market.plugins[0].version], [NAME, 1, NAME, `./${FOLDER}`, version]);
  const plugin = json(`${FOLDER}/.claude-plugin/plugin.json`);
  assert.deepEqual([plugin.name, plugin.version, plugin.license], [NAME, version, 'AGPL-3.0-only']);
  assert.deepEqual(json(`${FOLDER}/.mcp.json`), { mcpServers: { 'mem-island': { type: 'http', url: 'https://mcp.mem-island.com/mcp' } } });
  assert.equal(file(`${FOLDER}/hooks/claude-hooks.mjs`).content.toString('utf8'), SCRIPT, 'the hooks’ script as it is');
  assert.deepEqual(file(`${FOLDER}/.claude-plugin/icon.png`).content.subarray(1, 4).toString(), 'PNG');
  assert.throws(() => versionOf('no version here'), /no VERSION/);
});

test('its hooks are HOOKS[claude-code]’s, each running the plugin’s copy of the script', () => {
  const { hooks } = json(`${FOLDER}/hooks/hooks.json`);
  assert.deepEqual(hooks, hooksJson().hooks);
  const entries = HOOKS['claude-code'].entries;
  assert.deepEqual(Object.keys(hooks), Object.keys(entries));
  for (const [event, list] of Object.entries(entries)) {
    assert.deepEqual(hooks[event].map((e) => e.matcher), list.map((e) => e.matcher), event);
    for (const [i, entry] of list.entries()) {
      const mode = /m\.main\('(\w+)'\)/.exec(entry.hooks[0].command)[1];
      assert.equal(hooks[event][i].hooks[0].command, `node "\${CLAUDE_PLUGIN_ROOT}/hooks/claude-hooks.mjs" ${mode}`);
    }
  }
  assert.match(JSON.stringify(hooks), /plugin_mem-island_mem-island/, 'the board’s tools under the plugin’s name too');
});

test('the plugin’s script: nothing off the board, the gate on it, and the repository’s own copy decides where it has one', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mi-plugin-'));
  for (const f of files) {
    mkdirSync(join(dir, ...f.to.split('/').slice(0, -1)), { recursive: true });
    writeFileSync(join(dir, ...f.to.split('/')), f.content);
  }
  const script = join(dir, FOLDER, 'hooks', 'claude-hooks.mjs');
  const TMPDIR = mkdtempSync(join(tmpdir(), 'mi-plugin-state-'));
  const gate = (project, session) =>
    spawnSync(process.execPath, [script, 'gate'], {
      input: JSON.stringify({ session_id: session, tool_name: 'Edit' }),
      encoding: 'utf8',
      env: { ...process.env, CLAUDE_PROJECT_DIR: project, CLAUDE_PLUGIN_ROOT: join(dir, FOLDER), TMPDIR, TEMP: TMPDIR, TMP: TMPDIR, MEM_ISLAND_HOOKS: '' },
    });
  const elsewhere = mkdtempSync(join(tmpdir(), 'mi-plugin-off-'));
  assert.equal(gate(elsewhere, 'off').stdout, '', 'a project not on the board: nothing decided');
  const board = mkdtempSync(join(tmpdir(), 'mi-plugin-board-'));
  mkdirSync(join(board, '.memisland'));
  writeFileSync(join(board, '.memisland', 'AGENTS.md'), '# Mem-Island\n\nproject `aegis`\n');
  assert.equal(JSON.parse(gate(board, 'on').stdout).hookSpecificOutput.permissionDecision, 'deny', 'on the board: the memory first');
  copyFileSync(script, join(board, '.memisland', 'claude-hooks.mjs'));
  assert.equal(gate(board, 'own').stdout, '', 'the repository’s own copy decides, not the plugin’s');
});

test('its README says what it runs on the machine, and to remove a connection of one’s own', () => {
  const readme = file(`${FOLDER}/README.md`).content.toString('utf8');
  assert.match(readme, /claude mcp remove mem-island/);
  assert.match(readme, /every project/);
  assert.match(readme, /MEM_ISLAND_HOOKS=off/);
});
