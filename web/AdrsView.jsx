import {
  ActionIcon,
  Alert,
  Anchor,
  Badge,
  Box,
  Button,
  Center,
  Group,
  Loader,
  Menu,
  Modal,
  MultiSelect,
  Paper,
  Progress,
  SegmentedControl,
  Select,
  Stack,
  Switch,
  Text,
  Textarea,
  TextInput,
  Title,
  Tooltip,
  Typography,
} from '@mantine/core';
import { IconAlertTriangle, IconCheck, IconDots, IconDownload, IconHistory, IconPlus, IconRobot, IconTrash, IconX } from '@tabler/icons-react';
import { useMediaQuery } from '@mantine/hooks';
import { useEffect, useRef, useState } from 'react';
import { ALL, AdrCategorySelect, CategoryTree, NONE, categoryOptions, categoryTree } from './AdrCategories.jsx';
import { AdrBadge, adrUrl, opening } from './adrs.jsx';
import { entitiesUrl } from './entities.js';
import { Grid } from './grid.jsx';
import { IconMemory } from './icons.js';
import { SummaryControl } from './summaries.jsx';
import { adrMove, NextMove } from './NextMove.jsx';
import { api, canWrite, columns, formatInstant, isOwner, keyNumber, message, openCard, refreshInbox, reloadProject, render, state, toast } from './legacy.js';
import { markdown } from './markdown.js';
import { RichEditor } from './RichEditor.jsx';
import { useStickyHead } from './sticky.js';
import { go } from './route.js';
import { Signature } from './signature.jsx';
import { useBoardState } from './store.js';
import { PageTitle } from './explain.jsx';

// What a new decision is written under (Michael Nygard's ADRs).
const TEMPLATE = '## Context\n\nWhat calls for a decision, and what weighs on it.\n\n## Decision\n\nWhat is decided.\n\n## Consequences\n\nWhat follows from it, for better and for worse.\n';

const DECIDED = { accepted: 'accepted', rejected: 'rejected', superseded: 'superseded', proposed: 'proposed again' };

/** The project's cards for a picker, by key, without those given. */
const cardOptions = (without = []) =>
  state.cards
    .filter((c) => !without.includes(c.key))
    .sort((a, b) => keyNumber(a.key) - keyNumber(b.key))
    .map((c) => ({ value: c.key, label: `${c.key} ${c.title}` }));

const columnLabel = (status) => columns().find((c) => c.id === status)?.label ?? status;

/** An accepted decision its owners keep always in the project's memory: every agent reads it before it starts. */
function MemoryBadge({ adr }) {
  if (!adr.inMemory || adr.status !== 'accepted') return null;
  return (
    <Badge size="sm" variant="light" color="grape" radius="sm" className="kb-flex-none" leftSection={<IconMemory size={12} />}>
      In memory
    </Badge>
  );
}

// An agent's advice, as the owner reads it: Accept the advice, or Set it aside (MI-53).
const ADVICE = {
  accept: { title: 'Advice: accept it', color: 'green' },
  reject: { title: 'Advice: reject it', color: 'red' },
  memory: { title: 'Advice: keep it always in memory', color: 'grape' },
  gist: { title: 'Advice: its gist', color: 'blue' },
};

// The Cards column sorts by how far a decision's cards carry it out, and Status as decisions go.
const carried = (a) => (a.status !== 'accepted' ? null : a.noCards ? 1 : a.progress.total ? a.progress.done / a.progress.total : 0);
const STANDING = ['proposed', 'accepted', 'superseded', 'rejected'];

/** How far an accepted decision's cards carry it out. */
function Carried({ adr }) {
  if (adr.status !== 'accepted') return null;
  const { done, total, deleted } = adr.progress;
  const warning = deleted > 0 && (
    <Tooltip label={`${deleted} of its cards ${deleted === 1 ? 'was' : 'were'} deleted, and no longer count${deleted === 1 ? 's' : ''}`}>
      <IconAlertTriangle size={15} color="var(--mantine-color-orange-6)" aria-label="Deleted cards" />
    </Tooltip>
  );
  if (adr.noCards) {
    return (
      <Text size="xs" c="dimmed" className="kb-flex-none">
        Needs no cards
      </Text>
    );
  }
  if (!total) {
    return (
      <Group gap={6} wrap="nowrap" className="kb-flex-none">
        {warning}
        <Text size="xs" c="orange">
          No cards yet
        </Text>
      </Group>
    );
  }
  return (
    <Group gap={8} wrap="nowrap" className="kb-flex-none">
      {warning}
      <Progress value={(done / total) * 100} color={done === total ? 'green' : 'primary'} size="sm" w={80} aria-label={`${done} of ${total} cards done`} />
      <Text size="xs" c="dimmed">
        {done}/{total} done
      </Text>
    </Group>
  );
}

