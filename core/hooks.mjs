// The hooks a repository takes for each agent's harness (MI-92, MI-119): a script the harness runs,
// not the model, that makes a session read the project's memory before it changes a file, again
// after its conversation was compacted, and reminds it once to write to the board. Their code is
// in hooks/<harness>/ (no network, no credential, none of the board's text); agents_md gives it
// with the entries the harness's settings take, and the init prompt writes both. Each harness's
// hooks stand on their own (the owner, 2026-11-26).
//
// A harness's hooks reach repositories once they were tried in a running copy of it: `untried`
// keeps them out of agents_md and of the digest (Cursor's, MI-124). One that takes nothing from a
// repository (the DeepSeek Harness, MI-127) has `profile`, where the person installs it by hand,
// in place of `settings`.
//
// This module is data alone, for the page too: the scripts' text is read by the app
// (cloud/mcp.mjs). `digest` is a fingerprint of the script and its entries, which agentsHash takes
// in, so that a change of either brings repositories up to date; test/hooks.test.mjs checks it
// against the files, so a change that forgets it fails there.

/** The command a Claude Code hook runs: it works in sh, Git Bash and PowerShell alike (no `$`, no inner double quotes). */
export function claudeCommand(mode) {
  return `node -e "const p=require('path'),u=require('url');import(u.pathToFileURL(p.join(process.env.CLAUDE_PROJECT_DIR||'.','.memisland','claude-hooks.mjs')).href).then((m)=>m.main('${mode}'))"`;
}

/** A command that looks for the script from the folder the hook runs in up, then calls main(mode); `then` may add a handler of a failure. */
const upCommand = (script, mode, failure = '') =>
  `node -e "const p=require('path'),f=require('fs'),u=require('url');let d=process.cwd();while(!f.existsSync(p.join(d,'.memisland','${script}'))&&p.dirname(d)!==d)d=p.dirname(d);import(u.pathToFileURL(p.join(d,'.memisland','${script}')).href).then((m)=>m.main('${mode}')${failure})"`;

/**
 * The command a Codex hook runs. Codex gives a hook no project directory and runs it in the session's
 * own, which may be below the repository's root: it looks for the script from there up.
 */
export function codexCommand(mode) {
  return upCommand('codex-hooks.mjs', mode);
}

/**
 * The command an Antigravity hook runs. Antigravity runs a repository's hooks in the folder of their
 * hooks.json (.agents/), with no project directory, through cmd.exe on Windows and sh elsewhere; and it
 * refuses the tool's call when a hook fails, so a script it cannot find decides nothing instead.
 */
export function antigravityCommand(mode) {
  return upCommand('antigravity-hooks.mjs', mode, ',()=>{}');
}

/** The command a Cursor hook runs: from the project's root, which Cursor gives; PowerShell on Windows. */
export function cursorCommand(mode) {
  return `node -e "const p=require('path'),u=require('url');import(u.pathToFileURL(p.join(process.env.CURSOR_PROJECT_DIR||'.','.memisland','cursor-hooks.mjs')).href).then((m)=>m.main('${mode}'))"`;
}

const codex = (matcher, mode) => ({ ...(matcher ? { matcher } : {}), hooks: [{ type: 'command', command: codexCommand(mode) }] });

/** The board's tools in Claude Code: the server's own name, or the plugin mem-island's (ADR-26, MI-130). */
const CLAUDE_BOARD = 'mcp__(mem-island|plugin_mem-island_mem-island)__.*';

const claude = (matcher, mode) => ({ ...(matcher ? { matcher } : {}), hooks: [{ type: 'command', command: claudeCommand(mode) }] });

/** Antigravity's tools that change a file: the CLI's, then the App's and the IDE's. */
const ANTIGRAVITY_FILES = 'write_file|edit_file|write_to_file|replace_file_content|multi_replace_file_content';

const antigravity = (matcher, mode) => ({ matcher, hooks: [{ type: 'command', command: antigravityCommand(mode), timeout: 10 }] });

const cursor = (matcher, mode) => ({ command: cursorCommand(mode), ...(matcher ? { matcher } : {}) });

