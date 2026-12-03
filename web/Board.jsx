import { ActionIcon, Badge, Box, Button, Card, ColorSwatch, Group, Menu, Paper, Stack, Text, Tooltip, UnstyledButton } from '@mantine/core';
import {
  IconCheck,
  IconChecklist,
  IconChevronDown,
  IconChevronRight,
  IconDots,
  IconGitCommit,
  IconHandStop,
  IconMessage,
  IconRepeat,
  IconRobot,
  IconTrash,
} from '@tabler/icons-react';
import dayjs from 'dayjs';
import { repeatText } from '../core/board.mjs';
import { useEffect, useRef, useState } from 'react';
import { openNewProject } from './NewProject.jsx';
import { askWaitingOn, waitingText } from './WaitingOn.jsx';
import {
  acceptCards,
  byOrder,
  canWrite,
  cardByKey,
  columnFolded,
  columns,
  DONE_SHOWN,
  drag,
  foldColumn,
  foldGroup,
  formatDay,
  groupFolded,
  keyNumber,
  message,
  openCard,
  patchCards,
  problemCount,
  reloadProject,
  setCardsAside,
  showAllDone,
  state,
  tagOf,
  toast,
  visible,
} from './legacy.js';
import { statusColor, tagColor, useBoardState } from './store.js';

// What an empty standard column says (MI-102): how cards come to it, and who moves them.
const EMPTY_COLUMN = {
  proposed: 'Cards agents propose land here, for you to accept into To do or set aside.',
  todo: 'Cards you accept wait here, in your order, for an agent to take them.',
  doing: 'An agent moves a card here when it starts on it.',
  waiting: 'When an agent needs you, its card waits here, its question in the comments.',
  done: 'Finished cards land here, their checklist ticked.',
};

/** The cards a card waits on that are not done yet. */
export const waitsOn = (card) => (card.blockedBy ?? []).filter((b) => b.status !== 'done').map((b) => b.key);

/** How near a due day is, for an open card: late, soon (three days or less), or later. */
export function dueState(card, today = dayjs().format('YYYY-MM-DD')) {
  if (!card.due || card.status === 'done') return null;
  if (card.due < today) return 'late';
  return card.due <= dayjs(today).add(3, 'day').format('YYYY-MM-DD') ? 'soon' : 'later';
}
const DUE_COLORS = { late: 'red', soon: 'orange', later: 'gray' };

// What each of a card's icons on the board says (MI-51): the legend's words, and how a card says it.
export const INDICATORS = [
  { id: 'criteria', Icon: IconChecklist, legend: 'Its checklist: how many of what done means are ticked' },
  { id: 'repeat', Icon: IconRepeat, legend: 'It repeats: done, it makes the next one in To do' },
  { id: 'blocked', Icon: IconHandStop, legend: 'It waits on other cards, not done yet' },
  { id: 'claim', Icon: IconRobot, legend: 'An agent is on it' },
  { id: 'comments', Icon: IconMessage, legend: 'Its comments' },
  { id: 'github', Icon: IconGitCommit, legend: 'Its commits and pull requests on GitHub' },
];

/** A card's icons on the board, each with its words: what the icon shows, a tap, and a screen reader say. */
export function indicators(card) {
  const ticked = card.criteria?.filter((c) => c.done).length ?? 0;
  const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
  return [
    card.criteria?.length > 0 && { id: 'criteria', count: `${ticked}/${card.criteria.length}`, words: `Done when: ${ticked} of ${card.criteria.length} ticked`, all: ticked === card.criteria.length },
    card.repeat && { id: 'repeat', words: `Repeats ${repeatText(card.repeat)}` },
    waitsOn(card).length > 0 && { id: 'blocked', words: `Waits on ${waitsOn(card).join(', ')}` },
    card.claim && { id: 'claim', words: `An agent is on it: ${card.claim.holder}` },
    card.comments > 0 && { id: 'comments', count: card.comments, words: plural(card.comments, 'comment') },
    card.links > 0 && { id: 'github', count: card.links, words: `${card.links} on GitHub: commits and pull requests` },
  ]
    .filter(Boolean)
    .map((one) => ({ ...one, Icon: INDICATORS.find((i) => i.id === one.id).Icon }));
}

