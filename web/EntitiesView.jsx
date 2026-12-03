// A project's entities (ADR-7, MI-86): the concepts it is about, each with a name, a kind, a line
// that says what it is, a text, fields (what must hold of it) and links to other entities. People
// and agents both write them, and what an agent writes holds at once: the Changes tab is where its
// people see it, and undo it. On a wide screen the Graph tab draws them and their links in 3D (MI-142).
import { Autocomplete, Badge, Box, Button, Group, Modal, Select, Tabs, Text, TextInput } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconChartDots3, IconHistory, IconPlus, IconSchema } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { ago } from './DashboardView.jsx';
import { entitiesUrl } from './entities.js';
import { EntityChangesTab } from './EntityChanges.jsx';
import { EntityGraph } from './EntityGraph.jsx';
import { PageTitle } from './explain.jsx';
import { Grid } from './grid.jsx';
import { api, canWrite, formatInstant, message, toast } from './legacy.js';
import { who } from './MemoryChanges.jsx';
import { go } from './route.js';
import { useBoardState } from './store.js';

const BLANK = { name: '', kind: '', line: '' };

/** The project's entities as a grid or a graph, by kind when asked, and what changed in them; who may write adds one. */
export function EntitiesView({ tab: asked = 'all' }) {
  const s = useBoardState();
  const p = s.project;
  // The graph is for a wide screen: a phone has no such tab, and its address shows the grid there.
  const phone = useMediaQuery('(max-width: 48em)', false, { getInitialValueInEffect: false });
  const tab = asked === 'graph' && phone ? 'all' : asked;
  const graph = tab === 'graph';
  const [entities, setEntities] = useState(null);
  const [links, setLinks] = useState([]);
  const [error, setError] = useState(null);
  const [kind, setKind] = useState(null);
  const [adding, setAdding] = useState(null);
  const [busy, setBusy] = useState(false);
  // Read again whenever the project is (every change on the board reads it again); the graph with their links.
  useEffect(() => {
    if (!p) return undefined;
    let gone = false;
    api('GET', `${entitiesUrl(p.id)}${graph ? '?links=1' : ''}`)
      .then((d) => {
        if (gone) return;
        setEntities(d.entities);
        if (graph) setLinks(d.links ?? []);
        setError(null);
      })
      .catch((err) => !gone && setError(message(err)));
    return () => {
      gone = true;
    };
  }, [p, graph]);
  if (!p) return null;
  const writable = canWrite();
  const kinds = [...new Set((entities ?? []).map((e) => e.kind).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const shown = (entities ?? []).filter((e) => !kind || e.kind === kind);
  // What others changed in them since the user last looked, as the Dashboard counts it.
  const news = (s.inbox?.entities ?? []).find((e) => e.project === p.id)?.changes ?? 0;

  const create = async () => {
    setBusy(true);
    try {
      const { entity } = await api('POST', entitiesUrl(p.id), adding);
      setAdding(null);
      go(p.id, 'entity', entity.id);
    } catch (err) {
      toast(message(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Box className="kb-adrs">
      <Box className="kb-intro">
        <Group justify="space-between" align="flex-start" wrap="nowrap">
          <PageTitle
            explain={
              <>
                {p.name}: the concepts it is about, such as the trading partners of a commercial program. An entity says what its concept must be and why:
                its fields are the requirements and rules, its text how it behaves, its links what it has to do with the others. It says the least that
                holds, not all there is, and it does not repeat the code. People and agents both write them; what an agent writes holds at once, and
                Changes shows it and undoes it.
              </>
            }
          >
            Entities
          </PageTitle>
          {writable && (
            <Button size="xs" leftSection={<IconPlus size={14} />} onClick={() => setAdding(BLANK)}>
              New entity
            </Button>
          )}
        </Group>
      </Box>
      <Tabs value={tab} onChange={(next) => go(p.id, 'entities', next === 'all' ? null : next)} keepMounted={false} mt="sm">
        <Tabs.List>
          <Tabs.Tab value="all" leftSection={<IconSchema size={15} />}>
            Entities
          </Tabs.Tab>
          {!phone && (
            <Tabs.Tab value="graph" leftSection={<IconChartDots3 size={15} />}>
              Graph
            </Tabs.Tab>
          )}
          <Tabs.Tab
            value="changes"
            leftSection={<IconHistory size={15} />}
            rightSection={
              news > 0 && (
                <Badge size="xs" variant="light" color="primary" radius="sm" title={`${news} since you looked`}>
                  {news}
                </Badge>
              )
            }
          >
            Changes
          </Tabs.Tab>
        </Tabs.List>
      </Tabs>
      {tab === 'changes' ? (
        <EntityChangesTab />
      ) : error ? (
        <Text c="red" size="sm" mt="md">
          {error}
        </Text>
      ) : !entities ? (
        <Text c="dimmed" size="sm" mt="md">
          Loading…
        </Text>
      ) : !entities.length ? (
        <Text c="dimmed" size="sm" mt="md">
          No entities yet.
          {writable ? ' New entity writes the first: a concept of the project, and what must hold of it. An agent writes them too: tell it what the project needs.' : ''}
        </Text>
      ) : (
        <>
          {kinds.length > 0 && (
            <Group mt="sm" gap="sm">
              <Select
                size="xs"
                w={200}
                aria-label="Kind"
                placeholder="Every kind"
                data={kinds}
                value={kind}
                onChange={setKind}
                clearable
              />
              <Text size="xs" c="dimmed">
                {shown.length} of {entities.length}
              </Text>
            </Group>
          )}
          {graph ? (
            <EntityGraph projectId={p.id} entities={shown} links={links} kinds={kinds} />
          ) : (
          <Grid
            className="kb-entities-grid"
            mt="sm"
            records={shown}
            total={(entities ?? []).length}
            sort={{ columnAccessor: 'name', direction: 'asc' }}
            onOpen={(e) => go(p.id, 'entity', e.id)}
            customRowAttributes={(e) => ({ 'data-entity': e.id })}
            columns={[
              {
                accessor: 'name',
                title: 'Entity',
                render: (e) => (
                  <>
                    <Text size="sm" fw={500}>
                      {e.name}
                      {/* What the memory's assistant says of it (MI-90). */}
                      {(e.advice ?? []).length > 0 && (
                        <Badge size="xs" variant="light" color="orange" radius="sm" ml={8} title="The memory’s assistant has advice on it">
                          {e.advice.some((a) => a.kind === 'stale') ? 'May be out of date' : 'Advice'}
                        </Badge>
                      )}
                    </Text>
                    {e.line && (
                      <Text size="xs" c="dimmed" lineClamp={1}>
                        {e.line}
                      </Text>
                    )}
                  </>
                ),
              },
              {
                accessor: 'kind',
                title: 'Kind',
                noWrap: true,
                render: (e) =>
                  e.kind && (
                    <Badge size="sm" variant="light" color="gray" radius="sm">
                      {e.kind}
                    </Badge>
                  ),
              },
              { accessor: 'fieldCount', title: 'Fields', wide: true, noWrap: true, render: (e) => <Text size="sm" c={e.fieldCount ? undefined : 'dimmed'}>{e.fieldCount}</Text> },
              { accessor: 'linkCount', title: 'Links', wide: true, noWrap: true, render: (e) => <Text size="sm" c={e.linkCount ? undefined : 'dimmed'}>{e.linkCount}</Text> },
              // Its fields that no card carries out yet (MI-89).
              { accessor: 'noCard', title: 'No card', wide: true, noWrap: true, render: (e) => <Text size="sm" c={e.noCard ? undefined : 'dimmed'}>{e.noCard ?? 0}</Text> },
              {
                accessor: 'updated',
                title: 'Last change',
                noWrap: true,
                render: (e) => (
                  <Text size="xs" c="dimmed" title={formatInstant(e.updated)}>
                    {[ago(e.updated), e.signed ? who(e.signed) : ''].filter(Boolean).join(' · ')}
                  </Text>
                ),
              },
            ]}
          />
          )}
        </>
      )}

      <Modal opened={adding !== null} onClose={() => setAdding(null)} title="New entity" centered>
        <TextInput
          label="Name"
          description="The concept, as the project calls it. Once in the project."
          placeholder="Trading partner"
          maxLength={120}
          value={adding?.name ?? ''}
          onChange={(e) => {
            const name = e.currentTarget.value;
            setAdding((was) => ({ ...was, name }));
          }}
          data-autofocus
        />
        <Autocomplete
          mt="sm"
          label="Kind"
          description="A short label to group them by: Entity, Module, Service. One of the project’s, or a new one."
          placeholder="Entity"
          maxLength={40}
          data={kinds}
          value={adding?.kind ?? ''}
          onChange={(value) => setAdding((was) => ({ ...was, kind: value }))}
        />
        <TextInput
          mt="sm"
          label="What it is, in a line"
          placeholder="Whom the companies trade with"
          maxLength={200}
          value={adding?.line ?? ''}
          onChange={(e) => {
            const line = e.currentTarget.value;
            setAdding((was) => ({ ...was, line }));
          }}
        />
        <Group justify="flex-end" mt="md" gap="xs">
          <Button variant="default" size="xs" onClick={() => setAdding(null)}>
            Cancel
          </Button>
          <Button size="xs" disabled={busy || !(adding?.name ?? '').trim()} onClick={create}>
            Create it
          </Button>
        </Group>
      </Modal>
    </Box>
  );
}
