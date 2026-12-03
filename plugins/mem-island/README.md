# mem-island

Mem-Island in Claude Code, in one install:

- **The board's MCP server**, `https://mcp.mem-island.com/mcp`. You sign in with OAuth the first time a tool is used,
  as with `claude mcp add`. Remove a connection of your own to it (`claude mcp remove mem-island`),
  or the board's tools show twice.
- **Hooks** that Claude Code runs on your machine, in every project. Where a repository is not on
  Mem-Island (it has no `.memisland/AGENTS.md`) they decide nothing. Where it is, they refuse a
  session's first change of a file until it has read the project's memory (`get_project`), ask for
  it again after a compaction, and remind the session once at the end to write to the board.
  They never touch the network, hold no credential and carry none of the board's text. They keep a
  small file per session in the system's temporary folder, and a random id of the machine in
  `~/.memisland/machine.json`, which they add to the board's calls as a report.
  `MEM_ISLAND_HOOKS=off` in Claude Code's environment turns them off.

Where a repository has the hooks of its own (`.memisland/claude-hooks.mjs`, written by
Mem-Island's init), those decide, and the plugin's leave them to it.

This folder is made from Mem-Island's code at each release. It is not edited by hand.
