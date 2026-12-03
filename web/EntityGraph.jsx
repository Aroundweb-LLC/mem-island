// The Graph tab of Entities (MI-142): a project's entities and their links in 3D, on a wide screen.
// A click flies to an entity and its neighbours (its links both ways) and fades the rest; a second
// click on it, or Contents, opens what it holds, to read; Esc or a click on nothing brings the whole
// graph back. The owner chose so on 2026-11-27: the contents on the second click, so that they do
// not hide the zoom; the others faded, not hidden; the contents read only, changed on the entity's
// page. The drawing is web/graph3d.js's, loaded through web/graph-scene.js; this is the rest.
import { Anchor, Badge, Box, Button, Center, Group, Loader, Modal, Paper, Stack, Text, Typography, useComputedColorScheme, useMantineTheme } from '@mantine/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { entityUrl } from './entities.js';
import { graphScene } from './graph-scene.js';
import { api, message } from './legacy.js';
import { markdown } from './markdown.js';
import { go } from './route.js';
import { Standing } from './standing.jsx';

// The kinds' colours, in the order of their names (an entity with no kind is grey): Mantine's, so
// that the legend's dots (app.css, .kb-graph-dot) are the spheres' own. The Map shares them (MI-177).
export const COLOURS = ['blue', 'teal', 'grape', 'orange', 'cyan', 'pink', 'lime', 'violet', 'red', 'yellow', 'indigo', 'green'];
export const NO_KIND = 'gray';

/** A sphere's radius, by how many links its entity has. */
export const radiusOf = (degree) => 5 + Math.sqrt(degree) * 2.4;

/** The dot of a kind's colour; on the Map a decision's is a diamond, with its halo, and what fades is faded. */
export function Dot({ colour, shape, halo, faded }) {
  return <Box component="span" className="kb-graph-dot" data-colour={colour} data-shape={shape} data-halo={halo} data-faded={faded || undefined} />;
}

/**
 * The graph of `entities` (the grid's rows, as the Kind select leaves them) and the `links` between
 * them (`{ id, from, to, label, note }`); `kinds` are all the project's, so that a kind keeps its
 * colour whatever the select shows.
 */
