// The Map (MI-177): a project's entities and decisions in 3D, on a wide screen alone (a phone has no
// Map, and its address shows Decisions there). The entities and their links as the Entities graph
// draws them (MI-142), and the decisions as gems in the Map's colour, each linked to the entities it is
// about and to the decision it supersedes. A switch says what reaches an agent, from what get_project
// gives as the Memory page reads it (GET /api/projects/<id>/memory): a decision whole in the memory
// glows, one named past the budget glows less, one in the index by title and gist is as it is, and
// what a session does not read first fades; a panel beside it gives the memory and its tiers. The
// Memory documents are not drawn: nothing links them to an entity or a decision, and a guess from
// their words would draw relations that do not exist. The owner's idea, 2026-12-03; the Entities page
// keeps its Graph tab until the owner finds the Map good enough. The drawing is web/graph3d.js's.
import { Anchor, Badge, Box, Button, Center, Group, Loader, Modal, Paper, Progress, Select, Stack, Switch, Text, Typography, useComputedColorScheme, useMantineTheme } from '@mantine/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CURRENT_STATE, TIERS, countTokens } from '../core/board.mjs';
import { AdrBadge, adrUrl } from './adrs.jsx';
import { entitiesUrl } from './entities.js';
import { COLOURS, Dot, EntityContents, NO_KIND, radiusOf } from './EntityGraph.jsx';
import { PageTitle } from './explain.jsx';
import { graphScene } from './graph-scene.js';
import { api, message } from './legacy.js';
import { markdown } from './markdown.js';
import { go } from './route.js';
import { useBoardState } from './store.js';

/** The Map's own colour: its icon in the menu (app.css, .kb-map-icon) and its decisions. */
export const MAP_COLOUR = 'violet';
// The kinds take the entities' colours but the Map's own, so that no kind looks like a decision.
const KIND_COLOURS = COLOURS.filter((c) => c !== MAP_COLOUR);

/** Which decisions it draws, by their status: the accepted ones unless asked. */
const SHOWN = {
  accepted: { label: 'Accepted decisions', statuses: ['accepted'] },
  open: { label: 'Accepted and proposed', statuses: ['accepted', 'proposed'] },
  all: { label: 'Every decision', statuses: ['accepted', 'proposed', 'superseded', 'rejected'] },
};

/** A decision's name on the Map: its key, and its title cut short. */
const decisionName = (a) => `${a.key} ${a.title.length > 34 ? `${a.title.slice(0, 33).trimEnd()}…` : a.title}`;

/** What a session reads of each, as the panel and the tooltips say it. */
const REACH = {
  whole: 'Read whole by every session',
  name: 'Named only: past the memory’s budget',
  gist: 'By title and gist, in the index',
  named: 'Named in the index of entities',
  none: 'Not in what a session reads first',
  kept: 'Kept from agents',
};
// How strong a decision's halo is: whole in the memory, or named there past its budget.
const HALOS = { whole: 1, name: 0.45 };

/**
 * What a session reads first of each decision and entity, from get_project's own answer (`view` is
 * GET /memory's): a decision whole in the core, named there past its budget, in the index by title
 * and gist, or not at all; an entity named in its index, or not; nothing of a part kept from agents.
 */
export function reachOf(view) {
  const glance = view?.project?.answer ?? {};
  const decisions = new Map();
  for (const a of glance.decisions ?? []) decisions.set(a.key, 'gist');
  for (const a of glance.decisionsInMemory ?? []) decisions.set(a.key, 'body' in a ? 'whole' : 'name');
  const named = new Set((glance.entities ?? []).map((e) => e.name.toLowerCase()));
  const kept = (part) => view?.access?.[part] === false;
  return {
    decision: (key) => (kept('decisions') ? 'kept' : (decisions.get(key) ?? 'none')),
    entity: (name) => (kept('entities') ? 'kept' : named.has(name.toLowerCase()) ? 'named' : 'none'),
  };
}

