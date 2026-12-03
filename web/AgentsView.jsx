import { Anchor, Badge, Box, Center, Group, Loader, Select, Stack, Text, Title, UnstyledButton } from '@mantine/core';
import { IconChevronDown, IconChevronRight, IconExternalLink } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { Grid } from './grid.jsx';
import { api, formatInstant, message, openCard, openProject, state } from './legacy.js';
import { useBoardState } from './store.js';
import { Explain, PageTitle } from './explain.jsx';
import { SessionTrail } from './CardTrail.jsx';

/** Opens a card at its address, over this page, or over its project's board when another project is open. */
async function openIn(project, key) {
  if (project !== state.projectId) await openProject(project);
  openCard(key);
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const sessionId = (one) => `${one.harness}|${one.model}|${one.session}`;

/** What a session changed, in words: "4 card changes, 2 comments, 1 review". */
function changesText(changes) {
  return [
    changes.card && plural(changes.card, 'card change'),
    changes.comment && plural(changes.comment, 'comment'),
    changes.adr && plural(changes.adr, 'ADR change'),
    changes.review && plural(changes.review, 'review'),
  ]
    .filter(Boolean)
    .join(', ');
}

const ALL = '*'; // No project's id (a slug), so no project takes its place in the select.

/**
 * The agents at work in every project you see (GET /api/agents), or in the one picked above
 * them (MI-172): the sessions holding cards now, the sessions of the last 30 days by their
 * signed changes, and the cards by model.
 */
export function AgentsView() {
  const s = useBoardState();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  // The sessions open in the grid, their cards and what they changed below them.
  const [opened, setOpened] = useState([]);
  // Which project the page shows (MI-172): every one you see, until one is picked.
  const [project, setProject] = useState(ALL);
  const chosen = project === ALL ? null : project;
  const name = (id) => s.projects.find((p) => p.id === id)?.name ?? id;
  const chosenName = chosen ? name(chosen) : null;
  // Read again when the board changes (the projects are read again with every change), or another project is picked.
  useEffect(() => {
    let gone = false;
    api('GET', chosen ? `/api/agents?project=${encodeURIComponent(chosen)}` : '/api/agents')
      .then(({ agents }) => !gone && setData(agents))
      .catch((err) => !gone && setError(message(err)));
    return () => {
      gone = true;
    };
  }, [s.projects, chosen]);
  const toggle = (one) => setOpened((was) => (was.includes(sessionId(one)) ? was.filter((x) => x !== sessionId(one)) : [...was, sessionId(one)]));
  if (error) {
    return (
      <Text c="red" size="sm" mt="lg">
        {error}
      </Text>
    );
  }
  if (!data) {
    return (
      <Center py={80}>
        <Loader size="sm" />
      </Center>
    );
  }
  return (
    <Box className="kb-adrs">
      <Box className="kb-intro">
        <PageTitle explain={`The agents at work in ${chosen ? chosenName : 'every project you see'}, as their signed changes say: who holds a card now, what each session changed, and which model worked on which cards.`}>
          Agents
        </PageTitle>
      </Box>

      {/* One project, or every one you see (MI-172): All projects at first. */}
      <Select
        aria-label="Project"
        className="kb-agents-project"
        size="xs"
        w={220}
        mb="lg"
        allowDeselect={false}
        searchable={s.projects.length > 8}
        data={[{ value: ALL, label: 'All projects' }, ...s.projects.map((p) => ({ value: p.id, label: p.name }))]}
        value={project}
        onChange={(v) => v && setProject(v)}
      />

      <Section title="At work now" about="Sessions holding a card: other sessions leave it alone until it is done or let go (a hold lasts four hours unless renewed)." count={data.now.length}>
        {data.now.length ? (
          <Grid
            className="kb-agent-now"
            records={data.now}
            idAccessor={(q) => `${q.project}/${q.key}`}
            sort={{ columnAccessor: 'since', direction: 'desc' }}
            onOpen={(q) => openIn(q.project, q.key)}
            columns={[
              { accessor: 'key', title: 'Card', noWrap: true, sortBy: (q) => `${q.project}/${q.key}`, render: (q) => <Text className="kb-key">{q.key}</Text> },
              { accessor: 'title', title: 'Title', render: (q) => <Text size="sm" fw={500}>{q.title}</Text> },
              {
                accessor: 'holder',
                title: 'Session',
                render: (q) => (
                  <>
                    <Text size="xs">{q.holder}</Text>
                    {q.note && (
                      <Text size="xs" c="dimmed">
                        {q.note}
                      </Text>
                    )}
                  </>
                ),
              },
              { accessor: 'model', title: 'Model', wide: true, render: (q) => <Text size="xs">{q.harness && `${q.harness} · ${q.model}`}</Text> },
              {
                accessor: 'project',
                title: 'Project',
                wide: true,
                sortBy: (q) => name(q.project),
                render: (q) => (
                  <Badge size="sm" variant="light" color="gray" radius="sm">
                    {name(q.project)}
                  </Badge>
                ),
              },
              { accessor: 'since', title: 'Since', wide: true, noWrap: true, render: (q) => <Text size="xs" c="dimmed">{formatInstant(q.since)}</Text> },
            ]}
          />
        ) : (
          <Text size="sm" c="dimmed">
            No agent holds a card{chosenName ? ` in ${chosenName}` : ''} now.
          </Text>
        )}
      </Section>

      <Section title={`Sessions, the last ${data.days} days`} about="Each agent session by what it signed: its harness, model and name, where it worked, and what it changed." count={data.sessions.length}>
        {data.sessions.length ? (
          <Grid
            className="kb-agent-sessions"
            records={data.sessions}
            idAccessor={sessionId}
            sort={{ columnAccessor: 'last', direction: 'desc' }}
            verticalAlign="top"
            // What it changed opens below it, in order (MI-103), from the Changed or the Cards column.
            rowExpansion={{
              trigger: 'never',
              allowMultiple: true,
              expanded: { recordIds: opened, onRecordIdsChange: setOpened },
              content: ({ record: one }) => (
                <Stack gap={6} className="kb-agent-opened">
                  {one.cards.length > 0 && (
                    <Group gap={6} className="kb-agent-cards">
                      {one.cards.map((c) => (
                        <Anchor key={`${c.project}/${c.key}`} component="button" type="button" size="xs" onClick={() => openIn(c.project, c.key)}>
                          {c.key}
                        </Anchor>
                      ))}
                    </Group>
                  )}
                  <SessionTrail session={one} project={chosen} />
                </Stack>
              ),
            }}
            columns={[
              {
                accessor: 'session',
                title: 'Session',
                render: (one) => (
                  <Group gap={6} wrap="nowrap" align="flex-start">
                    <Text size="sm" fw={600}>
                      {one.session || 'A session without a name'}
                    </Text>
                    {one.sessionUrl && (
                      <Anchor href={one.sessionUrl} target="_blank" rel="noreferrer" size="xs" className="kb-flex-none" aria-label="The session">
                        <IconExternalLink size={13} />
                      </Anchor>
                    )}
                  </Group>
                ),
              },
              { accessor: 'model', title: 'Model', render: (one) => <Text size="xs">{[`${one.harness}${one.version ? ` ${one.version}` : ''}`, one.model].join(' · ')}</Text> },
              {
                accessor: 'repo',
                title: 'Where',
                wide: true,
                sortBy: (one) => one.repo ?? one.runsOn,
                render: (one) => <Text size="xs">{[one.repo && `${one.repo}${one.branch ? ` @ ${one.branch}` : ''}`, one.runsOn].filter(Boolean).join(' · ')}</Text>,
              },
              {
                accessor: 'changes',
                title: 'Changed',
                wide: true,
                sortBy: (one) => Object.values(one.changes).reduce((a, b) => a + b, 0),
                render: (one) => (
                  <UnstyledButton className="kb-grid-open" aria-expanded={opened.includes(sessionId(one))} onClick={() => toggle(one)}>
                    <Text size="xs">{changesText(one.changes)}</Text>
                  </UnstyledButton>
                ),
              },
              {
                accessor: 'last',
                title: 'When',
                wide: true,
                render: (one) => (
                  <Text size="xs" c="dimmed">
                    {formatInstant(one.first)} to {formatInstant(one.last)}
                  </Text>
                ),
              },
              {
                accessor: 'cards',
                title: 'Cards',
                noWrap: true,
                sortBy: (one) => one.cards.length,
                // Opens what it changed too, so that a phone, without the Changed column, opens it.
                render: (one) => (
                  <UnstyledButton className="kb-grid-open" aria-expanded={opened.includes(sessionId(one))} onClick={() => toggle(one)}>
                    <Group gap={4} wrap="nowrap">
                      {opened.includes(sessionId(one)) ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
                      <Text size="xs" c={one.cards.length ? undefined : 'dimmed'}>
                        {one.cards.length ? plural(one.cards.length, 'card') : 'no card'}
                      </Text>
                    </Group>
                  </UnstyledButton>
                ),
              },
            ]}
          />
        ) : (
          <Text size="sm" c="dimmed">
            No agent changed anything{chosenName ? ` in ${chosenName}` : ''} in the last {data.days} days.
          </Text>
        )}
      </Section>

      <Section title="By model" about="The cards each model worked on (it held them with claim_card), and how many of them are done." count={data.models.length}>
        {data.models.length ? (
          <Grid
            className="kb-agent-models"
            records={data.models}
            idAccessor={(m) => `${m.harness}|${m.model}`}
            sort={{ columnAccessor: 'cards', direction: 'desc' }}
            columns={[
              { accessor: 'model', title: 'Model' },
              { accessor: 'harness', title: 'Harness' },
              { accessor: 'cards', title: 'Cards', textAlign: 'right' },
              { accessor: 'done', title: 'Done', textAlign: 'right' },
              { accessor: 'last', title: 'Last', wide: true, noWrap: true, render: (m) => formatInstant(m.last) },
            ]}
          />
        ) : (
          <Text size="sm" c="dimmed">
            No model has held a card{chosenName ? ` in ${chosenName}` : ''} yet.
          </Text>
        )}
      </Section>
    </Box>
  );
}

function Section({ title, about, count, children }) {
  return (
    <Box mt="lg">
      <Group gap={8} mb="xs">
        <Title order={4}>{title}</Title>
        {count > 0 && (
          <Badge size="sm" variant="light" radius="sm">
            {count}
          </Badge>
        )}
        <Explain label={`What ${title} is`}>{about}</Explain>
      </Group>
      <Stack gap={6}>{children}</Stack>
    </Box>
  );
}