export const HOOKS = {
  'claude-code': {
    name: 'Claude Code',
    /** Where it comes from in Mem-Island, and where the init prompt writes it in a repository. */
    source: 'hooks/claude-code/claude-hooks.mjs',
    file: '.memisland/claude-hooks.mjs',
    /** The settings file its entries go in, under `hooks`, beside whatever else it holds. */
    settings: '.claude/settings.json',
    entries: {
      PreToolUse: [claude('Edit|Write|NotebookEdit', 'gate'), claude(CLAUDE_BOARD, 'stamp')],
      PostToolUse: [claude('Edit|Write|NotebookEdit', 'changed'), claude(CLAUDE_BOARD, 'board')],
      SessionStart: [claude('compact|clear', 'forget')],
      Stop: [claude(null, 'stop')],
    },
    /** What the person is told of them once they are written, beside what they do. */
    note: 'Claude Code takes them up at once, even in the session that wrote them.',
    digest: '8b9f9996',
  },
  codex: {
    name: 'Codex',
    source: 'hooks/codex/codex-hooks.mjs',
    file: '.memisland/codex-hooks.mjs',
    settings: '.codex/hooks.json',
    entries: {
      PreToolUse: [codex('apply_patch|Edit|Write', 'gate')],
      PostToolUse: [codex('apply_patch|Edit|Write', 'changed'), codex('mcp__mem[-_]island__.*', 'board')],
      SessionStart: [codex('compact|clear', 'forget')],
      Stop: [codex(null, 'stop')],
    },
    note: 'Codex runs a repository’s hooks only in a trusted project, and only once a person trusts each in /hooks, again after each new version.',
    digest: '62f5751e',
  },
  // MI-125, tried in Antigravity's CLI (agy 1.5.18). It has no event at a compaction: an automatic one is
  // not seen at all, and a /compact typed by the person only as the input of the run that ends.
  antigravity: {
    name: 'Antigravity',
    source: 'hooks/antigravity/antigravity-hooks.mjs',
    file: '.memisland/antigravity-hooks.mjs',
    settings: '.agents/hooks.json',
    /** Its hooks.json names each hook at the top: the board's is the one under this key, whole. */
    key: 'mem-island',
    entries: {
      PreToolUse: [antigravity(`^(${ANTIGRAVITY_FILES})$`, 'gate')],
      PostToolUse: [antigravity(`^(${ANTIGRAVITY_FILES}|call_mcp_tool|mcp_mem[-_]island_.+)$`, 'after')],
      Stop: [{ type: 'command', command: antigravityCommand('stop'), timeout: 10 }],
    },
    note:
      'Antigravity has no event at a compaction: the memory is read again only after a /compact the person types, not after an automatic one. ' +
      'It refuses a change of a file while a hook fails, so they need Node.js on the PATH; "enabled": false in their entry of .agents/hooks.json turns them off.',
    digest: 'e2b828f9',
  },
  // MI-124, built from Cursor's documentation: until it is tried in a running Cursor, init does not write it.
  cursor: {
    name: 'Cursor',
    source: 'hooks/cursor/cursor-hooks.mjs',
    file: '.memisland/cursor-hooks.mjs',
    settings: '.cursor/hooks.json',
    /** What the settings file starts from when there is none. */
    base: { version: 1 },
    entries: {
      preToolUse: [cursor('Write|Delete', 'gate')],
      postToolUse: [cursor('Write|Delete', 'changed')],
      afterMCPExecution: [cursor(null, 'board')],
      preCompact: [cursor(null, 'forget')],
      stop: [{ ...cursor(null, 'stop'), loop_limit: 1 }],
    },
    note: 'Cursor runs a project’s hooks only in a trusted workspace. It has no event after a compaction: the next change is refused until the memory is read again.',
    untried: true,
    digest: '4dbc331e',
  },
  // MI-127: the DeepSeek Harness takes no hook or plugin from a repository, only from the person's profile,
  // so this is a plugin of its own (Cordis, in its process) that the person installs there once.
  dsh: {
    name: 'DeepSeek Harness',
    source: 'hooks/dsh/dsh-plugin.mjs',
    file: '.memisland/dsh-plugin.mjs',
    /** Where the person installs it, by hand: nothing of it goes in the repository's settings. */
    profile: {
      copy: '~/.dsh/profiles/<profile>/mem-island.mjs',
      patch: '~/.dsh/profiles/<profile>/cordis.patch.yml',
      row: '- insert: [{ id: mem-island, name: ./mem-island.mjs }]',
    },
    note:
      'The DeepSeek Harness takes nothing from a repository: to use it, copy .memisland/dsh-plugin.mjs to profile.copy, add profile.row to the list in profile.patch, and restart dsh. ' +
      'It then holds in every project of that profile, and decides nothing outside a repository on the board.',
    digest: '98467032',
  },
};

/** The text that marks an entry of a harness's settings as the board's own: its command names the script. */
export const hookMark = (harness) => HOOKS[harness].file.split('/').pop();

/** The harnesses whose hooks init writes: not those still to be tried in a running copy. */
export const shippedHooks = () => Object.entries(HOOKS).filter(([, h]) => !h.untried);

/** The fingerprint of the hooks init writes, which agentsHash takes in. */
export const hooksDigest = () =>
  shippedHooks()
    .map(([harness, h]) => `${harness}:${h.digest}`)
    .join(',');
