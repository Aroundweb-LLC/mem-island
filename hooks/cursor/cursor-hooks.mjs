#!/usr/bin/env node
// Mem-Island's hooks for Cursor (MI-124). Mem-Island's init writes this file to a repository as .memisland/cursor-hooks.mjs.
//
// Cursor runs this script, not the model, at five points of a session. It makes the session read the
// project's memory from Mem-Island (the get_project tool of the `mem-island` MCP server) before its
// first change of a file, again after its conversation was compacted, and reminds it once, at the
// end, to write to the board what it did.
//
// It never touches the network, holds no credential and carries none of the board's text: the
// session fetches the memory itself, through its MCP tools. What it keeps is a small file per
// conversation in the system's temporary folder: whether the memory was read, whether files changed,
// whether the board was written to, whether the reminder was given.
//
// Cursor runs it from .cursor/hooks.json, whose entries are HOOKS['cursor'] in Mem-Island's
// core/hooks.mjs: each imports this file from the project's root (CURSOR_PROJECT_DIR) and calls
// main(mode), so that one command works in sh and PowerShell. The modes:
//   gate     preToolUse on Write|Delete: refuses until the memory is read
//   changed  postToolUse on Write|Delete: notes that files changed
//   board    afterMCPExecution: notes a read of the memory, or a write
//   forget   preCompact: the memory is to be read again
//   stop     stop: the reminder, at most once
// `node cursor-hooks.mjs <mode>` does the same.
//
// Cursor's preCompact cannot reach the model: after a compaction the session is not told, and its
// next change of a file is refused until it reads the memory again.
//
// Built from Cursor's documentation (2026-11-27) and not yet tried in a running Cursor: Mem-Island's
// init does not write it to a repository until it is.
//
// They are Cursor's alone. Cursor also runs Claude Code's hooks from .claude/settings.json; Mem-Island's
// for Claude Code decide nothing there.
//
// MEM_ISLAND_HOOKS=off in Cursor's environment turns them all off (for a person working without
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
/** The server's key in the person's mcp.json. */
const SERVER = /^mem[-_ ]?island$/i;

const REASON =
  'Mem-Island: read this project\'s memory before you change a file. Call the get_project tool of the ' +
  'mem-island MCP server for the project this repository\'s AGENTS.md names, read its memory, then make ' +
  'the change again. If you cannot reach Mem-Island, say so to the person you work with and stop.';

const REMINDER =
  'Mem-Island: you changed files in this conversation and wrote nothing to the board. If there is something the ' +
  'next session should know (what was done and what is left on the card, a decision, a change of the ' +
  'memory), write it there now. If there is nothing worth recording, just stop: this reminder comes once.';

/** The file that holds a conversation's state: by a digest of its id, so that no id becomes a path. */
export function stateFile(conversation, dir = join(tmpdir(), 'mem-island-hooks', 'cursor')) {
  return join(dir, `${createHash('sha256').update(String(conversation)).digest('hex').slice(0, 32)}.json`);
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

/** Whether an MCP call's result says it failed (Cursor gives the result, not its outcome). */
function failed(result) {
  try {
    return JSON.parse(String(result ?? '')).isError === true;
  } catch {
    return false;
  }
}

/**
 * What a hook answers for one event: `out` is the JSON Cursor reads on stdout, `state` what the
 * conversation's file holds after it. Pure, so the tests need no Cursor.
 */
export function decide(mode, input, state) {
  const next = { ...state };
  switch (mode) {
    case 'gate':
      if (state.read) return { out: { permission: 'allow' }, state: next };
      return {
        out: { permission: 'deny', agent_message: REASON, user_message: 'Mem-Island: the agent reads the project’s memory before it changes a file.' },
        state: next,
      };
    case 'changed':
      next.changed = true;
      return { out: {}, state: next };
    case 'board': {
      if (!SERVER.test(String(input.mcp_server_name ?? '')) || failed(input.result_json)) return { out: {}, state: next };
      const tool = String(input.tool_name ?? '').replace(/^MCP:/, '');
      if (tool === MEMORY) next.read = true;
      else if (tool && !READS.test(tool)) next.wrote = true;
      return { out: {}, state: next };
    }
    case 'forget':
      next.read = false;
      return { out: {}, state: next };
    case 'stop':
      if (input.status !== 'completed' || input.loop_count > 0 || !state.changed || state.wrote || state.reminded) return { out: {}, state: next };
      next.reminded = true;
      return { out: { followup_message: REMINDER }, state: next };
    default:
      return { out: {}, state: next };
  }
}

/** Cursor's input: its version, and the conversation. */
export const ours = (input) => Boolean(input?.cursor_version && input?.conversation_id);

export async function main(mode = process.argv[2]) {
  if (String(process.env.MEM_ISLAND_HOOKS ?? '').toLowerCase() === 'off') return;
  let text = '';
  for await (const chunk of process.stdin) text += chunk;
  let input;
  try {
    input = JSON.parse(text);
  } catch {
    return; // Not Cursor's input: decide nothing.
  }
  if (!ours(input)) return;
  const file = stateFile(input.conversation_id);
  const { out, state } = decide(mode, input, load(file));
  save(file, state);
  process.stdout.write(JSON.stringify(out));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    // A hook that fails must not stop the session's work: Cursor lets the action proceed. Say it on stderr.
    process.stderr.write(`mem-island hooks: ${error?.message ?? error}\n`);
  });
}