/** The project's decisions, oldest first, each with where it stands. */
// Which ADRs the list shows, kept while the page is open: back from one, the list is as it was.
const FILTERS = [
  ['all', 'All'],
  ['proposed', 'Waiting'],
  ['accepted', 'Accepted'],
  ['rejected', 'Rejected'],
  ['superseded', 'Superseded'],
];
let shownStatus = 'all';
// And which category of the tree (MI-93), likewise.
let shownCategory = ALL;

export function AdrsView() {
  const s = useBoardState();
  const p = s.project;
  const [proposing, setProposing] = useState(false);
  const [status, setStatus] = useState(shownStatus);
  const [category, setCategory] = useState(shownCategory);
  const phone = useMediaQuery('(max-width: 48em)', false, { getInitialValueInEffect: false });
  if (!p) return null;
  // The tree of categories on the left filters the grid; a category that is gone shows them all again.
  const tree = categoryTree(s.adrCategories, s.adrs);
  const chosen = category === ALL || (category === NONE ? tree.categories.length > 0 : tree.byId.has(category)) ? category : ALL;
  const within = tree.within(chosen);
  const pick = (value) => {
    shownCategory = value;
    setCategory(value);
  };
  const count = (id) => (id === 'all' ? within.length : within.filter((a) => a.status === id).length);
  // Only the statuses some ADR is in; a filter left empty shows them all again.
  const filters = FILTERS.filter(([id]) => id === 'all' || count(id) > 0);
  const current = filters.some(([id]) => id === status) ? status : 'all';
  const shown = current === 'all' ? within : within.filter((a) => a.status === current);
  // The tree is a column beside the grid; on a phone, where none fits, a select above it.
  const sorted = s.adrs.length > 0 && (tree.categories.length > 0 || canWrite());
  return (
    <Box className="kb-adrs">
      <Group className="kb-intro" justify="space-between" align="flex-start" wrap="nowrap">
        <Box className="kb-grow">
          <PageTitle
            explain={
              <>
                {p.name}: its architectural decisions (ADRs), and how far their cards carry them out. Anyone who may change the project, or their agent,
                proposes one; {isOwner() ? 'you, as its owner, accept' : 'its owners accept'} or reject it here. The categories on the left sort them for
                reading here, and change nothing of a decision.
              </>
            }
          >
            Decisions
          </PageTitle>
        </Box>
        {canWrite() && (
          <Button size="xs" leftSection={<IconPlus size={14} />} className="kb-flex-none" onClick={() => setProposing(true)}>
            Propose
          </Button>
        )}
      </Group>
      {s.adrs.length ? (
        <Box className="kb-adrs-body">
          {sorted && !phone && <CategoryTree tree={tree} value={chosen} onChange={pick} />}
          <Box className="kb-adrs-list">
            {phone && tree.categories.length > 0 && (
              <Select
                mt="sm"
                size="xs"
                aria-label="Category"
                className="kb-adr-category-pick"
                allowDeselect={false}
                data={categoryOptions(tree, { filter: true })}
                value={chosen}
                onChange={(value) => pick(value ?? ALL)}
              />
            )}
            <SegmentedControl
              mt="sm"
              size="xs"
              aria-label="Which decisions"
              className="kb-adr-filter"
              value={current}
              onChange={(value) => {
                shownStatus = value;
                setStatus(value);
              }}
              data={filters.map(([id, label]) => ({ value: id, label: `${label} · ${count(id)}` }))}
            />
            {shown.length ? (
              <Grid
                className="kb-adr-grid"
                records={shown}
                total={within.length}
                idAccessor="number"
                sort={{ columnAccessor: 'key', direction: 'asc' }}
                onOpen={(a) => go(p.id, 'adr', a.number)}
                customRowAttributes={(a) => ({ 'data-status': a.status })}
                columns={[
                  { accessor: 'key', title: 'ADR', noWrap: true, sortBy: (a) => a.number, render: (a) => <Text className="kb-key">{a.key}</Text> },
                  {
                    accessor: 'title',
                    title: 'Decision',
                    phone: 'title',
                    render: (a) => (
                      <>
                        <Text size="sm" fw={500}>
                          {a.title}
                        </Text>
                        {/* What every session reads of it first (ADR-28, MI-159). */}
                        {a.gist && (
                          <Text size="xs" c="dimmed" className="kb-adr-gist">
                            {a.gist}
                          </Text>
                        )}
                      </>
                    ),
                  },
                  { accessor: 'progress', title: 'Cards', wide: true, noWrap: true, sortBy: carried, render: (a) => <Carried adr={a} /> },
                  {
                    accessor: 'status',
                    title: 'Status',
                    noWrap: true,
                    sortBy: (a) => STANDING.indexOf(a.status),
                    render: (a) => (
                      <Group gap={6} wrap="nowrap">
                        <AdrBadge adr={a} />
                        <MemoryBadge adr={a} />
                      </Group>
                    ),
                  },
                  { accessor: 'updated', title: 'Changed', wide: true, noWrap: true, render: (a) => <Text size="xs" c="dimmed">{formatInstant(a.updated)}</Text> },
                ]}
              />
            ) : (
              <Text c="dimmed" size="sm" className="kb-desc">
                {chosen === NONE ? 'Every decision is in a category.' : 'No decisions in this category yet.'}
              </Text>
            )}
          </Box>
        </Box>
      ) : (
        <Text c="dimmed" size="sm" className="kb-desc">
          No decisions yet. An ADR keeps one architectural decision: what called for it, what was decided and what follows. An agent proposes one
          as it works, or anyone who writes here does with Propose; {isOwner() ? 'you, as the owner, accept' : 'the project’s owners accept'} or reject it
          here. Link it to the cards that carry it out, and it shows as implemented once they are done.
        </Text>
      )}
      <ProposeModal opened={proposing} onClose={() => setProposing(false)} />
    </Box>
  );
}

