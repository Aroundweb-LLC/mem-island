// The first hour (MI-46): a checklist on a project's Dashboard whose four steps tick themselves
// from what the board knows (the project's `start`, cloud/store.mjs startOf), and that goes once
// they are done, or when its owners close it.
import { ActionIcon, Badge, Box, Button, Group, Paper, Stack, Text, ThemeIcon, Title } from '@mantine/core';
import { IconCheck, IconX } from '@tabler/icons-react';
import { useState } from 'react';
import { openAgentsGuide } from './AgentsGuide.jsx';
import { linked } from './explain.jsx';
import { api, isOwner, message, newCard, projectUrl, reloadProject, toast } from './legacy.js';
import { Prompt } from './prompt.jsx';
import { go } from './route.js';

/** The four steps of a project's first hour, each done or not, with what to do for it. */
export function startSteps(p) {
  const start = p.start ?? {};
  return [
    {
      id: 'agent',
      done: Boolean(start.agent),
      title: 'Connect an agent',
      text: 'Claude Code, Codex, Cursor or any MCP client, once on each computer.',
      action: { label: 'Connect an agent', run: openAgentsGuide },
    },
    {
      id: 'repository',
      done: Boolean(start.repository),
      title: 'Put the repository on the board',
      text: (
        <>
          In the repository, ask the agent for the prompt <Prompt name="init" args={p.id} />; link it in {linked('Settings → GitHub')}, so that its commits
          show on the cards.
        </>
      ),
      action: { label: 'Settings → GitHub', run: () => go(p.id, 'settings', 'github') },
    },
    {
      id: 'currentState',
      done: Boolean(start.currentState),
      title: 'Write Current state',
      text: 'A few lines on where the project stands and what comes next: every agent reads it before its work.',
      action: { label: 'Open the memory', run: () => go(p.id, 'memory') },
    },
    {
      id: 'claimed',
      done: Boolean(start.claimed),
      title: 'An agent takes a card',
      text: (
        <>
          Make a card in To do, then ask the agent for it: the prompt <Prompt name="next_card" />, or “take the next card”.
        </>
      ),
      action: { label: 'New card', run: () => (go(p.id), newCard()) },
    },
  ];
}

/** The checklist, while a step is left and its owners have not closed it. */
export function GetStarted({ p }) {
  const [busy, setBusy] = useState(false);
  if (!p.start || p.start.closed) return null;
  const steps = startSteps(p);
  const done = steps.filter((s) => s.done).length;
  if (done === steps.length) return null;
  const close = async () => {
    setBusy(true);
    try {
      await api('POST', `${projectUrl(p.id)}/start`, { closed: true });
      await reloadProject();
    } catch (err) {
      toast(message(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Paper withBorder radius="md" p="md" mb="md" component="section" aria-label="Get started" className="kb-start">
      <Group gap={8} mb="sm" wrap="nowrap">
        <Title order={4} className="kb-grow">
          Get started
        </Title>
        <Badge size="sm" variant="light" radius="sm">
          {done} of {steps.length} done
        </Badge>
        {isOwner() && (
          <ActionIcon variant="subtle" color="gray" aria-label="Close the checklist" title="Close the checklist" loading={busy} onClick={close}>
            <IconX size={16} />
          </ActionIcon>
        )}
      </Group>
      <Stack gap="sm">
        {steps.map((s, i) => (
          <Group key={s.id} gap="sm" wrap="nowrap" align="flex-start" className="kb-start-step" data-done={s.done || undefined}>
            <ThemeIcon size={24} radius="xl" variant={s.done ? 'filled' : 'light'} color={s.done ? 'green' : 'gray'} className="kb-flex-none">
              {s.done ? <IconCheck size={14} /> : <Text span size="xs" fw={700}>{i + 1}</Text>}
            </ThemeIcon>
            <Box className="kb-grow">
              <Text size="sm" fw={600} td={s.done ? 'line-through' : undefined}>
                {s.title}
              </Text>
              {!s.done && (
                <Text size="xs" c="dimmed">
                  {s.text}
                </Text>
              )}
            </Box>
            {!s.done && (
              <Button size="compact-xs" variant="light" className="kb-flex-none" onClick={s.action.run}>
                {s.action.label}
              </Button>
            )}
          </Group>
        ))}
      </Stack>
      <Text size="xs" c="dimmed" mt="sm">
        Each step ticks itself as it happens. The page is in English; what agents write on this board is in its language ({linked('Settings → General')}).
      </Text>
    </Paper>
  );
}
