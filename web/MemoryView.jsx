import { ActionIcon, Alert, Anchor, Badge, Box, Button, Center, Code, Group, Loader, Modal, NumberInput, Paper, Progress, Select, Stack, Tabs, Text, Title, Typography, UnstyledButton } from '@mantine/core';
import { IconArrowDown, IconArrowUp, IconChevronDown, IconChevronRight, IconFileText, IconInfoCircle, IconLayoutBoard, IconListCheck, IconPlugConnected, IconPlus, IconSchema } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { CURRENT_STATE, MEMORY_BUDGET, TIERS, countTokens } from '../core/board.mjs';
import { AdrBadge } from './adrs.jsx';
import { createDocument, opening } from './documents.js';
import { Grid } from './grid.jsx';
import { NewDocumentModal } from './NewDocument.jsx';
import { IconDecision, IconMemory, IconReviewFinding } from './icons.js';
import { api, canWrite, formatInstant, isOwner, message, projectUrl, reloadProject, toast } from './legacy.js';
import { markdown } from './markdown.js';
import { go } from './route.js';
import { ChangesTab } from './MemoryChanges.jsx';
import { useBoardState } from './store.js';
import { SummarizeButton, summaries, summarize } from './summaries.jsx';
import { linked, PageTitle } from './explain.jsx';

/** A size in characters, as a person reads it: 940, 1.7k, 66k. */
const chars = (n) => (n < 1000 ? String(n) : `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)}k`);
/** A tool's answer as the agent reads it (cloud/mcp.mjs, toolText). */
const toolText = (value) => JSON.stringify(value, null, 2);
const sum = (items, size) => items.reduce((n, x) => n + size(x), 0);
/** The indexes beside the core (ADR-28), as the page names them. */
const TIER_LABELS = { decisions: 'Decisions', entities: 'Entities', documents: 'Documents of Files', skills: 'Skills' };
/** A part of the memory's budget, as a person reads it: 12%, or under 1%. */
const percent = (part) => (part > 0 && part < 0.01 ? 'under 1%' : `${Math.round(part * 100)}%`);

/** The memory's order or budget, its owners' (MEMORY in core/board.mjs); the project read again. */
async function saveMemory(fields) {
  await api('PATCH', projectUrl(), { memory: fields });
  await reloadProject();
}

// The brief first: what the agents know, in words (MI-47); then what an agent receives, whole.
const TABS = [
  ['brief', 'What agents know'],
  ['receives', 'What an agent receives'],
  ['card', 'Taking a card'],
  ['asks', 'When it asks'],
  ['changes', 'Changes'],
];

/**
 * What an agent gets of the project (GET /api/projects/<id>/memory), through the same tools it
 * calls: what every session reads before it starts, what taking a card adds, and what it reads
 * only when it asks; and what changed in its memory, by whom, with an undo (MemoryChanges.jsx).
 */
export function MemoryView({ tab = 'brief' }) {
  const s = useBoardState();
  const p = s.project;
  // The changes of the memory since the user last looked, as the Dashboard counts them.
  const unseen = (s.inbox?.memory ?? []).find((m) => m.project === p.id)?.changes ?? 0;
  const [view, setView] = useState(null);
  const [error, setError] = useState(null);
  // Read again whenever the project is (every change on the board reads it again).
  useEffect(() => {
    let gone = false;
    api('GET', `/api/projects/${encodeURIComponent(p.id)}/memory`)
      .then((v) => {
        if (gone) return;
        setView(v);
        setError(null);
      })
      .catch((err) => !gone && setError(message(err)));
    return () => {
      gone = true;
    };
  }, [p]);

  return (
    <Box className="kb-adrs kb-memory">
      <Box className="kb-intro">
        <PageTitle
          explain={`What the agents working on ${p.name} know of it: its memory, as a brief; then what an agent gets, as the tools give it: what every session reads before it starts, what taking a card adds, and what it reads only when it asks; and what changed in its memory, by whom.`}
        >
          Memory
        </PageTitle>
      </Box>
      {error ? (
        <Text c="red" size="sm" mt="lg">
          {error}
        </Text>
      ) : !view ? (
        <Center py={80}>
          <Loader size="sm" />
        </Center>
      ) : (
        <>
          {unseen > 0 && tab !== 'changes' && (
            <Alert variant="light" color="primary" icon={<IconMemory size={16} />} py={8} mt="sm">
              <Text size="sm">
                {unseen === 1 ? 'One change' : `${unseen} changes`} to the memory since you last looked.{' '}
                <Anchor component="button" type="button" size="sm" onClick={() => go(p.id, 'memory', 'changes')}>
                  See what changed
                </Anchor>
              </Text>
            </Alert>
          )}
          <Tabs value={TABS.some(([id]) => id === tab) ? tab : 'brief'} onChange={(next) => go(p.id, 'memory', next)} keepMounted={false} mt="md">
            <Tabs.List>
              {TABS.map(([id, label]) => (
                <Tabs.Tab
                  key={id}
                  value={id}
                  rightSection={
                    id === 'changes' && unseen > 0 ? (
                      <Badge size="xs" variant="filled" color="primary" radius="sm">
                        {unseen}
                      </Badge>
                    ) : null
                  }
                >
                  {label}
                </Tabs.Tab>
              ))}
            </Tabs.List>
            <Tabs.Panel value="brief" pt="lg">
              <BriefTab view={view} />
            </Tabs.Panel>
            <Tabs.Panel value="receives" pt="lg">
              <Notes view={view} />
              <Box mt="md">
                <SessionTab view={view} />
              </Box>
            </Tabs.Panel>
            <Tabs.Panel value="card" pt="lg">
              <CardTab view={view} />
            </Tabs.Panel>
            <Tabs.Panel value="asks" pt="lg">
              <AsksTab view={view} />
            </Tabs.Panel>
            <Tabs.Panel value="changes" pt="lg">
              <ChangesTab />
            </Tabs.Panel>
          </Tabs>
        </>
      )}
    </Box>
  );
}

