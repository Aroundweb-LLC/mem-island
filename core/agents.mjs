// What a repository holds for the board, which the init prompt (the agents_md tool) writes
// and later brings up to date, and the page shows:
// - `.memisland/AGENTS.md`, the board's own file: what the repository keeps and what goes to the
//   board (the board's own rules are the MCP server's instructions). Init replaces it whole, so
//   nobody edits it by hand.
// - a few lines of the repository's AGENTS.md, between markers, that every agent reads: the
//   project, the file to read (Claude Code imports it from there), and the rules that hold even
//   when the board cannot be reached. Init replaces only them.
// Both carry the version and a fingerprint of their text (agentsHash), which changes with the
// project too (its id and key prefix, and whether agents read its tasks): next_card and work_on ask
// the agent to compare the repository's with the board's and, where they differ, to bring both up
// to date.
// Raise AGENTS_VERSION when the shape of either changes. Up to version 2 every line was
// in AGENTS.md, under "## The board"; up to version 4 init put the lines at the end of AGENTS.md,
// and since version 5 at its top, where an agent that reads only the start of a file finds them.
// Version 6 sends the agents of a project with Related on to the related tool first; version 7
// puts the fingerprint in both markers; version 8 gives the board's present name to the markers,
// the file's folder and the MCP server (markers of an older name are known by their shape);
// version 9 puts the file in .memisland/; version 10 says each rule once: the board's in the MCP
// server's instructions, the repository's in the file; version 11 names the entities among what is
// on the board (ADR-7); version 12 adds the hooks of each harness (core/hooks.mjs, MI-119), which the
// fingerprint covers.

import { hooksDigest } from './hooks.mjs';

export const AGENTS_VERSION = 12;
export const AGENTS_FILE = '.memisland/AGENTS.md';
export const AGENTS_END = '<!-- mem-island:end -->';
/**
 * The start marker of the board's lines, of any version and of the board's older names too: its
 * number is the first group, and its fingerprint (since version 7) the second.
 */
export const AGENTS_START = /<!-- [a-z][a-z-]*:start v(\d+)(?: ([0-9a-f]{8}))? -->/;

const names = (project) => ({
  id: project?.id ?? '<project>',
  key: project?.prefix ? `${project.prefix}-12` : 'KEY-12',
  on: (part) => project?.agentAccess?.[part] !== false,
});

/** Where the project is, in one sentence: its cards named when agents work on them. */
const where = (project) => {
  const { id, key, on } = names(project);
  return on('tasks')
    ? `This repository's work and memory are on Mem-Island, project \`${id}\` (cards like \`${key}\`), through the \`mem-island\` MCP server.`
    : `This repository's work and memory are on Mem-Island, project \`${id}\`, through the \`mem-island\` MCP server.`;
};

const OFF_THE_BOARD = 'If you cannot reach Mem-Island, say so and stop: do not keep the work in a file, or only in the chat, instead.';

/** A short fingerprint of a text (FNV-1a, 32 bits, in hex): the same in the app and in the page. */
function fingerprint(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/**
 * The board's file below its first line, which names the version and the fingerprint: what this
 * repository keeps and what goes to the board. The board's own rules are the MCP server's
 * instructions (INSTRUCTIONS in cloud/mcp.mjs), said once there for every agent.
 */
function fileBody(project) {
  const { key, on } = names(project);
  const lines = [
    '',
    '# Mem-Island',
    '',
    "How this repository keeps to the board. The board's own rules come with the `mem-island` MCP server, in its instructions.",
    '',
    "- On Mem-Island: the work (cards), the decisions (ADRs), the code reviews, the memory, the entities (the project's concepts, and what must hold of each), and notes, plans, research and runbooks (the project's Files).",
    '- In this repository: what changes with the code. A text stays here when a change of the code would have to change it in the same commit: the README, AGENTS.md, CLAUDE.md, the docs of how the code is built and used, a CHANGELOG that ships with it.',
    "- A secret (a password, a key, a token) goes to neither: tell the person you work with, and it goes to the project's vault from the page.",
    ...(on('tasks') ? [`- Name the card in every commit message and pull request title (\`${key}\`): its commits show on it.`] : []),
  ];
  return `${lines.join('\n')}\n`;
}

/**
 * The fingerprint of what a repository holds for the project's board, the file, the lines and the
 * hooks: it changes whenever one does, with Mem-Island or with the project's settings.
 */
export function agentsHash(project) {
  return fingerprint(`${AGENTS_VERSION}\n${fileBody(project)}\n${agentsLines(project)}\n${hooksDigest()}`);
}

/**
 * The board's file, `.memisland/AGENTS.md`, for a project: the same for every project but its key
 * prefix, and the commits' line, left out where agents do not read its tasks.
 */
export function agentsFile(project) {
  return `<!-- mem-island v${AGENTS_VERSION} ${agentsHash(project)}: written by Mem-Island's init prompt, which replaces it whole. Do not change it here. -->\n${fileBody(project)}`;
}

/**
 * The board's lines in the repository's AGENTS.md, without the markers: where the project is,
 * the board's file to read (the bare `@` line is Claude Code's import, a path to any other agent), and
 * what holds always.
 */
export function agentsLines(project) {
  return [
    '## Mem-Island',
    '',
    `${where(project)} Read \`${AGENTS_FILE}\` before you start, and keep to it:`,
    '',
    `@${AGENTS_FILE}`,
    '',
    '- Keep none of it in files of this repository (no PLAN.md, TODO.md, NOTES.md, review file or decision record), nor in your own memory.',
    `- ${OFF_THE_BOARD}`,
    '',
  ].join('\n');
}

/**
 * The board's lines between their markers, as AGENTS.md keeps them: a blank line inside each
 * marker, as Prettier writes Markdown, so that a repository that checks its formatting passes.
 */
export function agentsBlock(project) {
  return `${agentsStart(project)}\n\n${agentsLines(project)}\n${AGENTS_END}\n`;
}

/** The start marker of the board's lines for a project: the version and the fingerprint. */
export function agentsStart(project) {
  return `<!-- mem-island:start v${AGENTS_VERSION} ${agentsHash(project)} -->`;
}
