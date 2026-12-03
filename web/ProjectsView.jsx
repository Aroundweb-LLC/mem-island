// Every project you see (MI-80), which the logo opens: a row a project, with what waits on you in
// it, the agents at work in it now and when it last changed; a click on one opens its Dashboard.
import { Badge, Box, Text } from '@mantine/core';
import { useEffect, useState } from 'react';
import { ago, inboxCount } from './DashboardView.jsx';
import { PageTitle } from './explain.jsx';
import { Grid } from './grid.jsx';
import { api, formatInstant } from './legacy.js';
import { go } from './route.js';
import { useBoardState } from './store.js';

/** The sessions holding a card in a project now, of GET /api/agents' `now`: how many. */
export const atWork = (now, project) => new Set(now.filter((held) => held.project === project).map((held) => held.holder)).size;

export function ProjectsView() {
  const s = useBoardState();
  // Who holds a card now, in every project; read again when the board changes, as the Agents page does.
  const [now, setNow] = useState(null);
  useEffect(() => {
    let gone = false;
    api('GET', '/api/agents')
      .then(({ agents }) => !gone && setNow(agents.now ?? []))
      .catch(() => !gone && setNow(null));
    return () => {
      gone = true;
    };
  }, [s.projects]);
  const records = s.projects.map((p) => ({
    id: p.id,
    name: p.name,
    description: p.description,
    waiting: inboxCount(s.inbox, p.id),
    agents: now ? atWork(now, p.id) : null,
    lastChange: p.lastChange ?? null,
  }));
  return (
    <Box className="kb-adrs">
      <Box className="kb-intro">
        <PageTitle explain="Every project you see in this workspace: what waits on you in each, the agents holding a card in it now, and when something of it last changed. A click on one opens its Dashboard.">
          Projects
        </PageTitle>
      </Box>
      <Grid
        className="kb-projects-grid"
        records={records}
        sort={{ columnAccessor: 'name', direction: 'asc' }}
        onOpen={(p) => go(p.id, 'dashboard')}
        customRowAttributes={(p) => ({ 'data-project': p.id })}
        columns={[
          {
            accessor: 'name',
            title: 'Project',
            render: (p) => (
              <>
                <Text size="sm" fw={500}>
                  {p.name}
                </Text>
                {p.description && (
                  <Text size="xs" c="dimmed" lineClamp={1}>
                    {p.description}
                  </Text>
                )}
              </>
            ),
          },
          {
            accessor: 'waiting',
            title: 'Waiting on you',
            noWrap: true,
            render: (p) =>
              p.waiting ? (
                <Badge size="sm" variant="light" color="primary" radius="sm">
                  {p.waiting}
                </Badge>
              ) : (
                <Text size="sm" c="dimmed">
                  0
                </Text>
              ),
          },
          {
            accessor: 'agents',
            title: 'Agents at work',
            wide: true,
            noWrap: true,
            render: (p) => (
              <Text size="sm" c={p.agents ? undefined : 'dimmed'}>
                {p.agents ?? ''}
              </Text>
            ),
          },
          {
            accessor: 'lastChange',
            title: 'Last change',
            noWrap: true,
            render: (p) =>
              p.lastChange && (
                <Text size="xs" c="dimmed" title={formatInstant(p.lastChange)}>
                  {ago(p.lastChange)}
                </Text>
              ),
          },
        ]}
      />
    </Box>
  );
}
