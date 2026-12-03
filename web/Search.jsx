import { ActionIcon, Badge, Box, Group, Kbd, Loader, Mark, SegmentedControl, Text } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { createSpotlight, Spotlight } from '@mantine/spotlight';
import { IconFileText, IconGitPullRequest, IconLayoutBoard, IconSchema, IconSearch } from '@tabler/icons-react';
import { useEffect, useRef, useState } from 'react';
import { AdrBadge } from './adrs.jsx';
import { IconDecision, IconSkill, IconReviewFinding } from './icons.js';
import { api, openCard, openProject, projectUrl, state as board } from './legacy.js';
import { SeverityBadge } from './reviews.jsx';
import { go } from './route.js';
import { statusColor, useBoardState } from './store.js';

// The search's own Spotlight: Ctrl+K (⌘K) or the header's button opens it.
const [store, spotlight] = createSpotlight();
const LIST = 'kb-search-list';
const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const SHORTCUT = mac ? '⌘K' : 'Ctrl+K';

// What the search goes through, in the order the page shows it, and where each one opens.
const KINDS = [
  { kind: 'cards', label: 'Cards', Icon: IconLayoutBoard, open: (p, item) => openCard(item.key) },
  { kind: 'documents', label: 'Files', Icon: IconFileText, open: (p, item) => go(p, 'document', item.id) },
  { kind: 'entities', label: 'Entities', Icon: IconSchema, open: (p, item) => go(p, 'entity', item.id) },
  { kind: 'decisions', label: 'Decisions', Icon: IconDecision, open: (p, item) => go(p, 'adr', item.number) },
  { kind: 'findings', label: 'Review findings', Icon: IconReviewFinding, open: (p, item) => go(p, 'review', item.review) },
  { kind: 'reviews', label: 'Review runs', Icon: IconGitPullRequest, open: (p, item) => go(p, 'review', item.number) },
  { kind: 'skills', label: 'Skills', Icon: IconSkill, open: (p, item) => go(p, 'skill', item.id) },
];

/** Opens a result: in its project, the project first when another one is open (MI-52). */
async function openIn(projectId, open, item) {
  if (projectId !== board.projectId) await openProject(projectId);
  open(projectId, item);
}

/** The header's button: opens the search. */
export function SearchButton() {
  return (
    <ActionIcon variant="default" size="lg" aria-label="Search" title={`Search (${SHORTCUT})`} onClick={spotlight.open}>
      <IconSearch size={18} />
    </ActionIcon>
  );
}

/** A text with the words found in it marked: `marks` is [start, end) pairs, in order. */
function Marked({ text, marks = [] }) {
  const parts = [];
  let at = 0;
  for (const [a, b] of marks) {
    if (a > at) parts.push(<span key={`t${at}`}>{text.slice(at, a)}</span>);
    parts.push(<Mark key={`m${a}`}>{text.slice(a, b)}</Mark>);
    at = b;
  }
  if (at < text.length) parts.push(<span key={`t${at}`}>{text.slice(at)}</span>);
  return parts;
}

/** Where one result stands: a card's column, a decision's status, a finding's severity. */
function Standing({ kind, item, columns }) {
  if (kind === 'cards') {
    const column = columns.find((c) => c.id === item.status);
    return column ? (
      <Badge size="xs" variant="light" radius="sm" color={statusColor(column)} className="kb-flex-none">
        {column.label}
      </Badge>
    ) : null;
  }
  if (kind === 'decisions') return <AdrBadge adr={item} size="xs" />;
  if (kind === 'findings') return <SeverityBadge severity={item.severity} size="xs" />;
  if (kind === 'documents' && item.folder) {
    return (
      <Text span size="xs" className="kb-search-dim kb-flex-none">
        {item.folder}
      </Text>
    );
  }
  // An entity's own kind (Entity, Module), beside its name.
  if (kind === 'entities' && item.entityKind) {
    return (
      <Text span size="xs" className="kb-search-dim kb-flex-none">
        {item.entityKind}
      </Text>
    );
  }
  if (kind === 'skills' && item.enabled === false) {
    return (
      <Badge size="xs" variant="light" radius="sm" color="gray" className="kb-flex-none">
        Off
      </Badge>
    );
  }
  return null;
}

/**
 * The search through the open project, or every project the person sees (MI-52, as MCP's search
 * does): their cards with their comments, Files, entities, decisions, reviews and their findings,
 * and skills. Every word must be there, whatever its case and accents; the app looks (GET
 * /api/projects/<id>/search, or GET /api/search for every project), and the page shows each
 * kind, the surest first, by project.
 */
