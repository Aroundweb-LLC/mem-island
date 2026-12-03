// A job of Mem-Island's is a prompt of its MCP server, and the page names it by its name, as every
// agent knows it (MI-148): Claude Code shows it as a slash command, any other agent among its MCP
// prompts.
import { Code } from '@mantine/core';

/** The slash command Claude Code shows for a prompt. */
export const slashCommand = (name, args = '') => `/mcp__mem-island__${name}${args ? ` ${args}` : ''}`;

/** A prompt by its name and arguments; on hover, how an agent runs it. */
export function Prompt({ name, args = '' }) {
  const how = `In Claude Code: ${slashCommand(name, args)}. In any other agent: its MCP prompt ${name}.`;
  return (
    <Code className="kb-prompt" title={how}>
      {args ? `${name} ${args}` : name}
    </Code>
  );
}
