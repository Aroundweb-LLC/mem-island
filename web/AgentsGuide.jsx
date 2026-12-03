import { ActionIcon, Box, Button, Code, CopyButton, Group, List, Modal, Tabs, Text, Title } from '@mantine/core';
import { IconNotes, IconPlugConnected } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { AGENTS_FILE, agentsBlock, agentsFile } from '../core/agents.mjs';
import { linked } from './explain.jsx';
import { mcpUrl } from './legacy.js';
import { Prompt, slashCommand } from './prompt.jsx';
import { agentReads, useBoardState } from './store.js';

// Who opens the guide from elsewhere (the Dashboard's Get started, MI-46).
const openers = new Set();
export const openAgentsGuide = () => openers.forEach((open) => open(true));

// The agent the person picked last, kept in the browser: the guide favours none until one is
// picked (MI-148).
const PICKED = 'mem-island.agent';
const AGENT_TABS = ['claude', 'codex', 'cursor', 'other'];
function pickedAgent() {
  try {
    const value = localStorage.getItem(PICKED);
    return AGENT_TABS.includes(value) ? value : null;
  } catch {
    return null;
  }
}

/** The agents Mem-Island speaks to, each with how it connects (MI-46; the documentation's steps, MI-38). */
function Connect({ url }) {
  const [agent, setAgent] = useState(pickedAgent);
  const pick = (value) => {
    setAgent(value);
    try {
      localStorage.setItem(PICKED, value);
    } catch {
      // No storage: picked for as long as the page is open.
    }
  };
  const codex = `[mcp_servers.mem-island]\nurl = "${url}"\nbearer_token_env_var = "MEM_ISLAND_TOKEN"`;
  const cursor = JSON.stringify({ mcpServers: { 'mem-island': { url, headers: { Authorization: 'Bearer ${env:MEM_ISLAND_TOKEN}' } } } }, null, 2);
  // An agent that signs in with OAuth registers itself (MI-174): the server alone is enough.
  const oauth = (name) => (
    <>
      If {name} signs in with OAuth, the server alone is enough: it registers itself, opens the board in your browser, and you allow it there. Otherwise, a
      token.{' '}
    </>
  );
  const token = (
    <>
      Make one in Account → Tokens (it reaches every project of this workspace unless you pick some), and keep it in an environment variable,{' '}
      <Code>MEM_ISLAND_TOKEN</Code>, rather than in a file of the repository.
    </>
  );
  return (
    <Tabs value={agent} onChange={pick} mb="md" keepMounted={false}>
      <Tabs.List>
        <Tabs.Tab value="claude">Claude Code</Tabs.Tab>
        <Tabs.Tab value="codex">Codex</Tabs.Tab>
        <Tabs.Tab value="cursor">Cursor</Tabs.Tab>
        <Tabs.Tab value="other">Any MCP client</Tabs.Tab>
      </Tabs.List>
      {!agent && (
        <Text size="sm" c="dimmed" pt="sm">
          Pick your agent for its lines. The server is <Code>{url}</Code>.
        </Text>
      )}
      <Tabs.Panel value="claude" pt="sm">
        <Text size="sm" mb={6}>
          Once on each computer; it signs in as you, in the browser:
        </Text>
        <GuideText text={`claude mcp add --scope user --transport http mem-island ${url}`} copyLabel="Copy the command" />
        <Text size="sm">
          Then, in <Code>claude</Code>, type <Code>/mcp</Code> → mem-island → Authenticate, and accept on the board.
        </Text>
      </Tabs.Panel>
      <Tabs.Panel value="codex" pt="sm">
        <Text size="sm" mb={6}>
          {oauth('Codex')}
          {token} Then, in <Code>~/.codex/config.toml</Code>:
        </Text>
        <GuideText text={codex} copyLabel="Copy the lines" />
      </Tabs.Panel>
      <Tabs.Panel value="cursor" pt="sm">
        <Text size="sm" mb={6}>
          {oauth('Cursor')}
          {token} Then, in <Code>~/.cursor/mcp.json</Code>:
        </Text>
        <GuideText text={cursor} copyLabel="Copy the lines" />
      </Tabs.Panel>
      <Tabs.Panel value="other" pt="sm">
        <Text size="sm">
          The server is <Code>{url}</Code>, over Streamable HTTP. {oauth('your client')}
          {token} It goes in the header <Code>Authorization: Bearer mi_…</Code>. Mem-Island’s jobs are its prompts.
        </Text>
      </Tabs.Panel>
    </Tabs>
  );
}

/**
 * From the bar: how to connect an agent, for every agent, and how a repository's AGENTS.md puts it
 * on the board. While no agent has called MCP on the project, the bar says so in words (MI-46).
 * Without its `trigger` (a phone's bar, MI-108) it is the guide alone, which `openAgentsGuide` opens.
 */