export function Search() {
  const state = useBoardState();
  const phone = useMediaQuery('(max-width: 48em)');
  const [query, setQuery] = useState('');
  const [found, setFound] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  // This project, or every one (MI-52).
  const [scope, setScope] = useState('project');
  const asked = useRef(0);
  const projectId = state.projectId;
  const short = query.replace(/\s+/g, '').length < 2;
  const every = scope === 'all';

  // Asked a moment after the last key, and only the latest answer is shown.
  useEffect(() => {
    const ask = ++asked.current;
    if (short) {
      setFound(null);
      setBusy(false);
      setError(null);
      return undefined;
    }
    setBusy(true);
    const timer = setTimeout(async () => {
      try {
        const q = encodeURIComponent(query.trim());
        const res = await api('GET', every ? `/api/search?q=${q}` : `${projectUrl(projectId)}/search?q=${q}`);
        if (ask !== asked.current) return;
        const projects = every ? res.projects : [{ project: projectId, name: state.project?.name, columns: state.project?.columns ?? [], groups: res.groups }];
        setFound({ projectId, scope, projects });
        setError(null);
      } catch (err) {
        if (ask === asked.current) setError(err.message);
      } finally {
        if (ask === asked.current) setBusy(false);
      }
    }, 200);
    return () => clearTimeout(timer);
  }, [query, projectId, short, scope]);

  // The first result is the one Enter opens, as Spotlight does when its own actions change.
  useEffect(() => {
    const list = document.getElementById(LIST);
    for (const el of list?.querySelectorAll('[data-selected]') ?? []) el.removeAttribute('data-selected');
    const first = list?.querySelector('[data-action]');
    first?.setAttribute('data-selected', 'true');
    store.updateState((s) => ({ ...s, selected: first ? 0 : -1 }));
  }, [found]);

  // Each project's kinds that found something, in the page's order.
  const shown = found && found.projectId === projectId && found.scope === scope && !short ? found.projects : [];
  const groups = shown.flatMap((p) => KINDS.filter((k) => p.groups[k.kind]).map((k) => ({ ...k, p })));
  let empty = null;
  if (short) empty = 'Type a word or two: each must be there, whatever its case and accents.';
  else if (error) empty = error;
  // Until the first answer, or one that found nothing, the line says it is looking.
  else if (busy && !groups.length) empty = 'Searching…';
  else if (found && !groups.length) empty = every ? 'Nothing in your projects holds every word.' : `Nothing in ${state.project?.name ?? 'this project'} holds every word.`;

  return (
    <Spotlight.Root
      store={store}
      query={query}
      onQueryChange={setQuery}
      shortcut="mod + K"
      size={680}
      // On a phone, near the top, with room below it to tap and close it.
      yOffset={phone ? 12 : 80}
      // Spotlight's own classes for its dialog, which its Modal does not take by itself: without
      // them the dialog scrolls besides its list. It grows with the results, the list scrolling
      // past the window's height.
      classNames={{ root: Spotlight.classes.root, content: Spotlight.classes.content, body: Spotlight.classes.body }}
    >
      <Spotlight.Search
        aria-label={every ? 'Search every project' : 'Search the project'}
        placeholder={every ? 'Search every project' : `Search ${state.project?.name ?? 'the project'}`}
        leftSection={<IconSearch size={20} />}
        rightSection={busy ? <Loader size="xs" /> : null}
      />
      {state.projects.length > 1 && (
        <Group px="md" py={6} className="kb-search-scope">
          <SegmentedControl
            size="xs"
            aria-label="Where to search"
            value={scope}
            onChange={setScope}
            data={[
              { value: 'project', label: state.project?.name ?? 'This project' },
              { value: 'all', label: 'Every project' },
            ]}
          />
        </Group>
      )}
      <Spotlight.ActionsList id={LIST}>
        {groups.map(({ kind, label, Icon, open, p }) => {
          const { total, items } = p.groups[kind];
          return (
            <Spotlight.ActionsGroup key={`${p.project}:${kind}`} label={`${every ? `${p.name} · ` : ''}${label} · ${total}`}>
              {items.map((item) => (
                <Spotlight.Action key={item.key ?? item.id} className="kb-search-action" onClick={() => openIn(p.project, open, item)}>
                  <Group gap="sm" wrap="nowrap" align="flex-start">
                    <Icon size={18} className="kb-search-icon kb-flex-none" />
                    <Box className="kb-search-body">
                      <Group gap={6} wrap="nowrap">
                        {item.key && (
                          <Text span size="xs" className="kb-search-dim kb-flex-none">
                            {item.key}
                          </Text>
                        )}
                        <Text span size="sm" fw={500} truncate="end" className="kb-search-title">
                          <Marked text={item.title} marks={item.marks} />
                        </Text>
                        <Standing kind={kind} item={item} columns={p.columns ?? []} />
                      </Group>
                      {item.snippet && (
                        <Text size="xs" lineClamp={2} className="kb-search-dim">
                          <Marked text={item.snippet.text} marks={item.snippet.marks} />
                        </Text>
                      )}
                      {item.byMeaning && (
                        <Text size="xs" className="kb-search-dim">
                          Near in meaning · {Math.round(item.score * 100)}%
                        </Text>
                      )}
                    </Box>
                  </Group>
                </Spotlight.Action>
              ))}
              {total > items.length && (
                <Text size="xs" className="kb-search-dim kb-search-more">
                  {total - items.length} more: another word narrows them.
                </Text>
              )}
            </Spotlight.ActionsGroup>
          );
        })}
        {empty && <Spotlight.Empty>{empty}</Spotlight.Empty>}
      </Spotlight.ActionsList>
      {!phone && (
        <Spotlight.Footer>
          <Group gap="xs" className="kb-search-dim">
            <Kbd size="xs">↑</Kbd>
            <Kbd size="xs">↓</Kbd>
            <Text span size="xs">
              to move,
            </Text>
            <Kbd size="xs">Enter</Kbd>
            <Text span size="xs">
              to open,
            </Text>
            <Kbd size="xs">Esc</Kbd>
            <Text span size="xs">
              to close
            </Text>
          </Group>
        </Spotlight.Footer>
      )}
    </Spotlight.Root>
  );
}
