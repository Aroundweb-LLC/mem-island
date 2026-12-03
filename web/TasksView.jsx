import { ActionIcon, Alert, Anchor, Box, Button, Center, Chip, CloseButton, Group, Loader, Popover, Stack, Tabs, Text, TextInput } from '@mantine/core';
import { IconCalendarEvent, IconHelp, IconLayoutBoard } from '@tabler/icons-react';
import { lazy, Suspense, useEffect, useState } from 'react';
import { Board, INDICATORS } from './Board.jsx';
import { canWrite, filterMine, filterTag, keyNumber, newCard, openCard, problemCount, search } from './legacy.js';
import { Recover } from './Recover.jsx';
import { go } from './route.js';
import { tagColor, useBoardState } from './store.js';

// The calendar is the heavier of the two: it loads when first opened.
const ScheduleView = lazy(() => import('./ScheduleView.jsx').then((m) => ({ default: m.ScheduleView })));

/**
 * The project's tasks: two tabs from the top of the page (MI-65: no title, description or counts
 * above them, which the columns show), the Board (the search, the tags and the columns, at
 * #<project>) and the Calendar (at #<project>/schedule).
 */
export function TasksView({ tab = 'board' }) {
  const state = useBoardState();
  const p = state.project;
  return (
    <Box className="kb-tasks">
      <Problems />
      {p && (
        <Tabs value={tab} onChange={(next) => go(p.id, next === 'calendar' ? 'schedule' : 'tasks')} keepMounted={false} mb="sm">
          <Tabs.List>
            <Tabs.Tab value="board" leftSection={<IconLayoutBoard size={15} />}>
              Board
            </Tabs.Tab>
            <Tabs.Tab value="calendar" leftSection={<IconCalendarEvent size={15} />}>
              Calendar
            </Tabs.Tab>
          </Tabs.List>
        </Tabs>
      )}
      {tab === 'calendar' && p ? (
        <Recover>
          <Suspense
            fallback={
              <Center py={80}>
                <Loader size="sm" />
              </Center>
            }
          >
            <ScheduleView />
          </Suspense>
        </Recover>
      ) : (
        <>
          {p && <Toolbar />}
          <Board />
        </>
      )}
    </Box>
  );
}

/** Cards the board shows as best it can (one whose column is no longer on the board, mostly). */
function Problems() {
  const state = useBoardState();
  const cards = state.cards.filter((c) => c.problems.length).sort((a, b) => keyNumber(a.key) - keyNumber(b.key));
  if (!state.project || (!cards.length && !state.problems.length)) return null;
  return (
    <Alert color="orange" variant="light" title="Some cards need attention" mb="sm">
      <Text size="sm">The board shows them as best it can. Open a card and save it to rewrite it as shown.</Text>
      {state.problems.length > 0 && (
        <ul className="kb-problems">
          {state.problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      {cards.length > 0 && (
        <Group gap="xs" mt={6}>
          <Text size="sm">Cards:</Text>
          {cards.map((c) => (
            <Anchor key={c.key} component="button" type="button" size="sm" title={c.problems.join('\n')} onClick={() => openCard(c.key)}>
              {c.key} ({problemCount(c.problems.length)})
            </Anchor>
          ))}
        </Group>
      )}
    </Alert>
  );
}

function Toolbar() {
  const state = useBoardState();
  // What is typed, spaces and all; the board filters by it trimmed. A new project starts empty.
  const [query, setQuery] = useState(state.q);
  useEffect(() => setQuery(state.q), [state.projectId, state.filterCleared]);
  const tags = state.project.tags;
  const open = state.cards.filter((c) => c.status !== 'done');
  const chip = (id, label, color, count) => (
    <Chip key={id} size="xs" checked={state.tag === id} onChange={() => filterTag(id)} color={color} variant="light">
      {label} <span className="kb-chip-count">{count}</span>
    </Chip>
  );
  return (
    <Group className="kb-toolbar" gap="sm">
      {/* A form of its own, so that a password manager never takes it for a user name. */}
      <form role="search" className="kb-search" onSubmit={(e) => e.preventDefault()}>
        <TextInput
          type="search"
          size="xs"
          aria-label="Filter cards"
          placeholder="Filter cards"
          autoComplete="off"
          value={query}
          onChange={(e) => {
            setQuery(e.currentTarget.value);
            search(e.currentTarget.value);
          }}
          rightSection={
            query ? (
              <CloseButton
                size="sm"
                aria-label="Clear the filter"
                onClick={() => {
                  setQuery('');
                  search('');
                }}
              />
            ) : null
          }
        />
      </form>
      {/* The cards waiting on me, mentioning me, or that I made (ADR-4, MI-73). */}
      <Chip size="xs" checked={Boolean(state.mine)} onChange={() => filterMine()} variant="light" title="The cards waiting on you, whose comments mention you, or that you made">
        Concerns me <span className="kb-chip-count">{open.filter((c) => c.concernsYou).length}</span>
      </Chip>
      {tags.length > 0 && (
        <Group gap={6} role="group" aria-label="Filter by tag">
          {chip('all', 'All', 'primary', open.length)}
          {tags.map((t) => chip(t.id, t.label, tagColor(t.color), open.filter((c) => c.tag === t.id).length))}
        </Group>
      )}
      <Box className="kb-spacer" />
      <Legend />
      {canWrite() && (
        <Button size="xs" onClick={newCard}>
          New card
        </Button>
      )}
    </Group>
  );
}

/** What the icons on a card say (MI-51); on a phone a tap on one says it too. */
function Legend() {
  return (
    <Popover position="bottom-end" withinPortal shadow="md" width={300}>
      <Popover.Target>
        <ActionIcon variant="default" size={30} aria-label="What the icons on a card say" title="What the icons on a card say">
          <IconHelp size={16} />
        </ActionIcon>
      </Popover.Target>
      <Popover.Dropdown>
        <Text size="sm" fw={600} mb={6}>
          On a card
        </Text>
        <Stack gap={6}>
          {INDICATORS.map(({ id, Icon, legend }) => (
            <Group key={id} gap={8} wrap="nowrap" align="flex-start">
              <Icon size={15} className="kb-flex-none kb-legend-icon" />
              <Text size="xs">{legend}</Text>
            </Group>
          ))}
        </Stack>
        <Text size="xs" c="dimmed" mt="sm">
          A card shows a due day in its colour when it is near or late. On a phone, tap an icon for its words. A card moves within its column by dragging,
          or from its ⋮ menu.
        </Text>
      </Popover.Dropdown>
    </Popover>
  );
}
