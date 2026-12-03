#!/usr/bin/env node
// Mem-Island's hooks for Claude Code (MI-92). Mem-Island's init writes this file to a repository as .memisland/claude-hooks.mjs.
//
// Claude Code runs this script, not the model, at four points of a session. It makes the session
// read the project's memory from Mem-Island (the get_project tool of the `mem-island` MCP server)
// before its first change of a file, again after its conversation was compacted, and reminds it
// once, at the end, to write to the board what it did.
//
// It decides only in a repository on the board (MI-130): one with .memisland/AGENTS.md, found from
// the session's project directory up. Elsewhere it decides nothing, so that the same script can run
// in every project of a person, as a Claude Code plugin's hooks do (ADR-26); and where a repository
// has its own copy (.memisland/claude-hooks.mjs) and this is not it, it leaves the deciding to that
// one, so the two never run twice. The read that counts is a get_project of the project the
// repository's AGENTS.md names (`project \`<id>\``), that answered: another project's does not open
// this one. The board's tools count under both their names, the server's own
// (mcp__mem-island__…) and the plugin's (mcp__plugin_mem-island_mem-island__…).
//
// It never touches the network, holds no credential and carries none of the board's text: the
// session fetches the memory itself, through its MCP tools. What it keeps is a small file per
// session in the system's temporary folder: whether the memory was read, whether files changed,
// whether the board was written to, whether the reminder was given.
//
// Claude Code runs it from .claude/settings.json, whose entries are HOOKS['claude-code'] in
// Mem-Island's core/hooks.mjs: each imports this file and calls main(mode), so that one command works
// in sh, Git Bash and PowerShell. The modes:
//   gate     PreToolUse on Edit|Write|NotebookEdit: refuses until the memory is read
//   changed  PostToolUse on Edit|Write|NotebookEdit: notes that files changed
//   board    PostToolUse on the board's tools: notes a read of the memory, or a write
//   forget   SessionStart on compact|clear: the memory is to be read again
//   stop     Stop: the reminder, at most once
//   stamp    PreToolUse on the board's tools: adds to the call's `agent` the machine and these hooks
// `node claude-hooks.mjs <mode>` does the same.
//
// The stamp (MI-120) is a report, never a credential: a digest of a random id kept in
// ~/.memisland/machine.json with the project, never anything read from the machine itself; the
// name the person gives it (MEM_ISLAND_MACHINE, or `name` in that file); the OS; and these hooks'
// harness and version. It changes no permission: Claude Code still asks for the call as before.
//
// They are Claude Code's alone: another harness that reads .claude/settings.json (Cursor does) gets
// no decision from them, and has hooks of its own.
//
// MEM_ISLAND_HOOKS=off in Claude Code's environment turns them all off (for a person working
// without the board; the model cannot set it).

import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir, platform, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const VERSION = '1.3.3';

/** The tool that reads the memory, and the board's tools that write nothing to it. */
const MEMORY = 'get_project';
const READS = /^(get_|list_|search|related$|agents_md$|release_notes$|claim_card$)/;
/** The board's tools, by the server's own name or as the Claude Code plugin mem-island names them (ADR-26). */
const SERVER = /^mcp__(?:mem-island|plugin_mem-island_mem-island)__(.+)$/;