/** A document's first lines, as words: its Markdown's marks left out, its title too. */
function firstLines(body, name) {
  const lines = String(body ?? '')
    .split('\n')
    .map((l) => l.replace(/^\s*(#{1,6}|[-*+]|\d+\.|>)\s*/, '').replace(/[*_`]/g, '').trim())
    .filter((l) => l && l.toLowerCase() !== String(name).toLowerCase());
  const text = lines.join(' ');
  return text.length > 220 ? `${text.slice(0, 219)}…` : text;
}

/**
 * The memory as a brief (MI-47; it builds on MI-12): what the project's agents know of it, in
 * words. Current state in full and open, with the ways to add to the memory (a new document of
 * Memory, or a summary of a document or decision); each other document of Memory by its title
 * and first lines, opened in place; each decision kept always in memory in a line. What does not
 * fit in what agents read first is said in words, with a link to the order. No tool's name and
 * no count of characters: those are What an agent receives.
 */
function BriefTab({ view }) {
  const s = useBoardState();
  const p = s.project;
  const glance = view.project.answer;
  const folder = s.folders.find((f) => f.name.toLowerCase() === 'memory');
  const current = folder && s.documents.find((d) => d.folder === folder.id && d.name === CURRENT_STATE.name);
  // In the order get_project gives them, its owners'.
  const rank = new Map((view.order ?? []).map((ref, i) => [ref, i]));
  const ordered = (list, ref) => [...list].sort((a, b) => (rank.get(ref(a)) ?? rank.size) - (rank.get(ref(b)) ?? rank.size));
  const documents = ordered(glance.memory ?? [], (d) => d.id).filter((d) => d.id !== current?.id);
  const decisions = ordered(glance.decisionsInMemory ?? [], (a) => a.key);
  const cut = [...(glance.memory ?? []), ...decisions].filter((x) => !('body' in x)).length;
  const order = (
    <Anchor component="button" type="button" size="sm" onClick={() => go(p.id, 'memory', 'receives')}>
      {isOwner() ? 'Set what goes first' : 'See what goes first'}
    </Anchor>
  );
  return (
    <Stack gap="lg">
      {view.access.memory === false && (
        <Alert variant="light" color="orange" icon={<IconInfoCircle size={16} />} py={8}>
          <Text size="sm">{linked('Its owners keep Memory from agents (Settings → Agents): the agents know none of what follows.')}</Text>
        </Alert>
      )}
      <Brief view={view} />
      {cut > 0 && (
        <Alert variant="light" color="orange" icon={<IconInfoCircle size={16} />} py={8}>
          <Text size="sm">
            {cut === 1 ? 'One of them does' : `${cut} of them do`} not fit in what agents read before their work: they know {cut === 1 ? 'its name' : 'their names'}{' '}
            alone, and read the rest only when they ask. {order}
          </Text>
        </Alert>
      )}
      <Box>
        <Title order={3} size="h5" mb="xs">
          The rest of its memory
        </Title>
        {documents.length ? (
          <Stack gap="xs">
            {documents.map((d) => (
              <Item
                key={d.id}
                icon={<IconMemory size={16} />}
                title={d.name}
                meta={'body' in d ? firstLines(d.body, d.name) || 'Empty.' : 'Past what agents read first: they know its name alone.'}
                open={() => go(p.id, 'document', d.id)}
              >
                {'body' in d && <Markdown text={d.body} />}
              </Item>
            ))}
          </Stack>
        ) : (
          <Text size="sm" c="dimmed">
            Nothing besides {CURRENT_STATE.name} yet: write what the next session needs to know in a new document of Memory.
          </Text>
        )}
      </Box>
      <Box>
        <Title order={3} size="h5" mb="xs">
          Decisions it keeps always in mind
        </Title>
        {view.access.decisions === false ? (
          <Text size="sm" c="dimmed">
            {linked('Its owners keep Decisions from agents (Settings → Agents): the agents know none of them.')}
          </Text>
        ) : decisions.length ? (
          <Stack gap={4}>
            {decisions.map((a) => (
              <Group key={a.key} gap={8} wrap="nowrap">
                <Anchor component="button" type="button" size="sm" className="kb-flex-none" onClick={() => go(p.id, 'adr', Number(a.key.slice(4)))}>
                  {a.key}
                </Anchor>
                <Text size="sm" truncate="end" className="kb-grow">
                  {a.title}
                </Text>
                {!('body' in a) && (
                  <Text size="xs" c="orange" className="kb-flex-none">
                    its name alone
                  </Text>
                )}
              </Group>
            ))}
          </Stack>
        ) : (
          <Text size="sm" c="dimmed">
            None yet. {isOwner() ? 'You keep' : 'Its owners keep'} an accepted decision always in memory from its page.
          </Text>
        )}
      </Box>
    </Stack>
  );
}

/**
 * The memory's brief (MI-12): its document Current state, open above the rest, and the ways to
 * add to the memory from here: a new document of Memory, or a summary of a document or decision.
 */
function Brief({ view }) {
  const s = useBoardState();
  const p = s.project;
  const writable = canWrite();
  const folder = s.folders.find((f) => f.name.toLowerCase() === 'memory');
  const current = folder && s.documents.find((d) => d.folder === folder.id && d.name === CURRENT_STATE.name);
  // Its text as get_project gives it, while it fits in the budget.
  const given = current && (view.project.answer.memory ?? []).find((d) => d.id === current.id);
  const [creating, setCreating] = useState(false);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const createCurrent = async () => {
    setBusy(true);
    try {
      const doc = await createDocument(CURRENT_STATE.name, CURRENT_STATE.body, folder.id);
      opening.edit = doc.id;
      go(p.id, 'document', doc.id);
    } catch (err) {
      toast(message(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Paper withBorder radius="md" p="md" className="kb-memory-brief">
      <Group gap="sm" justify="space-between" wrap="wrap">
        <Title order={2} size="h4">
          {CURRENT_STATE.name}
        </Title>
        {writable && (
          <Group gap="xs">
            <Button size="xs" variant="light" leftSection={<IconPlus size={14} />} onClick={() => setCreating(true)}>
              New memory
            </Button>
            {summaries() && (
              <Button size="xs" variant="light" leftSection={<IconMemory size={14} />} onClick={() => setAdding(true)}>
                Add from Files
              </Button>
            )}
          </Group>
        )}
      </Group>
      {current ? (
        <>
          {given && 'body' in given ? <Markdown text={given.body} /> : <Text size="sm" c="dimmed" mt="xs">It does not fit in what agents read first: they know its name alone.</Text>}
          <Anchor component="button" type="button" size="sm" onClick={() => go(p.id, 'document', current.id)}>
            {writable ? 'Open it to write' : 'Open it'}
          </Anchor>
        </>
      ) : (
        <Group gap="sm" mt="xs" wrap="wrap">
          <Text size="sm" c="dimmed" className="kb-grow">
            What matters now, in a few lines, which every session reads first: this project has no document {CURRENT_STATE.name} in Memory yet.
          </Text>
          {writable && folder && (
            <Button size="xs" loading={busy} onClick={createCurrent}>
              Create {CURRENT_STATE.name}
            </Button>
          )}
        </Group>
      )}
      <NewDocumentModal opened={creating} folder={folder?.id ?? null} onClose={() => setCreating(false)} />
      {adding && <AddToMemory onClose={() => setAdding(false)} />}
    </Paper>
  );
}

/** Brings a document of Files into the memory, as a model's summary of it; a decision is in the index by its gist (MI-160). */
function AddToMemory({ onClose }) {
  const s = useBoardState();
  const model = summaries();
  const folder = s.folders.find((f) => f.name.toLowerCase() === 'memory');
  const groups = [
    { group: 'Files', items: s.documents.filter((d) => d.folder !== folder?.id).map((d) => ({ value: `document:${d.id}`, label: d.name })) },
  ].filter((g) => g.items.length);
  const [picked, setPicked] = useState(null);
  const [busy, setBusy] = useState(false);
  const add = async () => {
    setBusy(true);
    const [kind, id] = picked.split(/:(.*)/s);
    const doc = await summarize(kind, id);
    setBusy(false);
    if (doc) onClose();
  };
  return (
    <Modal opened onClose={onClose} title="Add to the memory" size="md" centered>
      <Text size="sm" c="dimmed">
        {model.model} writes what the next session needs to know of it, as a document of Memory that names its source and says when the source changed since. Its
        text goes to {model.provider}.
      </Text>
      <Select
        mt="sm"
        aria-label="What to add"
        placeholder="A document of Files, or an accepted decision"
        searchable
        data={groups}
        value={picked}
        onChange={setPicked}
        nothingFoundMessage="Nothing of that name"
      />
      <Group justify="flex-end" gap="xs" mt="md">
        <Button variant="default" size="xs" onClick={onClose}>
          Cancel
        </Button>
        <Button size="xs" loading={busy} disabled={!picked} onClick={add}>
          Summarize into memory
        </Button>
      </Group>
    </Modal>
  );
}

/** What the owner should know of the memory as it is: none, kept from agents, or past the budget. */
function Notes({ view }) {
  const glance = view.project.answer;
  const notes = [];
  if (view.access.memory === false) notes.push('Its owners keep Memory from agents (Settings → Agents): no document of Memory goes to them.');
  const cut = (glance.memory ?? []).filter((d) => !('body' in d)).length + (glance.decisionsInMemory ?? []).filter((a) => !('body' in a)).length;
  if (cut) {
    notes.push(
      `${cut === 1 ? 'One item' : `${cut} items`} of the memory ${cut === 1 ? 'does' : 'do'} not fit in its limit of ${chars(view.budget)} tokens (the core) or ${chars(TIERS.brief)} (the brief): agents get the name and its description, not the text. ${isOwner() ? 'Move what matters most up, or raise the budget.' : 'Its owners set the order and the budget.'}`,
    );
  }
  // Summaries of decisions, from before the index (MI-160): the owner deletes them.
  const decisionSummaries = (glance.memory ?? []).filter((d) => d.summaryOf?.adr).map((d) => d.name);
  if (decisionSummaries.length) {
    notes.push(
      `${decisionSummaries.length === 1 ? 'One document of Memory is a summary' : `${decisionSummaries.length} documents of Memory are summaries`} of a decision (${decisionSummaries.join(', ')}): the memory gives every accepted decision by its gist now, so ${decisionSummaries.length === 1 ? 'it repeats it' : 'they repeat them'} and take${decisionSummaries.length === 1 ? 's' : ''} the core's room. Delete ${decisionSummaries.length === 1 ? 'it' : 'them'} on ${decisionSummaries.length === 1 ? 'its' : 'their'} page.`,
    );
  }
  if (!view.access.decisions) notes.push('Its owners keep Decisions from agents: no ADR goes to them, not even one kept always in memory.');
  if (!notes.length) return null;
  return (
    <Stack gap={6} mt="sm">
      {notes.map((note) => (
        <Alert key={note} variant="light" color="orange" icon={<IconInfoCircle size={16} />} py={8}>
          <Text size="sm">{linked(note)}</Text>
        </Alert>
      ))}
    </Stack>
  );
}

function SessionTab({ view }) {
  const p = useBoardState().project;
  const owner = isOwner();
  const glance = view.project.answer;
  const memory = glance.memory ?? [];
  const decisions = glance.decisionsInMemory ?? [];
  // The order a move asked for, shown until the memory is read again.
  const [moved, setMoved] = useState(null);
  useEffect(() => setMoved(null), [view]);
  // Both in the order get_project gives them, its owners': a document by its id, an ADR by its key.
  const rank = new Map((moved ?? view.order ?? []).map((ref, i) => [ref, i]));
  // Its text, when it fits in the budget.
  const text = (x) => ('body' in x ? { body: x.body } : {});
  const items = [...memory.map((d) => ({ ref: d.id, document: d, ...text(d) })), ...decisions.map((a) => ({ ref: a.key, adr: a, ...text(a) }))].sort(
    (a, b) => (rank.get(a.ref) ?? rank.size) - (rank.get(b.ref) ?? rank.size),
  );
  const move = async (i, by) => {
    const order = items.map((x) => x.ref);
    [order[i], order[i + by]] = [order[i + by], order[i]];
    setMoved(order);
    try {
      await saveMemory({ order });
    } catch (err) {
      setMoved(null);
      toast(message(err));
    }
  };
  const rules = sum(view.rules, (r) => r.size);
  const known = sum(items, (x) => x.body?.length ?? 0);
  // The core's tokens: the brief, Current state, has a limit of its own.
  const isBrief = (x) => x.document?.name === CURRENT_STATE.name;
  const tokens = (x) => countTokens(x.body ?? '');
  const coreTokens = sum(items.filter((x) => !isBrief(x)), tokens);
  const briefTokens = sum(items.filter(isBrief), tokens);
  const rest = Math.max(0, view.project.size - known);
  const total = rules + view.project.size;
  const share = (n) => (total ? (n / total) * 100 : 0);
  const arrows = (i, name) =>
    owner && items.length > 1 ? (
      <Group gap={0} wrap="nowrap" className="kb-flex-none">
        <ActionIcon variant="subtle" color="gray" size="sm" aria-label={`Move ${name} up`} disabled={i === 0} onClick={() => move(i, -1)}>
          <IconArrowUp size={14} />
        </ActionIcon>
        <ActionIcon variant="subtle" color="gray" size="sm" aria-label={`Move ${name} down`} disabled={i === items.length - 1} onClick={() => move(i, 1)}>
          <IconArrowDown size={14} />
        </ActionIcon>
      </Group>
    ) : null;
  const pastBudget = (
    <Badge size="sm" variant="light" color="orange" radius="sm" className="kb-flex-none">
      Name only: past the budget
    </Badge>
  );
  const size = (x) => 'body' in x && (isBrief(x) ? `${chars(tokens(x))} tokens, ${percent(tokens(x) / TIERS.brief)} of the brief’s limit` : `${chars(tokens(x))} tokens, ${percent(tokens(x) / view.budget)} of the core’s limit`);
  return (
    <Stack gap="lg">
      <Paper withBorder radius="md" p="md">
        <Text size="sm">
          Every session reads about <b>{chars(total)}</b> characters of Mem-Island before it starts: <b>{chars(known)}</b> of them are the project’s memory.
        </Text>
        <Progress.Root size="lg" mt="sm" aria-label="What a session reads, by kind">
          <Progress.Section value={share(rules)} color="gray.6" title={`How to work with Mem-Island: ${chars(rules)}`} />
          <Progress.Section value={share(rest)} color="gray.4" title={`The project at a glance: ${chars(rest)}`} />
          <Progress.Section value={share(known)} color="primary" title={`The project’s memory: ${chars(known)}`} />
        </Progress.Root>
        <Group gap="lg" mt={8}>
          <Legend color="rules" label="How to work with Mem-Island" size={rules} />
          <Legend color="glance" label="The project at a glance" size={rest} />
          <Legend color="memory" label="Its memory" size={known} />
        </Group>
      </Paper>

      <Paper withBorder radius="md" p="md">
        <Text size="sm">
          get_project gives the core in full up to its limit of <b>{chars(view.budget)}</b> tokens: <b>{chars(coreTokens)}</b> of it ({percent(coreTokens / view.budget)}) are used. The brief,
          Current state, has a limit of its own of <b>{chars(TIERS.brief)}</b> tokens: <b>{chars(briefTokens)}</b> are used.
        </Text>
        <Progress.Root size="md" mt="sm" aria-label="The memory’s budget, by item">
          {items
            .filter((x) => 'body' in x && !isBrief(x))
            .map((x) => (
              <Progress.Section
                key={x.ref}
                value={(tokens(x) / view.budget) * 100}
                color="primary"
                className="kb-budget-part"
                title={`${x.document?.name ?? `${x.adr.key} ${x.adr.title}`}: ${chars(tokens(x))} tokens`}
              />
            ))}
        </Progress.Root>
        {owner && <Budget budget={view.budget} />}
      </Paper>

      {view.tiers?.length > 0 && (
        <Paper withBorder radius="md" p="md" className="kb-memory-tiers">
          <Text size="sm">Beside the core, get_project gives indexes, each within a limit of its own: a session reads what each names, and opens the rest when it needs it.</Text>
          <Stack gap="xs" mt="sm">
            {view.tiers.map((t) => (
              <Box key={t.name}>
                <Text size="xs">
                  {TIER_LABELS[t.name] ?? t.name}: <b>{chars(t.tokens)}</b> of {chars(t.limit)} tokens, {t.items} named{t.more ? `, ${t.more} more past it` : ''}
                </Text>
                <Progress size="sm" mt={2} value={Math.min(100, (t.tokens / t.limit) * 100)} color={t.more ? 'orange' : 'primary'} aria-label={`${TIER_LABELS[t.name] ?? t.name}: ${chars(t.tokens)} of ${chars(t.limit)} tokens`} />
              </Box>
            ))}
          </Stack>
        </Paper>
      )}

      <Section
        title="What it knows of the project"
        about={`The documents of the folder Memory, and the accepted decisions kept always in memory: get_project gives them in this order, each in full while it fits in the budget; one that does not goes by its name, and those after it still go in full if they fit. ${owner ? 'Move one up or down to change what goes first.' : 'Its owners set the order.'}`}
      >
        {items.map((x, i) =>
          x.document ? (
            <Item
              key={x.ref}
              icon={<IconMemory size={16} />}
              title={x.document.name}
              meta={[
                x.document.summaryOf && `a summary of ${x.document.summaryOf.adr ?? x.document.summaryOf.name ?? 'a document deleted since'}`,
                `updated ${formatInstant(x.document.updated)}`,
                size(x),
              ]
                .filter(Boolean)
                .join(' · ')}
              badge={
                <>
                  {!('body' in x) && pastBudget}
                  {x.document.summaryOf?.status && <AdrBadge adr={{ status: x.document.summaryOf.status }} />}
                  {x.document.behind && (
                    <Badge size="sm" variant="light" color="orange" radius="sm" className="kb-flex-none">
                      Behind its source
                    </Badge>
                  )}
                  {x.document.mayBeOutOfDate && (
                    <Badge size="sm" variant="light" color="orange" radius="sm" className="kb-flex-none" title={`Since ${x.document.mayBeOutOfDate.join('; ')}`}>
                      May be out of date
                    </Badge>
                  )}
                  {x.document.summaryOf?.adr && (
                    <Badge size="sm" variant="light" color="orange" radius="sm" className="kb-flex-none" title="The memory gives every accepted decision by its gist now: delete this summary on its page.">
                      A summary of a decision
                    </Badge>
                  )}
                  {x.document.behind && !x.document.summaryOf.adr && x.document.summaryOf.name && (
                    <SummarizeButton
                      kind={x.document.summaryOf.adr ? 'adr' : 'document'}
                      id={x.document.summaryOf.adr ? x.document.summaryOf.adr.slice(4) : x.document.summaryOf.document}
                      again
                    />
                  )}
                </>
              }
              tools={arrows(i, x.document.name)}
              open={() => go(p.id, 'document', x.document.id)}
            >
              {'body' in x && <Markdown text={x.body} />}
            </Item>
          ) : (
            <Item
              key={x.ref}
              icon={<IconDecision size={16} />}
              title={`${x.adr.key} ${x.adr.title}`}
              meta={['kept always in memory', size(x)].filter(Boolean).join(' · ')}
              badge={!('body' in x) && pastBudget}
              tools={arrows(i, x.adr.key)}
              open={() => go(p.id, 'adr', Number(x.adr.key.slice(4)))}
            >
              {'body' in x && <Markdown text={x.body} />}
            </Item>
          ),
        )}
        {!items.length && (
          <Text size="sm" c="dimmed">
            Nothing: agents start knowing this project only by its name, its columns and the names of its documents. Write what the next session needs to know in
            documents of the folder Memory, or keep an accepted decision always in memory.
          </Text>
        )}
      </Section>

      <Section title="The project at a glance" about="get_project’s whole answer, the memory in it: the project’s name and columns, the names of its documents, its skills.">
        <Item icon={<IconPlugConnected size={16} />} title="get_project" meta={`${chars(view.project.size)} characters`}>
          <Raw text={toolText(glance)} />
        </Item>
      </Section>

      <Section
        title="How to work with Mem-Island"
        about="The same for every project but its name and settings: the MCP server’s instructions reach an agent when it connects, and the board’s file and lines are in a repository on the project once init has written them."
      >
        {view.rules.map((r) => (
          <Item key={r.name} icon={<IconListCheck size={16} />} title={r.name} meta={`${chars(r.size)} characters`}>
            <Raw text={r.text} />
          </Item>
        ))}
      </Section>
    </Stack>
  );
}

/** The cards an agent may take: not proposed and not done, the board's order. */
function takeable(s) {
  const columns = s.project.columns.map((c) => c.id);
  return s.cards
    .filter((c) => c.status !== 'proposed' && c.status !== 'done')
    .sort((a, b) => columns.indexOf(a.status) - columns.indexOf(b.status) || a.order - b.order);
}

function CardTab({ view }) {
  const s = useBoardState();
  const p = s.project;
  const cards = view.access.tasks ? takeable(s) : [];
  // The first of To do, as next_card takes it, unless another is picked.
  const [key, setKey] = useState(() => (cards.find((c) => c.status === 'todo') ?? cards[0])?.key ?? null);
  const [taken, setTaken] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (!key) return undefined;
    let gone = false;
    setError(null);
    // The card shown stays until the next one comes, so that a change on the board does not blink it.
    api('GET', `/api/projects/${encodeURIComponent(p.id)}/memory?card=${encodeURIComponent(key)}`)
      .then((v) => !gone && setTaken(v.card))
      .catch((err) => !gone && setError(message(err)));
    return () => {
      gone = true;
    };
  }, [key, p]);

  if (!view.access.tasks) {
    return (
      <Text size="sm" c="dimmed">
        Its owners keep Tasks from agents ({linked('Settings → Agents')}): no agent takes a card of this project.
      </Text>
    );
  }
  if (!cards.length) {
    return (
      <Text size="sm" c="dimmed">
        No card to take: every card is done or proposed.
      </Text>
    );
  }
  const added = taken ? taken.steps.size + taken.card.size + sum(taken.adrs, (a) => a.size) + sum(taken.entities ?? [], (e) => e.size) : 0;
  return (
    <Stack gap="lg">
      <Select
        label="The card"
        description="What an agent reads when it takes it, with work_on or next_card, beside what every session reads."
        data={cards.map((c) => ({ value: c.key, label: `${c.key} ${c.title}` }))}
        value={key}
        onChange={(next) => next && setKey(next)}
        allowDeselect={false}
        searchable
        maw={560}
      />
      {error ? (
        <Text c="red" size="sm">
          {error}
        </Text>
      ) : taken?.key !== key ? (
        <Center py={40}>
          <Loader size="sm" />
        </Center>
      ) : (
        <>
          <Paper withBorder radius="md" p="md">
            <Text size="sm">
              Taking {taken.key} adds about <b>{chars(added)}</b> characters. On its way an agent may read more: the documents the card names, and what related finds
              about its subject.
            </Text>
          </Paper>
          <Section title={`What taking ${taken.key} reads`} about="The steps the agent follows, the card in full (its text, criteria, comments and commits), the decisions it carries out, and the entities it is about.">
            <Item icon={<IconListCheck size={16} />} title={taken.steps.name} meta={`${chars(taken.steps.size)} characters`}>
              <Raw text={taken.steps.text} />
            </Item>
            <Item icon={<IconLayoutBoard size={16} />} title={`get_card ${taken.key}`} meta={`${chars(taken.card.size)} characters`}>
              <Raw text={toolText(taken.card.answer)} />
            </Item>
            {taken.adrs.map((a) => (
              <Item key={a.answer.key} icon={<IconDecision size={16} />} title={`get_adr ${a.answer.key} ${a.answer.title}`} meta={`${a.answer.status} · ${chars(a.size)} characters`}>
                <Raw text={toolText(a.answer)} />
              </Item>
            ))}
            {!taken.adrs.length && view.access.decisions && (
              <Text size="sm" c="dimmed">
                It carries out no decision.
              </Text>
            )}
            {(taken.entities ?? []).map((e) => (
              <Item key={e.answer.id} icon={<IconSchema size={16} />} title={`get_entity ${e.answer.name}`} meta={`${e.answer.kind ? `${e.answer.kind} · ` : ''}${chars(e.size)} characters`}>
                <Raw text={toolText(e.answer)} />
              </Item>
            ))}
          </Section>
        </>
      )}
    </Stack>
  );
}

function AsksTab({ view }) {
  const p = useBoardState().project;
  const { documents, decisions, cards, reviews } = view.asks;
  const kept = (
    <Text size="sm" c="dimmed">
      Kept from agents ({linked('Settings → Agents')}).
    </Text>
  );
  const unkept = decisions?.filter((a) => a.status === 'accepted').length ?? 0;
  return (
    <Stack gap="lg">
      <Text size="sm" c="dimmed" className="kb-desc">
        On the board, but in no session’s start: an agent reads it when it asks (get_document, get_adr, get_board, list_findings) or when related brings it up.
        get_project names the documents and counts the cards; the rest it has to look for.
      </Text>

      <Section title="Documents" count={documents?.length} about={documents ? `${chars(sum(documents, (d) => d.size ?? 0))} characters in all, outside the folder Memory.` : ''}>
        {!documents ? (
          kept
        ) : documents.length ? (
          <Grid
            records={documents}
            onOpen={(d) => go(p.id, 'document', d.id)}
            columns={[
              {
                accessor: 'name',
                title: 'Document',
                render: (d) => (
                  <Group gap={6} wrap="nowrap">
                    <IconFileText size={14} className="kb-flex-none" />
                    <Text size="sm">{d.name}</Text>
                  </Group>
                ),
              },
              { accessor: 'folder', title: 'Folder', wide: true, render: (d) => <Text size="xs" c="dimmed">{d.folder}</Text> },
              { accessor: 'size', title: 'Characters', textAlign: 'right', noWrap: true, sortBy: (d) => d.size ?? 0, render: (d) => chars(d.size ?? 0) },
            ]}
          />
        ) : (
          <Text size="sm" c="dimmed">
            None: every document is in Memory.
          </Text>
        )}
      </Section>

      <Section
        title="Decisions"
        count={decisions?.length}
        about={decisions ? (unkept ? `${unkept} accepted, not kept always in memory: an agent reads one when a card carries it out, or when it asks.` : 'Those not kept always in memory.') : ''}
      >
        {!decisions
          ? kept
          : decisions.length > 0 && (
              <Grid
                records={decisions}
                idAccessor="key"
                onOpen={(a) => go(p.id, 'adr', a.number)}
                customRowAttributes={(a) => ({ 'data-status': a.status })}
                columns={[
                  { accessor: 'key', title: 'ADR', noWrap: true, sortBy: (a) => a.number, render: (a) => <Text className="kb-key">{a.key}</Text> },
                  { accessor: 'title', title: 'Decision', render: (a) => <Text size="sm">{a.title}</Text> },
                  {
                    accessor: 'status',
                    title: 'Status',
                    noWrap: true,
                    render: (a) => (
                      <Badge size="sm" variant="light" color="gray" radius="sm">
                        {a.status}
                      </Badge>
                    ),
                  },
                ]}
              />
            )}
        {decisions && !decisions.length && (
          <Text size="sm" c="dimmed">
            None outside memory.
          </Text>
        )}
      </Section>

      <Section title="Cards" about="get_project counts them; get_board gives their titles, get_card one in full.">
        {!cards ? (
          kept
        ) : (
          <Group gap={6}>
            {cards.map((c) => (
              <Badge key={c.id} size="md" variant="light" color="gray" radius="sm" leftSection={<IconLayoutBoard size={12} />}>
                {c.label} {c.cards}
              </Badge>
            ))}
          </Group>
        )}
      </Section>

      <Section title="Reviews" about="list_reviews: an agent reads a review, never its findings, which stay its reviewer's own.">
        {!reviews ? (
          kept
        ) : (
          <Group gap={6}>
            <IconReviewFinding size={16} />
            <Text size="sm">
              {reviews.reviews} {reviews.reviews === 1 ? 'review' : 'reviews'}, {reviews.findings} {reviews.findings === 1 ? 'finding' : 'findings'}
            </Text>
          </Group>
        )}
      </Section>
    </Stack>
  );
}

function Legend({ color, label, size }) {
  return (
    <Group gap={6} wrap="nowrap">
      <Box className="kb-memory-swatch" data-color={color} />
      <Text size="xs" c="dimmed">
        {label}: {chars(size)}
      </Text>
    </Group>
  );
}

function Section({ title, about, count, children }) {
  return (
    <Box>
      <Group gap={8} mb={2}>
        <Title order={4}>{title}</Title>
        {count > 0 && (
          <Badge size="sm" variant="light" radius="sm">
            {count}
          </Badge>
        )}
      </Group>
      {about && (
        <Text size="xs" c="dimmed" mb="xs">
          {about}
        </Text>
      )}
      <Stack gap={6}>{children}</Stack>
    </Box>
  );
}

/** The memory's budget, for its owners to change. */
function Budget({ budget }) {
  const [value, setValue] = useState(budget);
  const [saving, setSaving] = useState(false);
  useEffect(() => setValue(budget), [budget]);
  const valid = Number.isInteger(value) && value >= MEMORY_BUDGET.min && value <= MEMORY_BUDGET.max;
  const save = async () => {
    setSaving(true);
    try {
      await saveMemory({ budget: value });
      toast('Saved');
    } catch (err) {
      toast(message(err));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Group gap="sm" mt="md" align="flex-end">
      <NumberInput
        label="The core’s limit"
        description={`In tokens, between ${MEMORY_BUDGET.min.toLocaleString('en')} and ${MEMORY_BUDGET.max.toLocaleString('en')}: more is more memory, and more for every session to read.`}
        value={value}
        min={MEMORY_BUDGET.min}
        max={MEMORY_BUDGET.max}
        step={1_000}
        thousandSeparator=","
        allowDecimal={false}
        onChange={(next) => setValue(typeof next === 'number' ? next : NaN)}
        className="kb-memory-budget"
      />
      <Button size="sm" disabled={!valid || value === budget} loading={saving} onClick={save}>
        Save
      </Button>
    </Group>
  );
}

/** One thing the agent reads: its name and size, its text shown when opened, and its page. */
function Item({ icon, title, meta, badge = null, tools = null, open = null, children }) {
  const [shown, setShown] = useState(false);
  const has = Boolean(children);
  return (
    <Paper withBorder radius="md" className="kb-memory-item">
      <Group gap="sm" wrap="nowrap" className="kb-memory-head">
        <UnstyledButton className="kb-memory-toggle kb-grow" onClick={() => has && setShown((o) => !o)} aria-expanded={has ? shown : undefined} disabled={!has}>
          <Group gap="sm" wrap="nowrap">
            <Box className="kb-flex-none kb-memory-chevron">{has ? shown ? <IconChevronDown size={14} /> : <IconChevronRight size={14} /> : null}</Box>
            <Box className="kb-flex-none kb-memory-icon">{icon}</Box>
            <Box className="kb-grow">
              <Text size="sm" fw={500} className="kb-memory-title">
                {title}
              </Text>
              {meta && (
                <Text size="xs" c="dimmed">
                  {meta}
                </Text>
              )}
            </Box>
          </Group>
        </UnstyledButton>
        {badge}
        {open && (
          <Anchor component="button" type="button" size="xs" className="kb-flex-none" onClick={open}>
            Open
          </Anchor>
        )}
        {tools}
      </Group>
      {shown && <Box className="kb-memory-text">{children}</Box>}
    </Paper>
  );
}

function Markdown({ text }) {
  return text.trim() ? (
    // markdown() escapes the text first and allows only a small, safe subset.
    <Typography className="kb-doc-body">
      <div dangerouslySetInnerHTML={{ __html: markdown(text, { headingOffset: 1 }) }} />
    </Typography>
  ) : (
    <Text size="sm" c="dimmed">
      Empty.
    </Text>
  );
}

function Raw({ text }) {
  return (
    <Code block className="kb-memory-raw">
      {text}
    </Code>
  );
}
