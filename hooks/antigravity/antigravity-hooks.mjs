#!/usr/bin/env node
// Mem-Island's hooks for Antigravity (MI-125). Mem-Island's init writes this file to a repository as .memisland/antigravity-hooks.mjs.
//
// Antigravity (its App, CLI and IDE) runs this script, not the model, at three points of a session. It
// makes the session read the project's memory from Mem-Island (the get_project tool of the
// `mem-island` MCP server) before its first change of a file, and reminds it once, at the end, to
// write to the board what it did.
//
// It never touches the network, holds no credential and carries none of the board's text: the
// session fetches the memory itself, through its MCP tools. What it keeps is a small file per
// conversation in the system's temporary folder: whether the memory was read, whether files changed,
// whether the board was written to, whether the reminder was given.
//
// Antigravity runs it from .agents/hooks.json, whose entry `mem-island` is HOOKS['antigravity'] in
// Mem-Island's core/hooks.mjs: each finds this file from the hook's folder up and calls main(mode),
// so that one command works in sh and cmd.exe. The modes:
//   gate   PreToolUse on the tools that change a file: refuses until the memory is read
//   after  PostToolUse on those and on MCP calls: notes a change, a read of the memory, or a write
//   stop   Stop: the reminder, at most once
// `node antigravity-hooks.mjs <mode>` does the same.
//
// Antigravity has no event at a compaction. One the person types (/compact) reaches the Stop hook as
// the input of the run that ends, and the memory is to be read again after it; an automatic one is not
// seen at all.
//
// Antigravity refuses the tool's call when a hook fails (an exit other than 0, output that is not
// JSON, a timeout), so this script decides nothing on an error of its own, and exits 0. Without
// Node.js on the PATH every change of a file is refused: "enabled": false in the entry turns them off.
//
// They are Antigravity's alone; other harnesses have hooks of their own, and input that is not
// Antigravity's gets no decision from these.
//
// MEM_ISLAND_HOOKS=off in Antigravity's environment turns them all off (for a person working without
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
/** Its tools that change a file: the CLI's (write_file, edit_file), then the App's and the IDE's. */
const FILES = /^(write_file|edit_file|write_to_file|replace_file_content|multi_replace_file_content)$/;
/** An MCP tool loaded eagerly is named for its server; the hyphen may come as an underscore. */
const EAGER = /^mcp_mem[-_]island_(.+)$/;
const SERVER = /^mem[-_]island$/;

const REASON =
  'Mem-Island: read this project\'s memory before you change a file. Call the get_project tool of the ' +
  'mem-island MCP server for the project this repository\'s AGENTS.md names, read its memory, then make ' +
  'the change again. If you cannot reach Mem-Island, say so to the person you work with and stop.';

const REMINDER =
  'Mem-Island: you changed files in this conversation and wrote nothing to the board. If there is something the ' +
  'next session should know (what was done and what is left on the card, a decision, a change of the ' +
  'memory), write it there now. If there is nothing worth recording, just stop: this reminder comes once.';

/** The file that holds a conversation's state: by a digest of its id, so that no id becomes a path. */
export function stateFile(conversation, dir = join(tmpdir(), 'mem-island-hooks', 'antigravity')) {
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

/** The board's tool a call names, if it is one: lazily through call_mcp_tool, or eagerly by its own name. */
export function boardTool(call) {
  const name = String(call?.name ?? '');
  if (name === 'call_mcp_tool') return SERVER.test(String(call.args?.ServerName ?? '')) ? String(call.args?.ToolName ?? '') || null : null;
  return EAGER.exec(name)?.[1] ?? null;
}

/**
 * What a hook answers for one event: `out` is the JSON Antigravity reads on stdout, `state` what the
 * conversation's file holds after it. Pure, so the tests need no Antigravity.
 */
export function decide(mode, input, state) {
  const next = { ...state };
  switch (mode) {
    case 'gate':
      if (state.read || !FILES.test(String(input.toolCall?.name ?? ''))) return { out: { decision: 'allow' }, state: next };
      return { out: { decision: 'deny', reason: REASON }, state: next };
    case 'after': {
      if (input.error) return { out: {}, state: next }; // the call failed: nothing happened
      const tool = boardTool(input.toolCall);
      if (tool === MEMORY) next.read = true;
      else if (tool && !READS.test(tool)) next.wrote = true;
      else if (!tool && FILES.test(String(input.toolCall?.name ?? ''))) next.changed = true;
      return { out: {}, state: next };
    }
    case 'stop':
      if (/^\/compact\b/.test(String(input.lastUserInput ?? '').trim())) {
        // The person compacted the conversation: the memory is no longer in it.
        next.read = false;
        return { out: {}, state: next };
      }
      if (input.continuationActive || !state.changed || state.wrote || state.reminded) return { out: {}, state: next };
      next.reminded = true;
      return { out: { decision: 'continue', reason: REMINDER }, state: next };
    default:
      return { out: {}, state: next };
  }
}

/** Antigravity's input: camelCase, with its conversation and the event. */
export const ours = (input) => Boolean(input?.conversationId && input?.hookEventName);

export async function main(mode = process.argv[2]) {
  try {
    if (String(process.env.MEM_ISLAND_HOOKS ?? '').toLowerCase() === 'off') return;
    let text = '';
    for await (const chunk of process.stdin) text += chunk;
    let input;
    try {
      input = JSON.parse(text);
    } catch {
      return; // Not Antigravity's input: decide nothing.
    }
    if (!ours(input)) return;
    const file = stateFile(input.conversationId);
    const { out, state } = decide(mode, input, load(file));
    save(file, state);
    process.stdout.write(JSON.stringify(out));
  } catch (error) {
    // Antigravity refuses the call when a hook fails: say it on stderr, decide nothing, exit 0.
    process.stderr.write(`mem-island hooks: ${error?.message ?? error}\n`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
