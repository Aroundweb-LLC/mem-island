// Mem-Island's plugin for the DeepSeek Harness, dsh (MI-127). Mem-Island's init writes this file to a repository as
// .memisland/dsh-plugin.mjs; the person installs it into their dsh profile once, by hand.
//
// dsh takes no hook or plugin from a repository, only from the person's profile, so this is a Cordis plugin that runs
// in dsh's own process, not a script it calls. It makes a session read the project's memory from Mem-Island (the
// get_project tool of the `mem-island` MCP server) before its first change of a file, again after its conversation was
// compacted, and reminds it once, at the end of a turn, to write to the board what it did.
//
// It never touches the network, holds no credential and carries none of the board's text: the session fetches the
// memory itself, through its MCP tools. What it keeps, in memory and for as long as dsh runs, is for each session:
// whether the memory was read, whether files changed, whether the board was written to, whether the reminder was given.
// After dsh restarts, a resumed session reads the memory again before its next change.
//
// Installed in a profile, it runs in every project of that profile, and decides nothing outside a repository on the
// board (one with .memisland/AGENTS.md, from the session's folder up). What it listens to:
//   tools/pre-execute     write, edit and str_replace_editor (not its view): refused until the memory is read
//   tools/result          a change of a file, a read of the memory, or a write to the board, when the call succeeded
//   compaction/end        the memory is to be read again, and the session is told so at its next step
//   agent/turn-stopping   the reminder, at most once, as one more step
// A subagent shares its parent's session: the memory its parent read counts for it, and it is not reminded.
//
// In dsh's PTC mode the model calls run_code, whose program calls the tools: those calls are gated all the same. What
// the program writes through Node's own fs, or through bash, is not, like any change made through the shell.
//
// To install it: copy this file into the profile's folder as mem-island.mjs (~/.dsh/profiles/<profile>/), add to that
// folder's cordis.patch.yml the row
//   - insert: [{ id: mem-island, name: ./mem-island.mjs }]
// and restart dsh. MEM_ISLAND_HOOKS=off in dsh's environment turns it off (for a person working without the board; the
// model cannot set it).

import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

export const name = 'mem-island';
export const VERSION = '1.0.2';

/** The tool that reads the memory, and the board's tools that write nothing to it. */
const MEMORY = 'get_project';
const READS = /^(get_|list_|search|related$|agents_md$|release_notes$|claim_card$)/;
const SERVER = /^mcp__mem-island__(.+)$/;
const FILES = new Set(['write', 'edit', 'str_replace_editor']);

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

/** Whether a call changes a file: str_replace_editor's view only reads one. */
export const changes = (tool, args) => FILES.has(tool) && !(tool === 'str_replace_editor' && args?.command === 'view');

/** Whether a folder is in a repository on the board: one with .memisland/AGENTS.md, from there up. */
export function onBoard(dir) {
  for (let d = resolve(dir); ; d = dirname(d)) {
    if (existsSync(join(d, '.memisland', 'AGENTS.md'))) return true;
    if (dirname(d) === d) return false;
  }
}

/**
 * What the plugin does at one point of a session: `out` is a refusal (`pre`) or the text to give the model
 * (`compacted`, `stopping`), or null; `state` what it keeps of the session after it. Pure, so the tests need no dsh.
 */
export function decide(point, input, state) {
  const next = { ...state };
  switch (point) {
    case 'pre':
      if (state.read || !changes(input.name, input.arguments)) return { out: null, state: next };
      return { out: { kind: 'deny', reason: REASON }, state: next };
    case 'result': {
      if (input.isError) return { out: null, state: next };
      const tool = SERVER.exec(String(input.name ?? ''))?.[1];
      if (tool === MEMORY) next.read = true;
      else if (tool && !READS.test(tool)) next.wrote = true;
      else if (!tool && changes(input.name, input.arguments)) next.changed = true;
      return { out: null, state: next };
    }
    case 'compacted':
      next.read = false;
      return { out: AGAIN, state: next };
    case 'stopping':
      if (!state.changed || state.wrote || state.reminded) return { out: null, state: next };
      next.reminded = true;
      return { out: REMINDER, state: next };
    default:
      return { out: null, state: next };
  }
}

/** A message for the model, as dsh's own plugins make them. */
export function message(text) {
  return Object.freeze({
    id: randomUUID(),
    role: 'user',
    content: Object.freeze([Object.freeze({ type: 'text', text })]),
    source: Object.freeze({ kind: 'mem-island', form: 'notice', summary: 'Mem-Island' }),
  });
}

const subagent = (header) => header?.origin === 'subagent' || (header?.delegationDepth ?? 0) > 0;

export function apply(ctx) {
  if (String(process.env.MEM_ISLAND_HOOKS ?? '').toLowerCase() === 'off') return;
  /** For each session's root: whether it is on the board, what it keeps, and its agent. */
  const roots = new Map();
  /** Each subagent's session, to the root it shares. */
  const parents = new Map();

  const rootOf = (session) => {
    const header = session?.header;
    if (!session?.id) return null;
    if (parents.has(session.id)) return parents.get(session.id);
    const root = subagent(header) && header.parentSession ? (parents.get(header.parentSession) ?? header.parentSession) : session.id;
    parents.set(session.id, root);
    return root;
  };
  /** The root's record, or null outside a repository on the board. */
  const of = (session, agent) => {
    const root = rootOf(session);
    if (!root) return null;
    let s = roots.get(root);
    if (!s) roots.set(root, (s = { board: onBoard(session.header?.cwd ?? process.cwd()), state: {}, agent: null }));
    if (agent && root === session.id) s.agent = agent;
    return s.board ? s : null;
  };
  const guarded = (fn) => (...args) => {
    try {
      return fn(...args);
    } catch (error) {
      // The plugin must not stop the session's work: say it, decide nothing.
      process.stderr.write(`mem-island plugin: ${error?.message ?? error}\n`);
      return undefined;
    }
  };

  ctx.on('tools/pre-execute', async (exec, next) => {
    const refusal = guarded(() => {
      const s = of(exec.agent?.session, exec.agent);
      if (!s) return null;
      return decide('pre', { name: exec.name, arguments: exec.arguments }, s.state).out;
    })();
    return refusal ?? next();
  });

  ctx.on(
    'tools/result',
    guarded((exec, result) => {
      const s = of(exec.agent?.session, exec.agent);
      if (s) s.state = decide('result', { name: exec.name, arguments: exec.arguments, isError: result?.isError }, s.state).state;
    }),
  );

  ctx.on(
    'session/event',
    guarded((session, event) => {
      if (event?.type !== 'compaction/end' || event.data?.error) return;
      const s = of(session);
      if (!s) return;
      const { out, state } = decide('compacted', {}, s.state);
      s.state = state;
      s.agent?.inject?.(message(out));
    }),
  );

  ctx.on('agent/turn-stopping', async ({ agent }) => {
    guarded(() => {
      if (subagent(agent?.session?.header)) return;
      const s = of(agent?.session, agent);
      if (!s) return;
      const { out, state } = decide('stopping', {}, s.state);
      s.state = state;
      if (out) agent.steer(message(out));
    })();
  });
}
