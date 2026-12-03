// The Claude Code plugin mem-island and its marketplace (ADR-26, MI-129), made from Mem-Island's
// code, never edited by hand: the MCP connection (.mcp.json) and Claude Code's hooks
// (hooks/claude-code/claude-hooks.mjs, run from the plugin's folder). The open-source edition's
// export (bin/export.mjs) puts them at the root of the public repository, which is then the
// marketplace. This makes one in a folder of its own, to try it or check it:
//   node bin/plugin.mjs --out <dir>      then, in Claude Code: /plugin marketplace add <dir>
//                                        and /plugin install mem-island@mem-island
// The plugin's version is the hooks' own (VERSION in the script): a change of the hooks raises it,
// and Claude Code updates a plugin when its version moves.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { HOOKS } from '../core/hooks.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const NAME = 'mem-island';
/** Where the plugin is in its marketplace. */
export const FOLDER = `plugins/${NAME}`;
const MCP_URL = 'https://mcp.mem-island.com/mcp';
const DESCRIPTION =
  'Mem-Island in Claude Code: the board’s MCP server, and hooks that make a session read the project’s memory before it changes a file, again after a compaction, and remind it to write to the board.';

/** The hooks' version, from the script's `export const VERSION = '…'`. */
export function versionOf(script) {
  const found = /^export const VERSION = '(\d+\.\d+\.\d+)';$/m.exec(script);
  if (!found) throw new Error('plugin: the hooks’ script names no VERSION');
  return found[1];
}

/** The command a hook of the plugin runs: the script in the plugin's folder, with its mode. */
const command = (mode) => `node "\${CLAUDE_PLUGIN_ROOT}/hooks/claude-hooks.mjs" ${mode}`;

/** HOOKS['claude-code']'s entries, the same matchers, each running the plugin's copy of the script. */
export function hooksJson() {
  const hooks = {};
  for (const [event, entries] of Object.entries(HOOKS['claude-code'].entries)) {
    hooks[event] = entries.map((entry) => ({
      ...entry,
      hooks: entry.hooks.map((hook) => ({ ...hook, command: command(/m\.main\('(\w+)'\)/.exec(hook.command)[1]) })),
    }));
  }
  return { description: 'Mem-Island: read the memory before changing a file, again after a compaction; a reminder at the end.', hooks };
}

const README = `# mem-island

Mem-Island in Claude Code, in one install:

- **The board's MCP server**, \`${MCP_URL}\`. You sign in with OAuth the first time a tool is used,
  as with \`claude mcp add\`. Remove a connection of your own to it (\`claude mcp remove mem-island\`),
  or the board's tools show twice.
- **Hooks** that Claude Code runs on your machine, in every project. Where a repository is not on
  Mem-Island (it has no \`.memisland/AGENTS.md\`) they decide nothing. Where it is, they refuse a
  session's first change of a file until it has read the project's memory (\`get_project\`), ask for
  it again after a compaction, and remind the session once at the end to write to the board.
  They never touch the network, hold no credential and carry none of the board's text. They keep a
  small file per session in the system's temporary folder, and a random id of the machine in
  \`~/.memisland/machine.json\`, which they add to the board's calls as a report.
  \`MEM_ISLAND_HOOKS=off\` in Claude Code's environment turns them off.

Where a repository has the hooks of its own (\`.memisland/claude-hooks.mjs\`, written by
Mem-Island's init), those decide, and the plugin's leave them to it.

This folder is made from Mem-Island's code at each release. It is not edited by hand.
`;

/** The plugin's icon: the board's own, square, 512 pixels (public/icon-512.png). */
export const ICON = 'public/icon-512.png';

/**
 * The marketplace and its plugin, as files ({ to, content, executable }) from the hooks' script and
 * the icon: .claude-plugin/marketplace.json at the root, and the plugin in plugins/mem-island/.
 */
export function pluginFiles(script, icon) {
  const version = versionOf(script);
  const json = (value) => Buffer.from(`${JSON.stringify(value, null, 2)}\n`);
  const author = { name: 'Mem-Island', url: 'https://mem-island.com' };
  return [
    {
      to: '.claude-plugin/marketplace.json',
      content: json({
        name: NAME,
        owner: author,
        metadata: { description: 'Mem-Island’s plugins.', version },
        plugins: [{ name: NAME, source: `./${FOLDER}`, description: DESCRIPTION, version, author, category: 'productivity' }],
      }),
    },
    {
      to: `${FOLDER}/.claude-plugin/plugin.json`,
      content: json({
        name: NAME,
        version,
        description: DESCRIPTION,
        author,
        homepage: 'https://mem-island.com',
        license: 'AGPL-3.0-only',
        keywords: ['memory', 'mcp', 'board', 'agents', 'hooks'],
      }),
    },
    { to: `${FOLDER}/.mcp.json`, content: json({ mcpServers: { [NAME]: { type: 'http', url: MCP_URL } } }) },
    { to: `${FOLDER}/hooks/hooks.json`, content: json(hooksJson()) },
    { to: `${FOLDER}/hooks/claude-hooks.mjs`, content: Buffer.from(script) },
    { to: `${FOLDER}/README.md`, content: Buffer.from(README) },
    { to: `${FOLDER}/.claude-plugin/icon.png`, content: icon, from: ICON },
  ].map((file) => ({ executable: false, from: HOOKS['claude-code'].source, ...file }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [flag, out] = process.argv.slice(2);
  if (flag !== '--out' || !out) {
    process.stderr.write('Usage: node bin/plugin.mjs --out <dir>\n');
    process.exit(2);
  }
  const files = pluginFiles(readFileSync(path.join(ROOT, HOOKS['claude-code'].source), 'utf8'), readFileSync(path.join(ROOT, ICON)));
  for (const file of files) {
    const target = path.join(out, ...file.to.split('/'));
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, file.content);
  }
  process.stdout.write(`plugin: the marketplace is in ${path.resolve(out)} (version ${versionOf(files.find((f) => f.to.endsWith('claude-hooks.mjs')).content.toString())})\n`);
}