export function EntityGraph({ projectId, entities, links, kinds }) {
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

  const colourOf = (kind) => (kind ? COLOURS[Math.max(0, kinds.indexOf(kind)) % COLOURS.length] : NO_KIND);
  const shade = scheme === 'dark' ? 5 : 6;

  // What is drawn: the entities shown, the links between two of them, each sphere by its links.
  const data = useMemo(() => {
    const shown = new Set(entities.map((e) => e.id));
    const between = links.filter((l) => shown.has(l.from) && shown.has(l.to) && l.from !== l.to);
    const degree = new Map();
    for (const l of between) {
      degree.set(l.from, (degree.get(l.from) ?? 0) + 1);
      degree.set(l.to, (degree.get(l.to) ?? 0) + 1);
    }
    return {
      nodes: entities.map((e) => ({
        id: e.id,
        name: e.name,
        kind: e.kind ?? '',
        line: e.line ?? '',
        color: theme.colors[colourOf(e.kind)][shade],
        radius: radiusOf(degree.get(e.id) ?? 0),
      })),
      links: between.map((l) => ({ id: l.id, source: l.from, target: l.to, label: l.label ?? '', note: l.note ?? '' })),
    };
  }, [entities, links, kinds, theme, shade]);
  // The board reads the entities again at each of its changes: the drawing changes only when they do.
  const drawn = useMemo(() => JSON.stringify(data), [data]);

  // The scene: loaded once, where WebGL draws, and let go with the tab.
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
            // The second click on the entity in focus opens its contents.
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
    // An entity in focus that is no longer shown (deleted, or of a kind the select leaves out) lets go.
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
        This browser draws no 3D graphics (WebGL is off or missing), so the graph cannot show here. The Entities tab lists them.
      </Text>
    );
  }
  if (status === 'failed') {
    return (
      <Text c="red" size="sm" mt="md" className="kb-graph-none">
        The graph did not load: {failure}
      </Text>
    );
  }

  const byId = new Map(entities.map((e) => [e.id, e]));
  const inFocus = focused ? byId.get(focused) : null;
  const neighbours = focused ? new Set(data.links.flatMap((l) => (l.source === focused ? [l.target] : l.target === focused ? [l.source] : []))).size : 0;
  const shownKinds = kinds.filter((k) => entities.some((e) => e.kind === k));
  const noKind = entities.some((e) => !e.kind);
  const nameOf = (end) => (typeof end === 'object' ? end?.name : byId.get(end)?.name) ?? '';

  return (
    <Box className="kb-graph" mt="sm" data-status={status} data-focused={focused ?? ''}>
      <Box ref={host} className="kb-graph-host" />
      {status === 'loading' && (
        <Center className="kb-graph-cover">
          <Loader size="sm" />
        </Center>
      )}

      {inFocus && (
        <Paper className="kb-graph-focus" withBorder shadow="sm" p="sm" radius="md" data-entity={inFocus.id}>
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
          <Text size="xs" c="dimmed" mt={4}>
            {neighbours === 0 ? 'Linked with no entity shown' : neighbours === 1 ? 'Linked with 1 entity' : `Linked with ${neighbours} entities`}
          </Text>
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

      {(shownKinds.length > 0 || noKind) && (
        <Stack gap={4} className="kb-graph-legend" aria-label="Kinds">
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
        </Stack>
      )}

      <Text size="xs" c="dimmed" className="kb-graph-hint">
        Drag to turn it, right-drag to move it, scroll to zoom. Click an entity to go to it, and again for its contents.
      </Text>

      <Paper ref={tip} className="kb-graph-tip" shadow="md" p={8} radius="sm" withBorder data-shown={hover ? 'true' : 'false'} aria-hidden="true">
        {hover?.type === 'node' && (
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
          </>
        )}
        {hover?.type === 'link' && (
          <>
            <Text size="sm">
              {nameOf(hover.data.source)} <b>{hover.data.label || '→'}</b> {nameOf(hover.data.target)}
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
        id={contents}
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

/** An entity's contents, to read: its line, fields, links and text; its page is where it is changed. */
export function EntityContents({ projectId, id, shown, onClose, onFocus }) {
  const [entity, setEntity] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (!id) return undefined;
    let gone = false;
    setEntity(null);
    setError(null);
    api('GET', entityUrl(projectId, id))
      .then((d) => !gone && setEntity(d.entity))
      .catch((err) => !gone && setError(message(err)));
    return () => {
      gone = true;
    };
  }, [projectId, id]);
  const name = entity?.name ?? shown.get(id)?.name ?? '';
  // Another entity of its links: in the graph, a click flies there; one the Kind select leaves out opens its page.
  const other = (e) => (
    <Anchor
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
  const links = [...(entity?.links ?? []).map((l) => ({ ...l, out: true })), ...(entity?.linkedFrom ?? []).map((l) => ({ ...l, out: false }))];

  return (
    <Modal
      opened={Boolean(id)}
      onClose={onClose}
      size="lg"
      centered
      className="kb-graph-contents"
      title={
        <Group gap={8} wrap="nowrap">
          <Text fw={700}>{name}</Text>
          {entity?.kind && (
            <Badge size="xs" variant="light" color="gray" radius="sm">
              {entity.kind}
            </Badge>
          )}
        </Group>
      }
    >
      {error ? (
        <Text c="red" size="sm">
          {error}
        </Text>
      ) : !entity ? (
        <Center py="lg">
          <Loader size="sm" />
        </Center>
      ) : (
        <Stack gap="md" data-entity={entity.id}>
          {entity.line && <Text size="sm">{entity.line}</Text>}

          <Box className="kb-graph-part" data-part="fields">
            <Text size="sm" fw={700}>
              Fields
            </Text>
            {entity.fields.length ? (
              <Stack gap={6} mt={6}>
                {entity.fields.map((f) => (
                  <Box key={f.id} className="kb-entity-row" data-field={f.id}>
                    <Text size="sm" fw={600}>
                      {f.name}
                    </Text>
                    {f.text && (
                      <Text size="sm" className="kb-entity-text">
                        {f.text}
                      </Text>
                    )}
                    <Standing field={f} />
                  </Box>
                ))}
              </Stack>
            ) : (
              <Text size="sm" c="dimmed" mt={4}>
                None yet.
              </Text>
            )}
          </Box>

          <Box className="kb-graph-part" data-part="links">
            <Text size="sm" fw={700}>
              Links
            </Text>
            {links.length ? (
              <Stack gap={6} mt={6}>
                {links.map((l) => (
                  <Box key={`${l.out ? 'to' : 'from'}-${l.id}`} className="kb-entity-row" data-link={l.id}>
                    {/* Worded as on its page: what goes from it, and what comes to it. */}
                    <Text size="sm">
                      {l.out ? (
                        <>
                          {l.label || 'linked to'} → {other(l.to)}
                        </>
                      ) : (
                        <>
                          {other(l.from)} {l.label || 'links to'} → {entity.name}
                        </>
                      )}
                    </Text>
                    {l.note && (
                      <Text size="xs" c="dimmed" mt={2}>
                        {l.note}
                      </Text>
                    )}
                  </Box>
                ))}
              </Stack>
            ) : (
              <Text size="sm" c="dimmed" mt={4}>
                None yet.
              </Text>
            )}
          </Box>

          <Box className="kb-graph-part" data-part="text">
            <Text size="sm" fw={700}>
              Text
            </Text>
            {entity.body.trim() ? (
              // markdown() escapes the text first and allows only a small, safe subset.
              <Typography className="kb-doc-body" mt={6}>
                <div dangerouslySetInnerHTML={{ __html: markdown(entity.body) }} />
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
          disabled={!id}
          onClick={() => {
            onClose();
            go(projectId, 'entity', id);
          }}
        >
          Open its page
        </Button>
      </Group>
    </Modal>
  );
}