/** The project's entities and decisions, drawn together; on a phone the App shows Decisions instead. */
export function MapView() {
  const s = useBoardState();
  const p = s.project;
  const [entities, setEntities] = useState(null);
  const [links, setLinks] = useState([]);
  const [error, setError] = useState(null);
  const [shown, setShown] = useState('accepted');
  const [reaching, setReaching] = useState(false);
  const [memory, setMemory] = useState(null);
  const [memoryError, setMemoryError] = useState(null);
  // Read again whenever the project is (every change on the board reads it again), with their links.
  useEffect(() => {
    if (!p) return undefined;
    let gone = false;
    api('GET', `${entitiesUrl(p.id)}?links=1`)
      .then((d) => {
        if (gone) return;
        setEntities(d.entities);
        setLinks(d.links ?? []);
        setError(null);
      })
      .catch((err) => !gone && setError(message(err)));
    return () => {
      gone = true;
    };
  }, [p]);
  // What an agent gets, read while the switch is on, and again with the project.
  useEffect(() => {
    if (!p || !reaching) return undefined;
    let gone = false;
    api('GET', `/api/projects/${encodeURIComponent(p.id)}/memory`)
      .then((v) => {
        if (gone) return;
        setMemory(v);
        setMemoryError(null);
      })
      .catch((err) => !gone && setMemoryError(message(err)));
    return () => {
      gone = true;
    };
  }, [p, reaching]);
  const reach = useMemo(() => (reaching && memory ? reachOf(memory) : null), [reaching, memory]);
  if (!p) return null;
  const decisions = s.adrs.filter((a) => SHOWN[shown].statuses.includes(a.status));
  const kinds = [...new Set((entities ?? []).map((e) => e.kind).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

  return (
    <Box className="kb-adrs kb-map">
      <Box className="kb-intro">
        <PageTitle
          explain={
            <>
              {p.name}: its entities, the concepts it is about, and its decisions, drawn together. A sphere is an entity, in its kind’s colour; a gem is a
              decision, linked to the entities it is about and to the decision it supersedes. What reaches an agent shows what a session reads first of
              each, as get_project gives it: what glows is in the memory, what fades a session reads only when it asks.
            </>
          }
        >
          Map
        </PageTitle>
      </Box>
      <Group mt="sm" gap="md" align="center">
        <Select
          size="xs"
          w={220}
          aria-label="Decisions"
          data={Object.entries(SHOWN).map(([value, { label }]) => ({ value, label }))}
          value={shown}
          onChange={(next) => next && setShown(next)}
          allowDeselect={false}
        />
        <Switch size="sm" color={MAP_COLOUR} label="What reaches an agent" checked={reaching} onChange={(e) => setReaching(e.currentTarget.checked)} />
        {entities && (
          <Text size="xs" c="dimmed">
            {count(entities.length, 'entity', 'entities')} · {count(decisions.length, 'decision', 'decisions')}
          </Text>
        )}
      </Group>
      {error ? (
        <Text c="red" size="sm" mt="md">
          {error}
        </Text>
      ) : !entities ? (
        <Text c="dimmed" size="sm" mt="md">
          Loading…
        </Text>
      ) : !entities.length && !decisions.length ? (
        <Text c="dimmed" size="sm" mt="md" className="kb-map-empty">
          Nothing to draw yet: no entities, and no {SHOWN[shown].statuses.length === 1 ? 'accepted ' : ''}decisions. Entities and Decisions are where they are written.
        </Text>
      ) : (
        <MapGraph
          projectId={p.id}
          entities={entities}
          links={links}
          kinds={kinds}
          decisions={decisions}
          reach={reach}
          panel={reaching ? <ReachPanel projectId={p.id} view={memory} error={memoryError} /> : null}
        />
      )}
    </Box>
  );
}

/**
 * The drawing and what sits on it: a click flies to a node and its neighbours and fades the rest, a
 * second (or Contents) opens what it holds, to read; Esc or a click on nothing brings all back.
 */
function MapGraph({ projectId, entities, links, kinds, decisions, reach, panel }) {
  const theme = useMantineTheme();
  const scheme = useComputedColorScheme('light');
  const host = useRef(null);
  const tip = useRef(null);
  const scene = useRef(null);
  // loading, ready, none (no WebGL here) or failed (the drawing did not load).
  const [status, setStatus] = useState(() => (graphScene.webgl() ? 'loading' : 'none'));
  const [failure, setFailure] = useState('');
  const [focused, setFocused] = useState(null);
  const [hover, setHover] = useState(null);
  const [contents, setContents] = useState(null);
  const focusedRef = useRef(null);
  const contentsRef = useRef(null);
  focusedRef.current = focused;
  contentsRef.current = contents;

  const shade = scheme === 'dark' ? 5 : 6;
  const colourOf = (kind) => (kind ? KIND_COLOURS[Math.max(0, kinds.indexOf(kind)) % KIND_COLOURS.length] : NO_KIND);

  // What is drawn: the entities and the decisions, the links between two of them, each node by its links.
  const data = useMemo(() => {
    const entityIds = new Set(entities.map((e) => e.id));
    const keys = new Set(decisions.map((a) => a.key));
    const between = links.filter((l) => entityIds.has(l.from) && entityIds.has(l.to) && l.from !== l.to).map((l) => ({ id: l.id, source: l.from, target: l.to, label: l.label ?? '', note: l.note ?? '' }));
    const about = decisions.flatMap((a) =>
      (a.entities ?? []).filter((e) => entityIds.has(e.id)).map((e) => ({ id: `about ${a.key} ${e.id}`, source: a.key, target: e.id, label: '', note: '', about: true })),
    );
    const supersedes = decisions
      .filter((a) => a.supersedes && keys.has(`ADR-${a.supersedes}`))
      .map((a) => ({ id: `supersedes ${a.key}`, source: a.key, target: `ADR-${a.supersedes}`, label: 'supersedes', note: '' }));
    const all = [...between, ...about, ...supersedes];
    const degree = new Map();
    for (const l of all) {
      degree.set(l.source, (degree.get(l.source) ?? 0) + 1);
      degree.set(l.target, (degree.get(l.target) ?? 0) + 1);
    }
    const nodes = [
      ...entities.map((e) => {
        const r = reach?.entity(e.name) ?? null;
        return {
          id: e.id,
          type: 'entity',
          name: e.name,
          kind: e.kind ?? '',
          line: e.line ?? '',
          color: theme.colors[colourOf(e.kind)][shade],
          radius: radiusOf(degree.get(e.id) ?? 0),
          shape: 'sphere',
          reach: r,
          dim: r === 'none' || r === 'kept',
          halo: 0,
        };
      }),
      ...decisions.map((a) => {
        const r = reach?.decision(a.key) ?? null;
        return {
          id: a.key,
          type: 'decision',
          number: a.number,
          name: decisionName(a),
          title: a.title,
          gist: a.gist ?? '',
          status: a.status,
          color: theme.colors[MAP_COLOUR][shade],
          radius: radiusOf(degree.get(a.key) ?? 0),
          shape: 'decision',
          reach: r,
          dim: r === 'none' || r === 'kept',
          halo: HALOS[r] ?? 0,
        };
      }),
    ];
    const dim = new Map(nodes.map((n) => [n.id, n.dim]));
    // What a decision is about: a thinner line in a lighter shade of its colour, with no arrow.
    const aboutColour = theme.colors[MAP_COLOUR][scheme === 'dark' ? 4 : 3];
    return {
      nodes,
      links: all.map(({ about: isAbout, ...l }) => ({
        ...l,
        ...(isAbout ? { color: aboutColour, arrow: false } : {}),
        dim: Boolean(dim.get(l.source) || dim.get(l.target)),
      })),
    };
  }, [entities, links, kinds, decisions, reach, theme, shade, scheme]);
  // The board reads them again at each of its changes: the drawing changes only when they do.
  const drawn = useMemo(() => JSON.stringify(data), [data]);

  // The scene: loaded once, where WebGL draws, and let go with the page.
  useEffect(() => {
    if (status === 'none') return undefined;
    let gone = false;
    let made = null;
    graphScene
      .load()
      .then(({ createGraph }) => {
        if (gone) return;
        try {
          made = createGraph(host.current, {
            onHover: (found) => {
              if (found && tip.current) tip.current.style.transform = `translate(${Math.round(found.x + 14)}px, ${Math.round(found.y + 14)}px)`;
              setHover((was) => (was?.data === found?.data ? was : found ? { type: found.type, data: found.data } : null));
            },
            // The second click on the node in focus opens its contents.
            onPick: (id) => (focusedRef.current === id ? setContents(id) : setFocused(id)),
            onEmpty: () => setFocused(null),
          });
        } catch {
          setStatus('none');
          return;
        }
        scene.current = made;
        setStatus('ready');
      })
      .catch((err) => {
        if (gone) return;
        setFailure(message(err));
        setStatus('failed');
      });
    return () => {
      gone = true;
      made?.dispose();
      scene.current = null;
    };
  }, []);

  useEffect(() => {
    if (status === 'ready') scene.current.setTheme(scheme);
  }, [status, scheme]);

  useEffect(() => {
    if (status === 'ready') scene.current.setData(data.nodes, data.links);
    // A node in focus that is no longer shown (deleted, or a decision the select leaves out) lets go.
    if (focusedRef.current && !data.nodes.some((n) => n.id === focusedRef.current)) setFocused(null);
  }, [status, drawn]);

  // The scene flies to the focus as it changes (and not at first: it frames the whole graph itself).
  const flown = useRef(null);
  useEffect(() => {
    if (status !== 'ready' || flown.current === focused) return;
    flown.current = focused;
    scene.current.focus(focused);
  }, [status, focused]);

  // Esc brings the whole graph back, unless it is closing the contents.
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && !contentsRef.current && focusedRef.current) setFocused(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (status === 'none') {
    return (
      <Text c="dimmed" size="sm" mt="md" className="kb-graph-none">
        This browser draws no 3D graphics (WebGL is off or missing), so the Map cannot show here. Entities and Decisions list them.
      </Text>
    );
  }
  if (status === 'failed') {
    return (
      <Text c="red" size="sm" mt="md" className="kb-graph-none">
        The Map did not load: {failure}
      </Text>
    );
  }

  const byId = new Map(data.nodes.map((n) => [n.id, n]));
  const inFocus = focused ? byId.get(focused) : null;
  const near = focused ? new Set(data.links.flatMap((l) => (l.source === focused ? [l.target] : l.target === focused ? [l.source] : []))) : new Set();
  const nearEntities = [...near].filter((id) => byId.get(id)?.type === 'entity').length;
  const nearDecisions = near.size - nearEntities;
  const shownKinds = kinds.filter((k) => entities.some((e) => e.kind === k));
  const noKind = entities.some((e) => !e.kind);
  const nameOf = (end) => (typeof end === 'object' ? end?.name : byId.get(end)?.name) ?? '';
  const keyOf = (end) => (typeof end === 'object' ? end?.id : end);
  const entitiesShown = new Map(entities.map((e) => [e.id, e]));
  const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const linked =
    near.size === 0
      ? 'Linked with nothing shown'
      : `Linked with ${[nearEntities && count(nearEntities, 'entity', 'entities'), nearDecisions && count(nearDecisions, 'decision', 'decisions')].filter(Boolean).join(' and ')}`;

  return (
    <Box className="kb-graph kb-map-graph" mt="sm" data-status={status} data-focused={focused ?? ''}>
      <Box ref={host} className="kb-graph-host" />
      {status === 'loading' && (
        <Center className="kb-graph-cover">
          <Loader size="sm" />
        </Center>
      )}

      {inFocus && (
        <Paper className="kb-graph-focus" withBorder shadow="sm" p="sm" radius="md" data-node={inFocus.id} data-type={inFocus.type}>
          {inFocus.type === 'decision' ? (
            <>
              <Group gap={8} wrap="nowrap" align="center">
                <Dot colour={MAP_COLOUR} shape="decision" />
                <Text size="sm" fw={700} lineClamp={2}>
                  {inFocus.id} {inFocus.title}
                </Text>
                <AdrBadge adr={{ status: inFocus.status }} size="xs" />
              </Group>
              {inFocus.gist && (
                <Text size="xs" c="dimmed" mt={4} lineClamp={3}>
                  {inFocus.gist}
                </Text>
              )}
            </>
          ) : (
            <>
              <Group gap={8} wrap="nowrap" align="center">
                <Dot colour={colourOf(inFocus.kind)} />
                <Text size="sm" fw={700} lineClamp={1}>
                  {inFocus.name}
                </Text>
                {inFocus.kind && (
                  <Badge size="xs" variant="light" color="gray" radius="sm" className="kb-flex-none">
                    {inFocus.kind}
                  </Badge>
                )}
              </Group>
              {inFocus.line && (
                <Text size="xs" c="dimmed" mt={4} lineClamp={2}>
                  {inFocus.line}
                </Text>
              )}
            </>
          )}
          <Text size="xs" c="dimmed" mt={4}>
            {linked}
          </Text>
          {inFocus.reach && (
            <Text size="xs" mt={4} className="kb-map-reach" data-reach={inFocus.reach}>
              {REACH[inFocus.reach]}
            </Text>
          )}
          <Group gap="xs" mt="sm">
            <Button size="xs" onClick={() => setContents(focused)}>
              Contents
            </Button>
            <Button size="xs" variant="default" onClick={() => setFocused(null)}>
              Show all
            </Button>
          </Group>
        </Paper>
      )}

      <Stack gap={4} className="kb-graph-legend" aria-label="Legend">
        {shownKinds.map((k) => (
          <Group key={k} gap={6} wrap="nowrap">
            <Dot colour={colourOf(k)} />
            <Text size="xs">{k}</Text>
          </Group>
        ))}
        {noKind && (
          <Group gap={6} wrap="nowrap">
            <Dot colour={NO_KIND} />
            <Text size="xs" c="dimmed">
              No kind
            </Text>
          </Group>
        )}
        <Group gap={6} wrap="nowrap">
          <Dot colour={MAP_COLOUR} shape="decision" />
          <Text size="xs">Decision</Text>
        </Group>
      </Stack>

      {panel}

      <Text size="xs" c="dimmed" className="kb-graph-hint">
        Drag to turn it, right-drag to move it, scroll to zoom. Click an entity or a decision to go to it, and again for its contents.
      </Text>

      <Paper ref={tip} className="kb-graph-tip" shadow="md" p={8} radius="sm" withBorder data-shown={hover ? 'true' : 'false'} aria-hidden="true">
        {hover?.type === 'node' && hover.data.type === 'decision' && (
          <>
            <Text size="sm" fw={600}>
              {hover.data.id} {hover.data.title}
            </Text>
            {hover.data.gist && <Text size="xs">{hover.data.gist}</Text>}
            {hover.data.reach && (
              <Text size="xs" c="dimmed">
                {REACH[hover.data.reach]}
              </Text>
            )}
          </>
        )}
        {hover?.type === 'node' && hover.data.type !== 'decision' && (
          <>
            <Group gap={6} wrap="nowrap">
              <Text size="sm" fw={600}>
                {hover.data.name}
              </Text>
              {hover.data.kind && (
                <Text size="xs" c="dimmed">
                  {hover.data.kind}
                </Text>
              )}
            </Group>
            {hover.data.line && <Text size="xs">{hover.data.line}</Text>}
            {hover.data.reach && (
              <Text size="xs" c="dimmed">
                {REACH[hover.data.reach]}
              </Text>
            )}
          </>
        )}
        {hover?.type === 'link' && (
          <>
            <Text size="sm">
              {byId.get(keyOf(hover.data.source))?.type === 'decision' && byId.get(keyOf(hover.data.target))?.type === 'entity' ? (
                <>
                  {keyOf(hover.data.source)} <b>is about</b> {nameOf(hover.data.target)}
                </>
              ) : (
                <>
                  {byId.get(keyOf(hover.data.source))?.type === 'decision' ? keyOf(hover.data.source) : nameOf(hover.data.source)} <b>{hover.data.label || '→'}</b>{' '}
                  {byId.get(keyOf(hover.data.target))?.type === 'decision' ? keyOf(hover.data.target) : nameOf(hover.data.target)}
                </>
              )}
            </Text>
            {hover.data.note && (
              <Text size="xs" c="dimmed">
                {hover.data.note}
              </Text>
            )}
          </>
        )}
      </Paper>

      <EntityContents
        projectId={projectId}
        id={contents && byId.get(contents)?.type === 'entity' ? contents : null}
        shown={entitiesShown}
        onClose={() => setContents(null)}
        onFocus={(id) => {
          setContents(null);
          setFocused(id);
        }}
      />
      <DecisionContents
        projectId={projectId}
        node={contents && byId.get(contents)?.type === 'decision' ? byId.get(contents) : null}
        shown={byId}
        onClose={() => setContents(null)}
        onFocus={(id) => {
          setContents(null);
          setFocused(id);
        }}
      />
    </Box>
  );
}

/** A decision's contents, to read: its gist, what it is about, its cards and its text; its page is where it is changed. */
function DecisionContents({ projectId, node: asked, shown, onClose, onFocus }) {
  const [adr, setAdr] = useState(null);
  const [error, setError] = useState(null);
  // The modal goes on drawing the decision while it closes: the last one asked for.
  const last = useRef(null);
  if (asked) last.current = asked;
  const node = asked ?? last.current;
  const number = asked?.number ?? null;
  useEffect(() => {
    if (!number) return undefined;
    let gone = false;
    setAdr(null);
    setError(null);
    api('GET', adrUrl(number, projectId))
      .then((d) => !gone && setAdr(d.adr))
      .catch((err) => !gone && setError(message(err)));
    return () => {
      gone = true;
    };
  }, [projectId, number]);
  // Another node: on the Map, a click flies there; one it does not show opens its page.
  const toEntity = (e) => (
    <Anchor
      key={e.id}
      component="button"
      type="button"
      size="sm"
      fw={600}
      onClick={() => {
        if (shown.has(e.id)) onFocus(e.id);
        else {
          onClose();
          go(projectId, 'entity', e.id);
        }
      }}
    >
      {e.name}
    </Anchor>
  );
  const toDecision = (n) => (
    <Anchor
      component="button"
      type="button"
      size="sm"
      fw={600}
      onClick={() => {
        if (shown.has(`ADR-${n}`)) onFocus(`ADR-${n}`);
        else {
          onClose();
          go(projectId, 'adr', n);
        }
      }}
    >
      ADR-{n}
    </Anchor>
  );

  return (
    <Modal
      opened={Boolean(asked)}
      onClose={onClose}
      size="lg"
      centered
      className="kb-graph-contents kb-map-decision"
      title={
        <Group gap={8} wrap="nowrap">
          <Text fw={700}>
            {node?.id} {adr?.title ?? node?.title}
          </Text>
          {(adr ?? node) && <AdrBadge adr={adr ?? { status: node.status }} size="xs" />}
        </Group>
      }
    >
      {error ? (
        <Text c="red" size="sm">
          {error}
        </Text>
      ) : !adr ? (
        <Center py="lg">
          <Loader size="sm" />
        </Center>
      ) : (
        <Stack gap="md" data-decision={adr.number}>
          {adr.gist && (
            <Text size="sm" fw={500}>
              {adr.gist}
            </Text>
          )}
          {node?.reach && (
            <Text size="sm" className="kb-map-reach" data-reach={node.reach}>
              {REACH[node.reach]}
            </Text>
          )}

          <Box className="kb-graph-part" data-part="entities">
            <Text size="sm" fw={700}>
              About
            </Text>
            {(adr.entities ?? []).length ? (
              <Group gap="sm" mt={6}>
                {adr.entities.map(toEntity)}
              </Group>
            ) : (
              <Text size="sm" c="dimmed" mt={4}>
                No entity named.
              </Text>
            )}
          </Box>

          {(adr.supersedes || adr.supersededBy) && (
            <Box className="kb-graph-part" data-part="supersedes">
              {adr.supersedes && <Text size="sm">Supersedes {toDecision(adr.supersedes)}</Text>}
              {adr.supersededBy && <Text size="sm">Superseded by {toDecision(adr.supersededBy)}</Text>}
            </Box>
          )}

          <Box className="kb-graph-part" data-part="cards">
            <Text size="sm" fw={700}>
              Cards
            </Text>
            {(adr.cards ?? []).filter((c) => !c.deleted).length ? (
              <Stack gap={4} mt={6}>
                {adr.cards
                  .filter((c) => !c.deleted)
                  .map((c) => (
                    <Text key={c.key} size="sm" data-card={c.key}>
                      <Anchor
                        component="button"
                        type="button"
                        size="sm"
                        fw={600}
                        onClick={() => {
                          onClose();
                          go(projectId, 'card', c.key);
                        }}
                      >
                        {c.key}
                      </Anchor>{' '}
                      {c.title}
                    </Text>
                  ))}
              </Stack>
            ) : (
              <Text size="sm" c="dimmed" mt={4}>
                None.
              </Text>
            )}
          </Box>

          <Box className="kb-graph-part" data-part="text">
            <Text size="sm" fw={700}>
              Text
            </Text>
            {(adr.body ?? '').trim() ? (
              // markdown() escapes the text first and allows only a small, safe subset.
              <Typography className="kb-doc-body" mt={6}>
                <div dangerouslySetInnerHTML={{ __html: markdown(adr.body) }} />
              </Typography>
            ) : (
              <Text size="sm" c="dimmed" mt={4}>
                Nothing written yet.
              </Text>
            )}
          </Box>
        </Stack>
      )}
      <Group justify="flex-end" mt="lg" gap="xs">
        <Button variant="default" size="xs" onClick={onClose}>
          Close
        </Button>
        <Button
          size="xs"
          disabled={!number}
          onClick={() => {
            onClose();
            go(projectId, 'adr', number);
          }}
        >
          Open its page
        </Button>
      </Group>
    </Modal>
  );
}

/** The indexes beside the core (ADR-28), as the Memory page names them. */
const TIER_LABELS = { decisions: 'Decisions', entities: 'Entities', documents: 'Documents of Files', skills: 'Skills' };
const tokens = (n) => (n < 1000 ? String(n) : `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)}k`);

/**
 * What a session reads first, beside the drawing: what each look on the Map means, the memory (the
 * brief and the core, each document and decision whole or by name) and the indexes, each against its
 * limit. The Memory page is where its order and budget are changed.
 */
function ReachPanel({ projectId, view, error }) {
  if (error) {
    return (
      <Paper className="kb-map-panel" withBorder shadow="sm" p="sm" radius="md">
        <Text c="red" size="sm">
          {error}
        </Text>
      </Paper>
    );
  }
  if (!view) {
    return (
      <Paper className="kb-map-panel" withBorder shadow="sm" p="sm" radius="md">
        <Center py="md">
          <Loader size="sm" />
        </Center>
      </Paper>
    );
  }
  const glance = view.project?.answer ?? {};
  const rank = new Map((view.order ?? []).map((ref, i) => [ref, i]));
  const items = [
    ...(glance.memory ?? []).map((d) => ({ ref: d.id, name: d.name, whole: 'body' in d, body: d.body ?? '', brief: d.name === CURRENT_STATE.name })),
    ...(glance.decisionsInMemory ?? []).map((a) => ({ ref: a.key, name: `${a.key} ${a.title}`, whole: 'body' in a, body: a.body ?? '', brief: false })),
  ].sort((a, b) => (a.brief ? -1 : b.brief ? 1 : (rank.get(a.ref) ?? rank.size) - (rank.get(b.ref) ?? rank.size)));
  const core = items.filter((x) => !x.brief && x.whole).reduce((n, x) => n + countTokens(x.body), 0);
  const kept = ['decisions', 'entities', 'memory'].filter((part) => view.access?.[part] === false);
  const look = [
    ['whole', <Dot colour={MAP_COLOUR} shape="decision" halo="whole" />],
    ['name', <Dot colour={MAP_COLOUR} shape="decision" halo="name" />],
    ['gist', <Dot colour={MAP_COLOUR} shape="decision" />],
    ['named', <Dot colour={KIND_COLOURS[0]} />],
    ['none', <Dot colour={NO_KIND} faded />],
  ];
  return (
    <Paper className="kb-map-panel" withBorder shadow="sm" p="sm" radius="md" role="region" aria-label="What reaches an agent">
      <Group justify="space-between" wrap="nowrap" gap="xs">
        <Text size="sm" fw={700}>
          What reaches an agent
        </Text>
        <Anchor component="button" type="button" size="xs" onClick={() => go(projectId, 'memory', 'receives')}>
          Memory
        </Anchor>
      </Group>
      <Text size="xs" c="dimmed" mt={4}>
        What every session reads first, through get_project. The rest it reads when it asks.
      </Text>
      <Stack gap={4} mt="xs" className="kb-map-looks">
        {look.map(([reach, dot]) => (
          <Group key={reach} gap={8} wrap="nowrap" data-look={reach}>
            {dot}
            <Text size="xs">{REACH[reach]}</Text>
          </Group>
        ))}
      </Stack>
      {kept.length > 0 && (
        <Text size="xs" c="orange" mt="xs">
          Kept from agents in Settings → Agents: {kept.join(', ')}.
        </Text>
      )}

      <Text size="xs" fw={700} mt="sm">
        The memory
      </Text>
      <Stack gap={2} mt={4} className="kb-map-memory">
        {items.length ? (
          items.map((x) => (
            <Group key={x.ref} gap={6} wrap="nowrap" justify="space-between" data-item={x.ref}>
              <Text size="xs" lineClamp={1}>
                {x.name}
              </Text>
              <Badge size="xs" variant="light" radius="sm" color={x.brief ? 'gray' : x.whole ? MAP_COLOUR : 'orange'} className="kb-flex-none">
                {x.brief ? 'Brief' : x.whole ? 'Whole' : 'By name'}
              </Badge>
            </Group>
          ))
        ) : (
          <Text size="xs" c="dimmed">
            Nothing in it yet.
          </Text>
        )}
      </Stack>
      <Text size="xs" mt={6}>
        The core: <b>{tokens(core)}</b> of {tokens(view.budget ?? 0)} tokens
      </Text>
      <Progress size="sm" mt={2} color={MAP_COLOUR} value={view.budget ? Math.min(100, (core / view.budget) * 100) : 0} aria-label={`The core: ${tokens(core)} of ${tokens(view.budget ?? 0)} tokens`} />

      {(view.tiers ?? []).length > 0 && (
        <>
          <Text size="xs" fw={700} mt="sm">
            The indexes
          </Text>
          <Stack gap={6} mt={4} className="kb-map-tiers">
            {view.tiers.map((t) => (
              <Box key={t.name} data-tier={t.name}>
                <Text size="xs">
                  {TIER_LABELS[t.name] ?? t.name}: <b>{tokens(t.tokens)}</b> of {tokens(t.limit ?? TIERS[t.name] ?? 0)}, {t.items} named{t.more ? `, ${t.more} past it` : ''}
                </Text>
                <Progress
                  size="xs"
                  mt={2}
                  color={t.more ? 'orange' : MAP_COLOUR}
                  value={t.limit ? Math.min(100, (t.tokens / t.limit) * 100) : 0}
                  aria-label={`${TIER_LABELS[t.name] ?? t.name}: ${tokens(t.tokens)} of ${tokens(t.limit ?? 0)} tokens`}
                />
              </Box>
            ))}
          </Stack>
        </>
      )}
    </Paper>
  );
}