// The pointer of the last press on a card's icon: a tap says the icon's words and leaves the card shut.
let pressedBy = null;

/**
 * A column's cards in board order, in segments (MI-66): a card alone, or the cards of one group
 * together, at the place of its first; a group with one card in the column is a card alone.
 */
export function segments(cards) {
  const count = new Map();
  for (const c of cards) if (c.group) count.set(c.group, (count.get(c.group) ?? 0) + 1);
  const out = [];
  const blocks = new Map();
  for (const c of cards) {
    if (count.get(c.group) > 1) {
      if (!blocks.has(c.group)) {
        blocks.set(c.group, { group: c.group, cards: [] });
        out.push(blocks.get(c.group));
      }
      blocks.get(c.group).cards.push(c);
    } else out.push({ card: c });
  }
  return out;
}

const flat = (segs) => segs.flatMap((s) => s.cards ?? [s.card]);

// How many tints the groups go around (web/app.css: [data-tint]).
const TINTS = 6;

/**
 * Each group's tint (MI-79), 0 to TINTS - 1: the project's groups in the order they first appeared
 * (the lowest card number of each), around the tints. So a group keeps its tint as others come, has
 * the same one in every column, and two made one after the other differ.
 */
export function groupTints(cards) {
  const first = new Map();
  for (const c of cards) {
    if (!c.group) continue;
    const n = keyNumber(c.key);
    if (!first.has(c.group) || n < first.get(c.group)) first.set(c.group, n);
  }
  const inOrder = [...first].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]));
  return new Map(inOrder.map(([group], i) => [group, i % TINTS]));
}

/**
 * Cards moved into a column, before a card of it or at its end (null): a card, or a group's cards
 * in their order (MI-66). Their new status and orders; nothing when they are there already. A
 * group's later cards that lie past the next card or group (an agent moved one to the bottom) are
 * brought back between their group's first card and it, so that the column reads in order.
 */
export async function moveCards(keys, status, before) {
  const moving = keys.map(cardByKey).filter(Boolean);
  if (!moving.length) return;
  // Into Waiting, whom they wait on (MI-72); none moves if that is called off.
  let waitingOn;
  if (status === 'waiting' && moving.some((c) => c.status !== 'waiting')) {
    waitingOn = await askWaitingOn(moving);
    if (waitingOn === null) return;
  }
  // Every card of the column, those a filter hides too: a drop lands before a card in sight, or after them all.
  const column = state.cards.filter((c) => c.status === status).sort(byOrder);
  const segs = segments(column.filter((c) => !keys.includes(c.key)));
  const display = flat(segs);
  const at = before ? display.findIndex((c) => c.key === before) : -1;
  const index = at === -1 ? display.length : at;
  const then = display.map((c) => c.key);
  then.splice(index, 0, ...moving.map((c) => c.key));
  const now = flat(segments(column)).map((c) => c.key);
  if (moving.every((c) => c.status === status) && now.join(' ') === then.join(' ')) return;
  const order = new Map(display.map((c) => [c.key, c.order]));
  const changed = new Set();
  segs.forEach((seg, i) => {
    if (!seg.cards || !segs[i + 1]) return;
    const next = segs[i + 1];
    const limit = order.get((next.cards?.[0] ?? next.card).key);
    const past = seg.cards.findIndex((c) => order.get(c.key) >= limit);
    if (past < 1) return;
    const from = order.get(seg.cards[past - 1].key);
    const rest = seg.cards.slice(past);
    rest.forEach((c, j) => {
      order.set(c.key, from + ((limit - from) * (j + 1)) / (rest.length + 1));
      changed.add(c.key);
    });
  });
  const lo = index > 0 ? order.get(display[index - 1].key) : null;
  const hi = index < display.length ? order.get(display[index].key) : null;
  const n = moving.length;
  moving.forEach((c, i) => {
    const between = lo !== null && hi !== null ? lo + ((hi - lo) * (i + 1)) / (n + 1) : null;
    order.set(c.key, between ?? (lo !== null ? lo + 1000 * (i + 1) : hi !== null ? hi - 1000 * (n - i) : 1000 * (i + 1)));
    changed.add(c.key);
  });
  const moved = new Set(keys);
  const into = (key) => ({ status, order: order.get(key), ...(waitingOn !== undefined && cardByKey(key)?.status !== 'waiting' ? { waitingOn } : {}) });
  return patchCards([...changed].map((key) => ({ key, patch: moved.has(key) ? into(key) : { order: order.get(key) } })));
}