export function AgentsGuide({ trigger = true }) {
  const board = useBoardState();
  const [opened, setOpened] = useState(false);
  useEffect(() => {
    openers.add(setOpened);
    return () => openers.delete(setOpened);
  }, []);
  const connected = board.project?.start?.agent !== false;
  const text = agentsBlock(board.project);
  const file = agentsFile(board.project);
  const id = board.project?.id ?? '<project>';
  const key = board.project ? `${board.project.prefix}-12` : 'KEY-12';
  return (
    <>
      {!trigger ? null : connected ? (
        <ActionIcon variant="default" size="lg" aria-label="Connect an agent" title="Connect an agent, and AGENTS.md for the board" onClick={() => setOpened(true)}>
          <IconNotes size={18} />
        </ActionIcon>
      ) : (
        <Button variant="filled" size="xs" leftSection={<IconPlugConnected size={15} />} onClick={() => setOpened(true)}>
          Connect an agent
        </Button>
      )}
      <Modal opened={opened} onClose={() => setOpened(false)} title="Connect an agent" size="lg">
        <Text size="sm" c="dimmed" mb="sm">
          Mem-Island is for every agent: Claude Code, Codex, Cursor and any MCP client read the same memory and keep to the same rules, one at a time or
          several at once.
        </Text>
        <Connect url={mcpUrl()} />
        <Title order={6} mb={4}>
          Then, in the repository
        </Title>
        <List type="ordered" size="sm" spacing="sm" mb="md">
          <List.Item>
            In the repository, ask the agent for the prompt <Prompt name="init" args={id} />: it writes the board’s file, <Code>{AGENTS_FILE}</Code>, and a
            few lines at the top of <Code>AGENTS.md</Code>, which most agents read, between their markers, that send them to it (run again, it brings both up to
            date and touches nothing else). It writes the hooks of the agents that have them (Claude Code, Codex, Antigravity: in <Code>.memisland/</Code>, with
            their entries in each one’s settings), which make a session read the memory before it changes a file, and for Claude Code points{' '}
            <Code>CLAUDE.md</Code> at them with <Code>@AGENTS.md</Code>. It tells you if the repository is not linked yet, and offers to move the files of
            work and memory to the board (<Prompt name="migrate" />). Without the prompt, an agent calls <Code>agents_md</Code>, or you copy both below
            yourself.
          </List.Item>
          <List.Item>Link the repository in {linked('Settings → GitHub')}, so that its commits show on the cards.</List.Item>
          {agentReads(board.project, 'tasks') && (
            <List.Item>
              The prompt <Prompt name="next_card" /> takes the next card of the repository’s project (its <Code>AGENTS.md</Code> names it),{' '}
              <Prompt name="work_on" args={key} /> a given one and <Prompt name="wrap_up" args={key} /> wraps one up
              {agentReads(board.project, 'reviews') && (
                <>
                  ; <Prompt name="review_card" args={key} /> reviews its code, and <Prompt name="review" /> the repository’s
                </>
              )}
              : the key’s prefix names the project. Claude Code shows each prompt as a slash command (<Code>{slashCommand('next_card')}</Code>), any other
              agent among its MCP prompts.
            </List.Item>
          )}
          {agentReads(board.project, 'skills') && (
            <List.Item>
              The project’s Skills reach every agent with a line that says when to take each: it takes one on its own when its work fits
              (<Code>get_skill</Code>; in Claude Code a skill of the server, <Code>/mem-island:&lt;name&gt;</Code>), and proposes new ones and changes for you
              to accept.
            </List.Item>
          )}
        </List>
        <GuideText title="In AGENTS.md, between the markers" text={text} copyLabel="Copy the lines" />
        <GuideText title={AGENTS_FILE} text={file} copyLabel="Copy the file" />
        <Title order={6} mt="md" mb={4}>
          Keep it short
        </Title>
        <Text size="sm" c="dimmed">
          The board holds the work and the memory: what to do, what is done, what waits on whom, what was decided and why. The repository holds what changes
          with the code. Neither repeats the other, so the two never drift apart.
        </Text>
      </Modal>
    </>
  );
}

/** One of the texts a repository takes, as it is, with a button that copies it. */
function GuideText({ title, text, copyLabel }) {
  return (
    <Box pos="relative" mb="md">
      {title && (
        <Title order={6} mb={4}>
          {title}
        </Title>
      )}
      <Code block className="kb-guide-code">
        {text}
      </Code>
      <Group justify="flex-end" mt="xs">
        <CopyButton value={text}>
          {({ copied, copy }) => (
            <Button size="xs" variant={copied ? 'light' : 'default'} color={copied ? 'green' : undefined} onClick={copy}>
              {copied ? 'Copied' : copyLabel}
            </Button>
          )}
        </CopyButton>
      </Group>
    </Box>
  );
}