/** A new decision: its title, its cards and what it supersedes; it opens to be written. */
function ProposeModal({ opened, onClose, supersedes = null }) {
  const s = useBoardState();
  const [title, setTitle] = useState('');
  const [gist, setGist] = useState('');
  const [cards, setCards] = useState([]);
  const [replaces, setReplaces] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (opened) {
      setTitle('');
      setGist('');
      setCards([]);
      setReplaces(supersedes ? String(supersedes) : null);
      setError(null);
    }
  }, [opened]);
  const accepted = s.adrs.filter((a) => a.status === 'accepted');
  const propose = async () => {
    if (!title.trim()) {
      setError('Give the decision a title.');
      return;
    }
    setBusy(true);
    try {
      const { adr } = await api('POST', adrUrl(), { title, gist, body: TEMPLATE, cards, ...(replaces ? { supersedes: Number(replaces) } : {}) });
      opening.edit = adr.number;
      await reloadProject();
      onClose();
      go(state.projectId, 'adr', adr.number);
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal opened={opened} onClose={onClose} title={supersedes ? `A decision in place of ADR-${supersedes}` : 'Propose a decision'} centered>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          propose();
        }}
      >
        <Stack gap="sm">
          <TextInput
            label="Title"
            data-autofocus
            placeholder="Keep the vault in Postgres"
            description="The decision, in a line."
            maxLength={200}
            autoComplete="off"
            value={title}
            error={error}
            onChange={(e) => {
              setError(null);
              setTitle(e.currentTarget.value);
            }}
          />
          <TextInput
            label="Gist"
            placeholder="No hostname to the app without Access in front of it"
            description="The rule it states, in one sentence: every session reads it beside the title."
            maxLength={200}
            autoComplete="off"
            value={gist}
            onChange={(e) => setGist(e.currentTarget.value)}
          />
          <MultiSelect label="Cards that carry it out" placeholder="Pick cards" searchable clearable data={cardOptions()} value={cards} onChange={setCards} />
          {accepted.length > 0 && (
            <Select
              label="Supersedes"
              placeholder="Nothing"
              clearable
              data={accepted.map((a) => ({ value: String(a.number), label: `${a.key} ${a.title}` }))}
              value={replaces}
              onChange={setReplaces}
            />
          )}
          <Text size="xs" c="dimmed">
            It starts as proposed, with Context, Decision and Consequences to write.{' '}
            {isOwner() ? 'You accept or reject it once it is written.' : 'The project’s owners accept or reject it.'}
          </Text>
        </Stack>
        <Group justify="flex-end" mt="md" gap="xs">
          <Button variant="default" size="xs" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" size="xs" loading={busy}>
            Propose
          </Button>
        </Group>
      </form>
    </Modal>
  );
}

/**
 * One decision: its text, where it stands and its cards. Its owners decide on it here; anyone
 * who may change the project writes a proposed one and links cards to it.
 */