/**
 * What a card moves among within its column (MI-51, MI-66): its group's cards, when it is one of
 * a group there; else the column's cards and groups, a group as one.
 */
function neighbours(card) {
  const segs = segments(state.cards.filter((c) => c.status === card.status).sort(byOrder));
  const block = segs.find((s) => s.cards?.some((c) => c.key === card.key));
  if (block) {
    const next = segs[segs.indexOf(block) + 1];
    return { units: block.cards.map((c) => [c.key]), after: next ? (next.cards?.[0] ?? next.card).key : null };
  }
  return { units: segs.map((s) => (s.cards ?? [s.card]).map((c) => c.key)), after: null };
}

/**
 * Moves a card within its column (MI-51), from its menu and by keyboard: to the top, up one, down
 * one, or to the bottom; within its group when it is one of a group there (MI-66). Answers nothing
 * when it is there already.
 */
export function moveInColumn(key, where) {
  const card = cardByKey(key);
  if (!card) return;
  const { units, after } = neighbours(card);
  const current = units.findIndex((u) => u.includes(key));
  const others = units.filter((_, i) => i !== current);
  const index = { top: 0, up: Math.max(0, current - 1), down: Math.min(others.length, current + 1), bottom: others.length }[where];
  if (index === undefined || index === current) return;
  return moveCards([key], card.status, index < others.length ? others[index][0] : after);
}

/** Where a card stands among what it moves among in its column: whether it is first, and whether it is last. */
export function placeInColumn(card) {
  const { units } = neighbours(card);
  const at = units.findIndex((u) => u.includes(card.key));
  return { first: at === 0, last: at === units.length - 1 };
}

export function Board() {
  const state = useBoardState();
  if (state.error && !state.project) return <Empty title="The board cannot load" text={message(new Error(state.error))} />;
  // A new account's first screen: the way on is here, not only the + of the sidebar (MI-77).
  if (!state.projectId) return <Empty title="No projects yet" text="Projects shared with you show here too." action={{ label: 'New project', run: openNewProject }} />;
  if (!state.project) return null;
  return (
    <Box className="kb-board">
      {columns().map((column) => (
        <Column key={column.id} column={column} />
      ))}
    </Box>
  );
}

function Empty({ title, text, action }) {
  return (
    <Paper withBorder radius="md" p="xl" className="kb-empty">
      <Text fw={600}>{title}</Text>
      <Text c="dimmed" size="sm">
        {text}
      </Text>
      {action && (
        <Button mt="md" onClick={action.run}>
          {action.label}
        </Button>
      )}
    </Paper>
  );
}

/** The keys of what is dragged: a card, or a group's cards (MI-66). */
const dragged = () => drag.group?.keys ?? (drag.key ? [drag.key] : []);

/** The group of what is dragged: a group's, or a card's own. */
const draggedGroup = () => drag.group?.name ?? cardByKey(drag.key)?.group ?? '';

/**
 * Where a drop at y lands in a list: before which card that stays (null: at its end). Among a
 * group's cards only when what is dragged is of that group; else before or after the group as a
 * whole (MI-66).
 */
function landing(list, y) {
  const out = dragged();
  const group = draggedGroup();
  const middle = (el) => {
    const r = el.getBoundingClientRect();
    return r.top + r.height / 2;
  };
  for (const seg of list.children) {
    if (seg.dataset.key !== undefined) {
      if (!out.includes(seg.dataset.key) && y < middle(seg)) return seg.dataset.key;
    } else if (seg.dataset.group !== undefined) {
      const keys = seg.dataset.keys.split(' ').filter((k) => !out.includes(k));
      if (!keys.length) continue;
      if (seg.dataset.group === group) {
        const inside = [...seg.querySelectorAll('[data-key]')].find((el) => !out.includes(el.dataset.key) && y < middle(el));
        if (inside) return inside.dataset.key;
      } else if (y < middle(seg)) return keys[0];
    }
  }
  return null;
}

