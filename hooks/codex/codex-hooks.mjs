#!/usr/bin/env node
// Mem-Island's hooks for Codex (MI-123). Mem-Island's init writes this file to a repository as .memisland/codex-hooks.mjs.
//
// Codex runs this script, not the model, at four points of a session. It makes the session read the
// project's memory from Mem-Island (the get_project tool of the `mem-island` MCP server) before its
// first change of a file, again after its conversation was compacted, and reminds it once, at the
// end, to write to the board what it did.
//
// It never touches the network, holds no credential and carries none of the board's text: the
// session fetches the memory itself, through its MCP tools. What it keeps is a small file per
// session in the system's temporary folder: whether the memory was read, whether files changed,
// whether the board was written to, whether the reminder was given.
//
// Codex runs it from .codex/hooks.json, whose entries are HOOKS['codex'] in Mem-Island's
// core/hooks.mjs: each finds this file from the session's directory up and calls main(mode), so that
// one command works in sh, Git Bash and PowerShell. The modes:
//   gate     PreToolUse on apply_patch|Edit|Write: refuses until the memory is read
//   changed  PostToolUse on apply_patch|Edit|Write: notes that files changed
//   board    PostToolUse on mcp__mem-island__.*: notes a read of the memory, or a write
//   forget   SessionStart on compact|clear: the memory is to be read again
//   stop     Stop: the reminder, at most once
// `node codex-hooks.mjs <mode>` does the same.
//
// They are Codex's alone; other harnesses have hooks of their own. Codex asks a person to trust
// each hook by its hash (/hooks) before it runs, again after each new version.
//
// MEM_ISLAND_HOOKS=off in Codex's environment turns them all off (for a person working without
// the board; the model cannot set it).

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const VERSION = '1.0.2';

/** The tool that reads the memory, and the board's tools that write nothing to it. */
const MEMORY = 'get_project';
const READS = /^(get_|list_|search|related$|agents_md$|release_notes$|claim_card$)/;
// Codex gives the server's name with its hyphen as an underscore (mcp__mem_island__get_project): both count.
const SERVER = /^mcp__mem[-_]island__(.+)$/;

const REASON =
  'Mem-Island: read this project\'s memory before you change a file. Call the get_project tool of the ' +
  'mem-island MCP server for the project this repository\'s AGENTS.md names, read its memory, then make ' +
  'the change again. If you cannot reach Mem-Island, say so to the person you work with and stop.';

const AGAIN =
  'Mem-Island: this conversation was compacted, so the project\'s memory is no longer in it. Call get_project ' +
  'of the mem-island MCP server again before your next change of a file.';

const REMINDER =
  'Mem-Island: you changed files in this session and wrote nothing to the board. If there is something the ' +
  'next session should know (what was done and what is left on the card, a decision, a change of the ' +
  'memory), write it there now. If there is nothing worth recording, just stop: this reminder comes once.';

/** The file that holds a session's state: by a digest of its id, so that no id becomes a path. */
export function stateFile(session, dir = join(tmpdir(), 'mem-island-hooks', 'codex')) {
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

/**
 * What a hook answers for one event: `out` is the JSON Codex reads on stdout (or null for
 * none), `state` what the session's file holds after it. Pure, so the tests need no Codex.
 */
export function decide(mode, input, state) {
  const next = { ...state };
  switch (mode) {
    case 'gate':
      if (state.read) return { out: null, state: next };
      return {
        out: { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: REASON } },
        state: next,
      };
    case 'changed':
      next.changed = true;
      return { out: null, state: next };
    case 'board': {
      const tool = SERVER.exec(String(input.tool_name ?? ''))?.[1];
      if (!tool) return { out: null, state: next };
      if (tool === MEMORY) next.read = true;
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
    default:
      return { out: null, state: next };
  }
}


export async function main(mode = process.argv[2]) {
  if (String(process.env.MEM_ISLAND_HOOKS ?? '').toLowerCase() === 'off') return;
  let text = '';
  for await (const chunk of process.stdin) text += chunk;
  let input;
  try {
    input = JSON.parse(text);
  } catch {
    return; // Not Codex's input: decide nothing.
  }
  if (!input?.session_id) return;
  const file = stateFile(input.session_id);
  const { out, state } = decide(mode, input, load(file));
  save(file, state);
  // Codex wants JSON from a Stop hook that exits 0, even when it decides nothing.
  if (out) process.stdout.write(JSON.stringify(out));
  else if (mode === 'stop') process.stdout.write('{}');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    // A hook that fails must not stop the session's work: say it on stderr, decide nothing.
    process.stderr.write(`mem-island hooks: ${error?.message ?? error}\n`);
  });
}