const reason = (project) =>
  'Mem-Island: read this project\'s memory before you change a file. Call the get_project tool of the ' +
  `mem-island MCP server for ${project ? `the project \`${project}\`` : 'the project this repository\'s AGENTS.md names'}, ` +
  'read its memory, then make the change again. If you cannot reach Mem-Island, say so to the person you work with and stop.';

const AGAIN =
  'Mem-Island: this conversation was compacted, so the project\'s memory is no longer in it. Call get_project ' +
  'of the mem-island MCP server again before your next change of a file.';

const REMINDER =
  'Mem-Island: you changed files in this session and wrote nothing to the board. If there is something the ' +
  'next session should know (what was done and what is left on the card, a decision, a change of the ' +
  'memory), write it there now. If there is nothing worth recording, just stop: this reminder comes once.';

/** The project the board's lines of a repository's AGENTS.md name, as init writes them. */
const NAMES = /This repository's work and memory are on Mem-Island, project `([^`\s]+)`/;

/**
 * The repository on the board that holds a directory, or null: the nearest folder, from `dir` up,
 * with .memisland/AGENTS.md, and the project its AGENTS.md (or CLAUDE.md) names, null if none.
 */
export function boardOf(dir) {
  let at = resolve(String(dir || '.'));
  for (;;) {
    if (existsSync(join(at, '.memisland', 'AGENTS.md'))) {
      for (const name of ['AGENTS.md', 'CLAUDE.md']) {
        try {
          const project = NAMES.exec(readFileSync(join(at, name), 'utf8'))?.[1];
          if (project) return { root: at, project };
        } catch {
          // none there: the next
        }
      }
      return { root: at, project: null };
    }
    const up = dirname(at);
    if (up === at) return null;
    at = up;
  }
}

/** The text of a tool's answer, as Claude Code gives it to a hook: a string, content blocks, or an object that holds them. */
function textOf(response) {
  if (typeof response === 'string') return response;
  const blocks = Array.isArray(response) ? response : Array.isArray(response?.content) ? response.content : null;
  if (blocks) return blocks.map((b) => (typeof b === 'string' ? b : typeof b?.text === 'string' ? b.text : '')).join('');
  return '';
}

/**
 * An answer too long for the conversation: Claude Code saves it to a file and gives the hook a string
 * that begins "Error: result (… characters) exceeds maximum allowed tokens. Output has been saved to
 * …" (seen in Claude Code on 2026-11-27, on this project's own get_project). The call succeeded.
 */
const SAVED = /exceeds maximum allowed tokens\. Output has been saved to /;

/**
 * Whether a get_project read the memory of `project`: it did not fail, and it was of that project.
 * Its answer names the project (`id`) when Claude Code gives it whole; else the call's own argument
 * does, which may be `<workspace>/<id>`. With no project known, any that did not fail counts.
 */
export function readOf(input, project) {
  const response = input.tool_response;
  const text = textOf(response).trim();
  if (response?.isError === true || /^Refused\b/.test(text) || (/^Error\b/.test(text) && !SAVED.test(text))) return false;
  if (!project) return true;
  try {
    const id = JSON.parse(text)?.id;
    if (typeof id === 'string') return id === project;
  } catch {
    // not the whole answer (cut, or saved to a file): the argument says
  }
  const asked = String(input.tool_input?.project ?? '');
  return asked === project || asked.endsWith(`/${project}`);
}

/** The file that holds a session's state: by a digest of its id, so that no id becomes a path. */
export function stateFile(session, dir = join(tmpdir(), 'mem-island-hooks')) {
  return join(dir, `${createHash('sha256').update(String(session)).digest('hex').slice(0, 32)}.json`);
}

function load(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
}

function save(file, state) {
  mkdirSync(join(file, '..'), { recursive: true });
  const part = `${file}.${process.pid}`;
  writeFileSync(part, JSON.stringify(state));
  renameSync(part, file);
}

const OS = { linux: 'linux', darwin: 'mac', win32: 'windows' };

/** This machine for the stamp: a random id made once and kept in the person's home, and its name. */
export function machineOf(file = join(homedir(), '.memisland', 'machine.json')) {
  let kept = load(file);
  if (typeof kept.id !== 'string' || !/^[0-9a-f-]{36}$/.test(kept.id)) {
    kept = { ...kept, id: randomUUID() };
    save(file, kept);
  }
  const name = String(process.env.MEM_ISLAND_MACHINE ?? kept.name ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 40);
  return { id: kept.id, name, os: OS[platform()] ?? platform().slice(0, 20) };
}

/** The call's input with the stamp in its `agent`; none where the call names no agent. */
export function stamped(toolInput, machine) {
  const agent = toolInput?.agent;
  if (!agent || typeof agent !== 'object' || Array.isArray(agent)) return null;
  const digest = createHash('sha256').update(`${machine.id}:${toolInput.project ?? ''}`).digest('hex').slice(0, 16);
  return {
    ...toolInput,
    agent: { ...agent, machine: digest, ...(machine.name ? { machineName: machine.name } : {}), os: machine.os, hooks: `claude-code ${VERSION}` },
  };
}

/**
 * What a hook answers for one event: `out` is the JSON Claude Code reads on stdout (or null for
 * none), `state` what the session's file holds after it. `input.project` is the project the
 * repository names, set by main. Pure, so the tests need no Claude Code.
 */
export function decide(mode, input, state) {
  const next = { ...state };
  switch (mode) {
    case 'gate':
      if (state.read) return { out: null, state: next };
      return {
        out: { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason(input.project) } },
        state: next,
      };
    case 'changed':
      next.changed = true;
      return { out: null, state: next };
    case 'board': {
      const tool = SERVER.exec(String(input.tool_name ?? ''))?.[1];
      if (!tool) return { out: null, state: next };
      if (tool === MEMORY) {
        if (readOf(input, input.project)) next.read = true;
      }
      else if (!READS.test(tool)) next.wrote = true;
      return { out: null, state: next };
    }
    case 'forget':
      next.read = false;
      return { out: { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: AGAIN } }, state: next };
    case 'stop':
      if (input.stop_hook_active || !state.changed || state.wrote || state.reminded) return { out: null, state: next };
      next.reminded = true;
      return { out: { decision: 'block', reason: REMINDER }, state: next };
    case 'stamp': {
      const updatedInput = SERVER.test(String(input.tool_name ?? '')) && input.machine ? stamped(input.tool_input, input.machine) : null;
      // No permissionDecision: the input changes, and Claude Code asks for the call as it would have.
      return { out: updatedInput ? { hookSpecificOutput: { hookEventName: 'PreToolUse', updatedInput } } : null, state: next };
    }
    default:
      return { out: null, state: next };
  }
}

/** Input of another harness that reads Claude Code's settings (Cursor's carries these). */
export const foreign = (input) => Boolean(input.cursor_version || input.conversation_id);

export async function main(mode = process.argv[2]) {
  if (String(process.env.MEM_ISLAND_HOOKS ?? '').toLowerCase() === 'off') return;
  let text = '';
  for await (const chunk of process.stdin) text += chunk;
  let input;
  try {
    input = JSON.parse(text);
  } catch {
    return; // Not Claude Code's input: decide nothing.
  }
  if (!input?.session_id || foreign(input)) return;
  const board = boardOf(process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd());
  if (!board) return; // Not a repository on the board: decide nothing.
  const own = join(board.root, '.memisland', 'claude-hooks.mjs');
  if (existsSync(own) && resolve(own) !== resolve(fileURLToPath(import.meta.url))) return; // The repository's own copy decides.
  input.project = board.project;
  const file = stateFile(input.session_id);
  if (mode === 'stamp') input.machine = machineOf();
  const { out, state } = decide(mode, input, load(file));
  save(file, state);
  if (out) process.stdout.write(JSON.stringify(out));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    // A hook that fails must not stop the session's work: say it on stderr, decide nothing.
    process.stderr.write(`mem-island hooks: ${error?.message ?? error}\n`);
  });
}