/** The drag is over: the reloads held back meanwhile (reloadProject) go through. */
function endDrag() {
  drag.key = null;
  drag.group = null;
  drag.dropped = false;
  if (drag.reloadPending) {
    drag.reloadPending = false;
    reloadProject();
  }
}

function Column({ column }) {
  const state = useBoardState();
  const list = useRef(null);
  // Where what is dragged would land: before which card (null: at the end), or nowhere.
  const [marker, setMarker] = useState(null);
  useEffect(() => {
    const clear = () => setMarker(null);
    document.addEventListener('dragend', clear);
    return () => document.removeEventListener('dragend', clear);
  }, []);

  const all = state.cards.filter((c) => c.status === column.id).sort(byOrder);
  let shown = all.filter(visible);
  const filtered = shown.length !== all.length;
  const hidden = column.id === 'done' && !state.showAllDone ? Math.max(0, shown.length - DONE_SHOWN) : 0;
  if (hidden) shown = shown.slice(0, DONE_SHOWN);
  const fewer = column.id === 'done' && state.showAllDone && shown.length > DONE_SHOWN;

  const done = column.id === 'done';
  // Minimized (MI-82): its head alone, a thin strip where the columns stand side by side.
  const folded = columnFolded(column.id);
  const tints = groupTints(state.cards);
  // The marker goes before the card a drop would land before: within a group only when what is dragged is of it.
  const into = marker ? draggedGroup() : null;
  const mark = (key) => marker?.before === key && <Box key="marker" className="kb-marker" aria-hidden="true" />;
  const items = segments(shown).flatMap((seg) =>
    seg.card
      ? [mark(seg.card.key), <CardItem key={seg.card.key} card={seg.card} done={done} tint={tints.get(seg.card.group)} />]
      : [
          seg.group !== into && mark(seg.cards[0].key),
          <GroupBlock key={`group:${seg.group}`} column={column} group={seg.group} cards={seg.cards} tint={tints.get(seg.group)}>
            {seg.cards.flatMap((c) => [seg.group === into && mark(c.key), <CardItem key={c.key} card={c} done={done} grouped />])}
          </GroupBlock>,
        ],
  );
  if (marker && marker.before === null) items.push(<Box key="marker" className="kb-marker" aria-hidden="true" />);

  return (
    <Paper
      component="section"
      aria-label={column.label}
      radius="md"
      p={8}
      className="kb-column"
      data-folded={folded || undefined}
      data-over={marker != null || undefined}
      onDragOver={(e) => {
        if (!drag.key) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        // Minimized, it shows no card to land before: what is dropped goes to its end.
        const before = folded ? null : landing(list.current, e.clientY);
        if (marker?.before !== before) setMarker({ before });
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setMarker(null);
      }}
      onDrop={(e) => {
        e.preventDefault();
        const keys = dragged();
        const before = folded ? null : landing(list.current, e.clientY);
        setMarker(null);
        // Dropped in another column, the card's element leaves this one at once, and the browser's
        // dragend goes to an element no longer in the page: the drag ends here, once the move is
        // saved, so that a reload held back meanwhile does not show the card where it was.
        drag.dropped = true;
        Promise.resolve(keys.length && moveCards(keys, column.id, before)).finally(endDrag);
      }}
    >
      <Group gap={8} wrap="nowrap" className="kb-column-head">
        <ColorSwatch color={`var(--mantine-color-${statusColor(column)}-6)`} size={9} withShadow={false} />
        {column.note ? (
          <Tooltip label={column.note} events={{ hover: true, focus: true, touch: true }} multiline maw={240} withinPortal>
            <Text fw={600} size="sm" className="kb-column-name" tabIndex={0} aria-description={column.note}>
              {column.label}
            </Text>
          </Tooltip>
        ) : (
          <Text fw={600} size="sm" className="kb-column-name">
            {column.label}
          </Text>
        )}
        <Badge size="xs" variant="light" color="gray" radius="sm" className="kb-flex-none">
          {filtered ? `${shown.length + hidden}/${all.length}` : all.length}
        </Badge>
        <ActionIcon
          variant="subtle"
          color="gray"
          size="sm"
          className="kb-column-fold"
          aria-expanded={!folded}
          aria-label={`${column.label}: ${folded ? 'show its cards' : 'minimize'}`}
          title={folded ? 'Show its cards' : 'Minimize'}
          onClick={() => foldColumn(column.id, !folded)}
        >
          {folded ? <IconChevronRight size={14} /> : <IconChevronDown size={14} />}
        </ActionIcon>
      </Group>
      {!folded && (
        <>
          <Stack gap={6} ref={list} className="kb-list">
            {shown.length ? items : <Text className="kb-list-empty">{filtered ? 'No matching cards' : (EMPTY_COLUMN[column.id] ?? 'Nothing here')}</Text>}
            {!shown.length && marker && <Box className="kb-marker" aria-hidden="true" />}
          </Stack>
          {hidden > 0 && (
            <Button variant="subtle" color="gray" size="xs" fullWidth mt={6} onClick={() => showAllDone(true)}>
              Show {hidden} more
            </Button>
          )}
          {fewer && (
            <Button variant="subtle" color="gray" size="xs" fullWidth mt={6} onClick={() => showAllDone(false)}>
              Show fewer
            </Button>
          )}
        </>
      )}
    </Paper>
  );
}