export function AdrView({ number }) {
  const s = useBoardState();
  const p = s.project;
  const meta = s.adrs.find((a) => a.number === number) ?? null;
  const [adr, setAdr] = useState(null);
  const [missing, setMissing] = useState(false);
  // The title and text being written, while they are.
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  // The reason being written, while the dialog that rejects it is open.
  const [rejecting, setRejecting] = useState(null);
  const [superseding, setSuperseding] = useState(false);
  const [history, setHistory] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const writing = useRef(false);
  writing.current = draft !== null;
  // Its head bar stays in sight as the page scrolls, View and Edit in it, as a document's (MI-69).
  const head = useStickyHead();

  const load = async (projectId = state.projectId) => {
    try {
      const { adr: found } = await api('GET', adrUrl(number, projectId));
      setAdr({ ...found, projectId });
      setMissing(false);
      return found;
    } catch (err) {
      if (err.message === 'adr_not_found') setMissing(true);
      else toast(message(err));
      return null;
    }
  };

  useEffect(() => {
    let gone = false;
    setAdr(null);
    setDraft(null);
    setMissing(false);
    load().then((found) => {
      if (!gone && found && opening.edit === number) setDraft({ title: found.title, gist: found.gist, body: found.body });
      opening.edit = null;
    });
    return () => {
      gone = true;
    };
  }, [number, s.projectId]);

  // Changed elsewhere (another window, an agent, one of its cards moved): read again, unless it
  // is being written here.
  useEffect(() => {
    if (adr && !writing.current) load(adr.projectId);
  }, [meta]);

  if (missing) {
    return (
      <Center py={80}>
        <Text c="dimmed">That decision is no longer here.</Text>
      </Center>
    );
  }
  if (!adr || !p) {
    return (
      <Center py={80}>
        <Loader size="sm" />
      </Center>
    );
  }

  const owner = isOwner();
  const writable = canWrite();
  // A proposed decision is anyone's who may write; once decided, its owners'.
  const mayChange = adr.status === 'proposed' ? writable : owner;
  const linked = adr.cards.map((c) => c.key);
  const openCards = adr.cards.filter((c) => !c.deleted && c.status !== 'done');

  /** Sends a change, and shows the decision as the board now has it. */
  const act = async (method, path, body) => {
    try {
      const { adr: saved } = await api(method, `${adrUrl(number, adr.projectId)}${path}`, body);
      setAdr({ ...saved, projectId: adr.projectId });
      await reloadProject();
      return saved;
    } catch (err) {
      toast(message(err));
      if (err.message === 'adr_changed') await load(adr.projectId);
      return null;
    }
  };
  const decide = (body) => act('POST', '/decision', body);
  // The advice goes; the decision stays as it is (MI-53).
  const setAdviceAside = async () => {
    if (!(await act('DELETE', '/advice'))) return;
    await refreshInbox();
    render();
    toast('The advice is set aside.');
  };
  const link = (body) => act('POST', '/cards', body);
  const changed = Boolean(draft) && (draft.title !== adr.title || draft.gist !== adr.gist || draft.body !== adr.body);
  const save = async () => {
    if (!draft || saving) return;
    if (!changed) return setDraft(null);
    setSaving(true);
    const saved = await act('PATCH', '', { title: draft.title, gist: draft.gist, body: draft.body, base: adr.updated });
    setSaving(false);
    if (saved) setDraft(null);
  };
  // The open cards of a superseded decision go on to the one that took its place.
  const carryOver = async () => {
    const keys = openCards.map((c) => c.key);
    try {
      await api('POST', `${adrUrl(adr.supersededBy, adr.projectId)}/cards`, { add: keys });
      if (owner) await api('POST', `${adrUrl(number, adr.projectId)}/cards`, { remove: keys });
      await reloadProject();
      await load(adr.projectId);
      toast(`${keys.join(', ')} now carr${keys.length === 1 ? 'ies' : 'y'} out ADR-${adr.supersededBy}.`);
    } catch (err) {
      toast(message(err));
    }
  };
  const download = () => {
    const text = `# ${adr.key}: ${adr.title}\n\nStatus: ${adr.status}\n\n${adr.body}\n`;
    const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${adr.key}.md`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const remove = async () => {
    try {
      await api('DELETE', adrUrl(number, adr.projectId));
      setDeleting(false);
      toast(`${adr.key} deleted.`);
      await reloadProject();
      go(adr.projectId, 'adrs');
    } catch (err) {
      toast(message(err));
    }
  };

  const decided = adr.decided && [`${DECIDED[adr.status]} by ${adr.decidedBy || 'someone'}`, formatInstant(adr.decided)].join(' ');
  // Advice the owners have yet to confirm: accept or reject a proposed decision, or keep an accepted one in memory.
  const advice =
    adr.advice &&
    (adr.advice.action === 'gist'
      ? ['proposed', 'accepted'].includes(adr.status) && (adr.gist ?? '') === (adr.advice.from ?? '')
      : adr.advice.action === 'memory'
        ? adr.status === 'accepted' && !adr.inMemory
        : adr.status === 'proposed')
      ? adr.advice
      : null;
  // A gist an agent proposes (MI-157): written as the owner's own change, the advice with it.
  const acceptGist = async () => {
    try {
      const { skipped } = await api('POST', `/api/projects/${encodeURIComponent(adr.projectId)}/adrs/confirm`, { adrs: [number] });
      if (skipped.length) toast('Its gist changed meanwhile: the advice is left as it is.');
      await load(adr.projectId);
      await reloadProject();
      await refreshInbox();
      render();
    } catch (err) {
      toast(message(err));
    }
  };

  return (
    <Box className="kb-adr">
      <Group ref={head} className="kb-adr-head" gap="sm">
        <Anchor component="button" type="button" size="sm" onClick={() => go(p.id, 'adrs')}>
          Decisions
        </Anchor>
        <Text size="sm" c="dimmed">
          /
        </Text>
        <Text className="kb-key">{adr.key}</Text>
        <AdrBadge adr={adr} />
        <MemoryBadge adr={adr} />
        <AdrCategorySelect number={adr.number} tree={categoryTree(s.adrCategories, s.adrs)} />
        <Box className="kb-spacer" />
        {draft && (
          <>
            <Button size="xs" variant="default" onClick={() => setDraft(null)}>
              Cancel
            </Button>
            <Button size="xs" onClick={save} loading={saving} disabled={!changed}>
              Save
            </Button>
          </>
        )}
        {/* Leaving Edit with a change saves it, as a document is saved. */}
        {mayChange && (
          <SegmentedControl
            size="xs"
            value={draft ? 'edit' : 'view'}
            onChange={(next) => (next === 'edit' ? setDraft({ title: adr.title, gist: adr.gist, body: adr.body }) : save())}
            data={[
              { value: 'view', label: 'View' },
              { value: 'edit', label: 'Edit' },
            ]}
          />
        )}
        <SummaryControl kind="adr" id={adr.number} updated={adr.updated} summarizable={false} />
        <Menu position="bottom-end" withinPortal>
          <Menu.Target>
            <ActionIcon variant="subtle" color="gray" aria-label="More">
              <IconDots size={18} />
            </ActionIcon>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Item leftSection={<IconHistory size={14} />} onClick={() => setHistory(true)}>
              Versions ({adr.versions})
            </Menu.Item>
            <Menu.Item leftSection={<IconDownload size={14} />} onClick={download}>
              Download {adr.key}.md
            </Menu.Item>
            {adr.status === 'proposed' && writable && (
              <Menu.Item color="red" leftSection={<IconTrash size={14} />} onClick={() => setDeleting(true)}>
                Delete
              </Menu.Item>
            )}
          </Menu.Dropdown>
        </Menu>
      </Group>

      {draft ? (
        <TextInput
          variant="unstyled"
          aria-label="Title"
          className="kb-doc-name kb-adr-title"
          maxLength={200}
          value={draft.title}
          onChange={(e) => {
            const title = e.currentTarget.value;
            setDraft((d) => ({ ...d, title }));
          }}
        />
      ) : (
        <Title order={1} className="kb-title kb-adr-title">
          {adr.title}
        </Title>
      )}
      {draft ? (
        <TextInput
          variant="unstyled"
          aria-label="Gist"
          placeholder="The rule it states, in one sentence"
          maxLength={200}
          value={draft.gist}
          onChange={(e) => {
            const gist = e.currentTarget.value;
            setDraft((d) => ({ ...d, gist }));
          }}
        />
      ) : (
        adr.gist && (
          <Text size="sm" c="dimmed" mt={2}>
            {adr.gist}
          </Text>
        )
      )}
      <Group gap={4} mt={4} wrap="nowrap">
        <Text size="xs" c="dimmed">
          {[`Proposed ${formatInstant(adr.created)}`, decided, adr.edited && 'its text changed after that'].filter(Boolean).join(' · ')}
        </Text>
        <Signature signed={adr.signed} label="Last change" />
      </Group>
      <NextMove {...adrMove(adr, { owner })} />
      {(adr.supersedes || adr.replacements.some((r) => r.status === 'proposed')) && (
        <Text size="sm" mt={6}>
          {adr.supersedes && (
            <>
              Supersedes{' '}
              <Anchor component="button" type="button" size="sm" onClick={() => go(p.id, 'adr', adr.supersedes)}>
                ADR-{adr.supersedes}
              </Anchor>
              .{' '}
            </>
          )}
          {adr.replacements
            .filter((r) => r.status === 'proposed')
            .map((r) => (
              <span key={r.number}>
                <Anchor component="button" type="button" size="sm" onClick={() => go(p.id, 'adr', r.number)}>
                  {r.key}
                </Anchor>{' '}
                proposes to supersede it.{' '}
              </span>
            ))}
        </Text>
      )}

      {adr.status === 'superseded' && adr.supersededBy && (
        <Alert color="gray" variant="light" mt="md" title={`Superseded by ADR-${adr.supersededBy}`}>
          <Group gap="xs" justify="space-between">
            <Text size="sm">
              <Anchor component="button" type="button" size="sm" onClick={() => go(p.id, 'adr', adr.supersededBy)}>
                Read ADR-{adr.supersededBy}
              </Anchor>
              {openCards.length > 0 && `. ${openCards.length} of its cards ${openCards.length === 1 ? 'is' : 'are'} still open.`}
            </Text>
            {openCards.length > 0 && writable && (
              <Button size="compact-xs" variant="default" onClick={carryOver}>
                Carry {openCards.length === 1 ? 'it' : 'them'} over to ADR-{adr.supersededBy}
              </Button>
            )}
          </Group>
        </Alert>
      )}
      {adr.status === 'rejected' && (
        <Alert color="red" variant="light" mt="md" title="Rejected">
          <Text size="sm">{adr.reason}</Text>
        </Alert>
      )}
      {advice && (
        <Alert
          color="violet"
          variant="light"
          mt="md"
          icon={<IconRobot size={18} />}
          title={`${ADVICE[advice.action]?.title ?? 'Advice'}${advice.action === 'accept' && advice.noCards ? ', needing no cards' : ''}`}
        >
          {advice.action === 'gist' && (
            <>
              <Text size="sm" className="kb-advice-gist">
                {advice.gist}
              </Text>
              <Text size="xs" c="dimmed">
                {adr.gist ? `In place of: ${adr.gist}` : 'It has no gist yet.'}
              </Text>
            </>
          )}
          {advice.reason && <Text size="sm">{advice.reason}</Text>}
          <Group gap={4} mt={4} wrap="nowrap">
            <Text size="xs" c="dimmed">
              {[advice.by, advice.via === 'mcp' && 'through an agent', formatInstant(advice.at)].filter(Boolean).join(' · ')}
            </Text>
            <Signature signed={advice.signed} label="Advice" />
          </Group>
          {owner ? (
            <Group gap="xs" mt="xs">
              <Button
                size="xs"
                color={ADVICE[advice.action]?.color}
                onClick={() =>
                  advice.action === 'gist'
                    ? acceptGist()
                    : decide(
                        advice.action === 'accept'
                          ? { status: 'accepted', ...(advice.noCards ? { noCards: true } : {}) }
                          : advice.action === 'memory'
                            ? { inMemory: true }
                            : { status: 'rejected', reason: advice.reason },
                      )
                }
              >
                Accept the advice
              </Button>
              <Button size="xs" variant="default" onClick={setAdviceAside}>
                Set it aside
              </Button>
            </Group>
          ) : (
            <Text size="xs" mt={4}>
              The project’s owners accept it or set it aside here.
            </Text>
          )}
        </Alert>
      )}

      {owner && adr.status !== 'superseded' ? (
        <Group gap="xs" mt="md" className="kb-adr-decide">
          {adr.status === 'proposed' && (
            <>
              <Button size="xs" color="green" leftSection={<IconCheck size={14} />} onClick={() => decide({ status: 'accepted' })}>
                Accept
              </Button>
              <Button size="xs" variant="default" leftSection={<IconX size={14} />} onClick={() => setRejecting('')}>
                Reject…
              </Button>
            </>
          )}
          {adr.status === 'rejected' && (
            <Button size="xs" variant="default" onClick={() => decide({ status: 'proposed' })}>
              Propose it again
            </Button>
          )}
          {adr.status !== 'rejected' && (
            <Switch size="xs" label="Needs no cards" checked={adr.noCards} onChange={(e) => decide({ noCards: e.currentTarget.checked })} />
          )}
          {adr.status !== 'rejected' && (
            <Switch
              size="xs"
              label={adr.status === 'accepted' ? 'Always in memory' : 'Always in memory, once accepted'}
              title="Every agent reads it with the project’s memory before it starts, whatever it works on."
              checked={adr.inMemory}
              onChange={(e) => decide({ inMemory: e.currentTarget.checked })}
            />
          )}
        </Group>
      ) : (
        adr.status === 'proposed' && (
          <Text size="xs" c="dimmed" mt="md">
            Waiting for the project’s owners to accept or reject it.
          </Text>
        )
      )}

      <Box mt="lg" className="kb-adr-body">
        {draft && adr.status !== 'proposed' && (
          <Text size="xs" c="dimmed" mb="xs">
            It is decided already: the change is kept as a new version. Ctrl+S saves.
          </Text>
        )}
        {draft ? (
          <Box className="kb-adr-editor">
            <RichEditor value={draft.body} onChange={(body) => setDraft((d) => ({ ...d, body }))} onSave={save} autofocus />
          </Box>
        ) : adr.body.trim() ? (
          // markdown() escapes the text first and allows only a small, safe subset.
          <Typography className="kb-doc-body">
            <div dangerouslySetInnerHTML={{ __html: markdown(adr.body, { headingOffset: 1 }) }} />
          </Typography>
        ) : (
          <Text c="dimmed" size="sm">
            Nothing written yet.
          </Text>
        )}
        {adr.status === 'accepted' && writable && !draft && (
          <Group gap="xs" mt="sm">
            <Button size="xs" variant="subtle" onClick={() => setSuperseding(true)}>
              Supersede it…
            </Button>
          </Group>
        )}
      </Box>

      <Box mt="xl" className="kb-adr-cards">
        <Group justify="space-between" gap="sm">
          <Text size="xs" fw={700} c="dimmed" tt="uppercase">
            Cards that carry it out
          </Text>
          <Carried adr={adr} />
        </Group>
        <Stack gap={4} mt={6}>
          {adr.cards.map((c) => (
            <Group key={c.key} gap={8} wrap="nowrap" className="kb-adr-card">
              {c.deleted ? (
                <Text size="sm" c="dimmed" td="line-through" className="kb-flex-none">
                  {c.key}
                </Text>
              ) : (
                <Anchor component="button" type="button" size="sm" className="kb-flex-none" onClick={() => openCard(c.key)}>
                  {c.key}
                </Anchor>
              )}
              <Text size="sm" truncate="end" className="kb-grow" c={c.deleted ? 'dimmed' : undefined}>
                {c.title}
              </Text>
              <Text size="xs" c={c.deleted ? 'orange' : c.status === 'done' ? 'green' : 'dimmed'} className="kb-flex-none">
                {c.deleted ? 'deleted' : columnLabel(c.status)}
              </Text>
              {(adr.status === 'proposed' ? writable : owner) && (
                <ActionIcon size="sm" variant="subtle" color="gray" aria-label={`Take ${c.key} off`} onClick={() => link({ remove: [c.key] })}>
                  <IconX size={14} />
                </ActionIcon>
              )}
            </Group>
          ))}
          {!adr.cards.length && (
            <Text size="sm" c="dimmed">
              {adr.noCards ? 'It needs no cards.' : 'No cards yet.'}
            </Text>
          )}
        </Stack>
        {writable && (adr.status === 'proposed' || adr.status === 'accepted') && (
          <Select
            mt="sm"
            size="xs"
            w={360}
            maw="100%"
            placeholder="Link a card…"
            aria-label="Link a card"
            searchable
            data={cardOptions(linked)}
            value={null}
            onChange={(key) => key && link({ add: [key] })}
          />
        )}
      </Box>

      <AdrEntities
        adr={adr}
        mayAdd={writable && (adr.status === 'proposed' || adr.status === 'accepted')}
        mayRemove={adr.status === 'proposed' ? writable : owner}
        save={(ids) => act('PATCH', '', { entities: ids })}
      />

      <Modal opened={rejecting !== null} onClose={() => setRejecting(null)} title={`Reject ${adr.key}?`} centered>
        <Textarea
          label="Why"
          description="It stays with the decision, so that the same idea does not come back unanswered."
          autosize
          minRows={3}
          data-autofocus
          value={rejecting ?? ''}
          onChange={(e) => setRejecting(e.currentTarget.value)}
        />
        <Group justify="flex-end" mt="md" gap="xs">
          <Button variant="default" size="xs" onClick={() => setRejecting(null)}>
            Cancel
          </Button>
          <Button
            color="red"
            size="xs"
            disabled={!rejecting?.trim()}
            onClick={async () => {
              if (await decide({ status: 'rejected', reason: rejecting })) setRejecting(null);
            }}
          >
            Reject
          </Button>
        </Group>
      </Modal>
      <Modal opened={deleting} onClose={() => setDeleting(false)} title={`Delete ${adr.key}?`} size="sm" centered>
        <Text size="sm">A proposed decision that is not wanted goes away; it is kept in the database.</Text>
        <Group justify="flex-end" mt="md" gap="xs">
          <Button variant="default" size="xs" onClick={() => setDeleting(false)}>
            Keep
          </Button>
          <Button color="red" size="xs" onClick={remove} data-autofocus>
            Delete
          </Button>
        </Group>
      </Modal>
      <ProposeModal opened={superseding} onClose={() => setSuperseding(false)} supersedes={adr.number} />
      {history && <History adr={adr} onClose={() => setHistory(false)} />}
    </Box>
  );
}

const VIA = { page: 'on the page', mcp: 'through an agent', cli: 'from the command line', owner: 'by an import' };

/** Every version of the decision, the latest first, each to read as it was. */
/**
 * The entities a decision is about (MI-87), the project's concepts: each opens its page. Who may
 * write names one more; off a decided one, only its owner takes one, as with its cards. A project
 * with no entity shows nothing of this.
 */
function AdrEntities({ adr, mayAdd, mayRemove, save }) {
  const [all, setAll] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!mayAdd) return undefined;
    let gone = false;
    api('GET', entitiesUrl(adr.projectId))
      .then((d) => !gone && setAll(d.entities))
      .catch(() => !gone && setAll([]));
    return () => {
      gone = true;
    };
  }, [adr.projectId, mayAdd]);
  const named = adr.entities ?? [];
  const ids = named.map((e) => e.id);
  const others = (all ?? []).filter((e) => !ids.includes(e.id));
  const put = async (next) => {
    setBusy(true);
    await save(next);
    setBusy(false);
  };
  if (!named.length && !others.length) return null;
  return (
    <Box mt="xl" className="kb-adr-entities">
      <Text size="xs" fw={700} c="dimmed" tt="uppercase">
        Entities it is about
      </Text>
      <Stack gap={4} mt={6}>
        {named.map((e) => (
          <Group key={e.id} gap={8} wrap="nowrap" className="kb-adr-card">
            <Anchor component="button" type="button" size="sm" className="kb-flex-none" onClick={() => go(adr.projectId, 'entity', e.id)}>
              {e.name}
            </Anchor>
            <Text size="sm" truncate="end" className="kb-grow" c="dimmed">
              {e.line}
            </Text>
            {e.kind && (
              <Text size="xs" c="dimmed" className="kb-flex-none">
                {e.kind}
              </Text>
            )}
            {mayRemove && (
              <ActionIcon size="sm" variant="subtle" color="gray" aria-label={`Take ${e.name} off`} disabled={busy} onClick={() => put(ids.filter((id) => id !== e.id))}>
                <IconX size={14} />
              </ActionIcon>
            )}
          </Group>
        ))}
        {!named.length && (
          <Text size="sm" c="dimmed">
            None yet.
          </Text>
        )}
      </Stack>
      {mayAdd && others.length > 0 && (
        <Select
          mt="sm"
          size="xs"
          w={360}
          maw="100%"
          placeholder="Name an entity…"
          aria-label="Name an entity"
          searchable
          disabled={busy}
          data={others.map((e) => ({ value: e.id, label: e.kind ? `${e.name} · ${e.kind}` : e.name }))}
          value={null}
          onChange={(id) => id && put([...ids, id])}
        />
      )}
    </Box>
  );
}

function History({ adr, onClose }) {
  const [revisions, setRevisions] = useState(null);
  const [shown, setShown] = useState(null);
  useEffect(() => {
    api('GET', `${adrUrl(adr.number, adr.projectId)}/history`)
      .then(({ revisions: found }) => setRevisions(found))
      .catch((err) => {
        toast(message(err));
        setRevisions([]);
      });
  }, [adr.number, adr.updated]);
  return (
    <Modal opened onClose={onClose} title={`${adr.key}: its versions`} size="lg" centered>
      {!revisions ? (
        <Center py="md">
          <Loader size="sm" />
        </Center>
      ) : (
        <Stack gap="xs">
          {revisions.map((r) => (
            <Paper key={r.id} withBorder p="xs" radius="md">
              <Group gap="xs" wrap="nowrap">
                <Text size="sm" fw={500} className="kb-grow" truncate="end">
                  {r.title}
                </Text>
                <AdrBadge adr={{ status: r.status }} size="xs" />
                <Button size="compact-xs" variant="subtle" onClick={() => setShown(shown === r.id ? null : r.id)}>
                  {shown === r.id ? 'Hide' : 'Read'}
                </Button>
              </Group>
              <Group gap={4} wrap="nowrap">
                <Text size="xs" c="dimmed">
                  {[r.by, VIA[r.via] ?? r.via, formatInstant(r.at)].filter(Boolean).join(' · ')}
                </Text>
                <Signature signed={r.signed} label="This version" />
              </Group>
              {shown === r.id && (
                <Typography className="kb-doc-body kb-adr-version">
                  {/* markdown() escapes the text first and allows only a small, safe subset. */}
                  <div dangerouslySetInnerHTML={{ __html: markdown(r.body || '_Nothing written._', { headingOffset: 2 }) }} />
                </Typography>
              )}
            </Paper>
          ))}
        </Stack>
      )}
    </Modal>
  );
}