/**
 * A group's cards in a column (MI-66), under a head with its name and how many: folded at first
 * (MI-99), a click shows them or folds them again, a drag of the head moves them all, and its menu moves them to a column (in
 * Proposed, accepts them all or sets them all aside). Behind them, the group's own tint (MI-79).
 */
function GroupBlock({ column, group, cards, tint, children }) {
  const [dragging, setDragging] = useState(false);
  const folded = groupFolded(column.id, group);
  const keys = cards.map((c) => c.key);
  return (
    <Box className="kb-group" data-group={group} data-keys={keys.join(' ')} data-tint={tint} data-dragging={dragging || undefined}>
      <Group
        gap={2}
        wrap="nowrap"
        className="kb-group-head"
        draggable={canWrite()}
        onDragStart={(e) => {
          drag.key = keys[0];
          drag.group = { name: group, keys };
          drag.started += 1;
          e.dataTransfer.setData('text/plain', group);
          e.dataTransfer.effectAllowed = 'move';
          requestAnimationFrame(() => setDragging(true));
        }}
        onDragEnd={() => {
          setDragging(false);
          if (!drag.dropped) endDrag();
        }}
      >
        <UnstyledButton className="kb-group-toggle" aria-expanded={!folded} aria-label={`${group}: ${keys.length} cards, ${folded ? 'folded' : 'shown'}`} onClick={() => foldGroup(column.id, group, !folded)}>
          {folded ? <IconChevronRight size={14} className="kb-flex-none" /> : <IconChevronDown size={14} className="kb-flex-none" />}
          <Text span size="xs" fw={600} className="kb-group-name" title={group}>
            {group}
          </Text>
          <Badge size="xs" variant="light" color="gray" radius="sm" className="kb-flex-none">
            {keys.length}
          </Badge>
        </UnstyledButton>
        {canWrite() && <GroupMenu column={column} group={group} keys={keys} />}
      </Group>
      {!folded && (
        <Stack gap={6} className="kb-group-cards">
          {children}
        </Stack>
      )}
    </Box>
  );
}

function GroupMenu({ column, group, keys }) {
  const others = columns().filter((c) => c.id !== column.id);
  return (
    <Menu position="bottom-end" withinPortal shadow="md" width={220}>
      <Menu.Target>
        <ActionIcon variant="subtle" color="gray" size="sm" aria-label={`${group}: what to do with its cards`} title="Move the group">
          <IconDots size={14} />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>
        {column.id === 'proposed' && (
          <>
            <Menu.Item leftSection={<IconCheck size={15} />} onClick={() => acceptCards(keys)}>
              Accept all
            </Menu.Item>
            <Menu.Item color="red" leftSection={<IconTrash size={15} />} onClick={() => setCardsAside(keys)}>
              Set aside all
            </Menu.Item>
            <Menu.Divider />
          </>
        )}
        <Menu.Label>Move its {keys.length} cards to</Menu.Label>
        {others.map((c) => (
          <Menu.Item key={c.id} leftSection={<ColorSwatch color={`var(--mantine-color-${statusColor(c)}-6)`} size={9} withShadow={false} />} onClick={() => moveCards(keys, c.id, null)}>
            {c.label}
          </Menu.Item>
        ))}
      </Menu.Dropdown>
    </Menu>
  );
}

function CardItem({ card, done, grouped, tint }) {
  const [dragging, setDragging] = useState(false);
  const problems = card.problems.length;
  const tag = tagOf(card.tag);
  const icons = indicators(card);
  const due = dueState(card);
  // The card says what its badges and icons show, since a screen reader reads a button by its label.
  const waiting = waitingText(card);
  const said = [
    problems && problemCount(problems),
    waiting,
    due && `${due === 'late' ? 'late: was due' : 'due'} ${formatDay(card.due)}`,
    ...icons.map((i) => i.words),
  ].filter(Boolean);
  return (
    <Card
      component="article"
      withBorder
      radius="md"
      padding={0}
      className="kb-card"
      tabIndex={0}
      role="button"
      draggable={canWrite()}
      data-key={card.key}
      data-dragging={dragging || undefined}
      data-warn={problems > 0 || undefined}
      aria-label={`${card.key}: ${card.title}${said.length ? `. ${said.join('; ')}` : ''}`}
      onClick={() => openCard(card.key)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openCard(card.key);
        }
      }}
      onDragStart={(e) => {
        drag.key = card.key;
        drag.started += 1;
        e.dataTransfer.setData('text/plain', card.key);
        e.dataTransfer.effectAllowed = 'move';
        // Drawn faded once the browser has its picture of the card.
        requestAnimationFrame(() => setDragging(true));
      }}
      onDragEnd={() => {
        setDragging(false);
        // A drop on a column ends the drag once its move is saved: this is for a drop anywhere else.
        if (!drag.dropped) endDrag();
      }}
    >
      <Group gap={6} className="kb-card-top">
        <Text className="kb-key">{card.key}</Text>
        {tag ? (
          <Badge size="xs" variant="light" color={tagColor(tag.color)} radius="sm">
            {tag.label}
          </Badge>
        ) : (
          card.tag && (
            <Badge size="xs" variant="light" color="gray" radius="sm">
              {card.tag}
            </Badge>
          )
        )}
        {problems > 0 && (
          <Badge size="xs" variant="light" color="red" radius="sm" title={card.problems.join('\n')}>
            {problemCount(problems)}
          </Badge>
        )}
        {dueState(card) && (
          <Badge size="xs" variant="light" color={DUE_COLORS[dueState(card)]} radius="sm" title={dueState(card) === 'late' ? 'Late' : 'Due'}>
            {formatDay(card.due)}
          </Badge>
        )}
        <Group gap={8} wrap="nowrap" className="kb-card-links" aria-hidden="true">
          {icons.map((i) => (
            <Group
              key={i.id}
              gap={2}
              wrap="nowrap"
              className={`kb-card-${i.id}`}
              data-all={i.all || undefined}
              title={i.words}
              onPointerDown={(e) => {
                pressedBy = e.pointerType;
              }}
              onClick={(e) => {
                // A tap says its words; a click opens the card, which the title says them in.
                if (pressedBy !== 'touch') return;
                e.stopPropagation();
                toast(i.words);
              }}
            >
              <i.Icon size={13} />
              {i.count !== undefined && (
                <Text span size="xs">
                  {i.count}
                </Text>
              )}
            </Group>
          ))}
        </Group>
      </Group>
      <Text size="sm" fw={500} className="kb-card-title" c={done ? 'dimmed' : undefined}>
        {card.title}
      </Text>
      {waiting && (
        <Text size="xs" c="dimmed" className="kb-card-waiting">
          {waiting}
        </Text>
      )}
      {card.group && !grouped && (
        <Text size="xs" c="dimmed" className="kb-card-group" data-tint={tint}>
          {card.group}
        </Text>
      )}
    </Card>
  );
}
