import {
  ActionIcon,
  Alert,
  Anchor,
  Box,
  Button,
  Center,
  Checkbox,
  Code,
  Group,
  Loader,
  Menu,
  Modal,
  MultiSelect,
  Paper,
  Select,
  Stack,
  Tabs,
  Text,
  Textarea,
  TextInput,
  Title,
  Tooltip,
  Typography,
  UnstyledButton,
} from '@mantine/core';
import {
  IconAlertTriangle,
  IconArrowBackUp,
  IconBrandGithub,
  IconChevronDown,
  IconChevronRight,
  IconDots,
  IconFilter,
  IconFilterOff,
  IconGitBranch,
  IconGitCommit,
  IconGitPullRequest,
  IconLink,
  IconListCheck,
  IconRobot,
  IconThumbDown,
  IconThumbUp,
  IconTrash,
} from '@tabler/icons-react';
import { useEffect, useRef, useState } from 'react';
import { Grid } from './grid.jsx';
import { IconReviewFinding } from './icons.js';
import { api, canWrite, columns, formatDay, formatInstant, isOwner, keyNumber, message, openCard, projectUrl, reloadProject, state, toast } from './legacy.js';
import { markdown } from './markdown.js';
import { go } from './route.js';
import { ReviewBadge, reviewUrl, SeverityBadge } from './reviews.jsx';
import { Signature } from './signature.jsx';
import { useBoardState } from './store.js';
import { PageTitle } from './explain.jsx';
import { Prompt } from './prompt.jsx';
import { NextMove, reviewMove } from './NextMove.jsx';

const STATUS = {
  untriaged: ['To triage', 'yellow'],
  open: ['Card open', 'blue'],
  resolved: ['Resolved', 'green'],
  rejected: ['Rejected', 'gray'],
  orphaned: ['Card deleted', 'orange'],
};

const columnLabel = (status) => columns().find((c) => c.id === status)?.label ?? status;
const short = (sha) => sha.slice(0, 7);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** What a review looked at: its pull request, branch and commit. */
const target = (r) => [r.pr && `PR #${r.pr}`, r.branch, short(r.commit)].filter(Boolean).join(' · ');

/** The project's live cards for a picker, by key. */
const cardOptions = () =>
  [...state.cards].sort((a, b) => keyNumber(a.key) - keyNumber(b.key)).map((c) => ({ value: c.key, label: `${c.key} ${c.title}` }));

/** How a review's findings stand, in a few words. */
function Counts({ review }) {
  const { untriaged, total } = review.counts;
  return (
    <Text size="xs" c={untriaged ? 'orange' : 'dimmed'} className="kb-flex-none">
      {untriaged ? `${untriaged} to triage` : plural(total, 'finding')}
    </Text>
  );
}

/**
 * The project's code reviews: every finding of them in one table, with filters (Findings), and
 * the reviews themselves, the latest first (Reviews, #<project>/reviews/runs).
 */
export function ReviewsView({ tab = 'findings' }) {
  const s = useBoardState();
  const p = s.project;
  if (!p) return null;
  return (
    <Box className="kb-adrs">
      <Box className="kb-intro">
        <PageTitle
          explain={`${p.name}: what its code reviews found, each finding on its own. Agents record them, and a model that finds what another found already is added to that finding. ${isOwner() ? 'You, as its owner, triage' : 'Its owners triage'} every finding, into a card or rejected with a reason; a reviewed card goes to Done once all its findings are triaged.`}
        >
          Code reviews
        </PageTitle>
      </Box>
      <Tabs value={tab} onChange={(next) => go(p.id, 'reviews', next)} keepMounted={false}>
        <Tabs.List>
          <Tabs.Tab value="findings" leftSection={<IconReviewFinding size={15} />}>
            Findings
          </Tabs.Tab>
          <Tabs.Tab value="runs" leftSection={<IconListCheck size={15} />}>
            Runs
          </Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="findings" pt="md">
          <FindingsTable key={p.id} />
        </Tabs.Panel>
        <Tabs.Panel value="runs" pt="md">
          <ReviewList />
        </Tabs.Panel>
      </Tabs>
    </Box>
  );
}

/** The project's reviews, the latest first: what each looked at, who made it, how its findings stand. */
function ReviewList() {
  const s = useBoardState();
  const p = s.project;
  if (!s.reviews.length) {
    return (
      <Text c="dimmed" size="sm" className="kb-desc">
        No code reviews yet. Ask an agent for the prompt <Prompt name="review_card" args={`${p.prefix}-12`} /> to review a card’s code, or{' '}
        <Prompt name="review" /> for the repository’s: it records what it finds with create_review. The project’s owners triage what they find here, and
        a reviewed card goes to Done once its findings are triaged.
      </Text>
    );
  }
  return (
    <Grid
      records={s.reviews}
      idAccessor="number"
      sort={{ columnAccessor: 'key', direction: 'desc' }}
      onOpen={(r) => go(p.id, 'review', r.number)}
      columns={[
        { accessor: 'key', title: 'Review', noWrap: true, sortBy: (r) => r.number, render: (r) => <Text className="kb-key">{r.key}</Text> },
        {
          accessor: 'title',
          title: 'Title',
          render: (r) => (
            <Group gap={6} wrap="nowrap">
              <Text size="sm" fw={500}>
                {r.title}
              </Text>
              {r.sameModel?.length > 0 && (
                <Tooltip label={`Reviewed by ${r.model}, the model that worked on ${r.sameModel.join(', ')}`}>
                  <IconAlertTriangle size={15} color="var(--mantine-color-orange-6)" aria-label="Reviewed by the model that worked on it" className="kb-flex-none" />
                </Tooltip>
              )}
            </Group>
          ),
        },
        { accessor: 'commit', title: 'Looked at', wide: true, sortBy: target, render: (r) => <Text size="xs">{target(r)}</Text> },
        { accessor: 'model', title: 'Model', wide: true, render: (r) => <Text size="xs">{`${r.harness} · ${r.model}`}</Text> },
        { accessor: 'counts', title: 'Findings', wide: true, noWrap: true, sortBy: (r) => r.counts.untriaged * 1000 + r.counts.total, render: (r) => <Counts review={r} /> },
        { accessor: 'state', title: 'Status', noWrap: true, sortBy: (r) => ['triage', 'open', 'closed'].indexOf(r.state), render: (r) => <ReviewBadge review={r} /> },
        { accessor: 'created', title: 'Recorded', wide: true, noWrap: true, render: (r) => <Text size="xs" c="dimmed">{formatInstant(r.created)}</Text> },
      ]}
    />
  );
}

// The Findings table's filters: where findings stand, who found or fixed them, how serious, how
// far the models agree, and when they were found or closed.
const STATUS_FILTERS = [
  { value: 'pending', label: 'Pending', keep: ['untriaged', 'open', 'orphaned'] },
  { value: 'untriaged', label: 'To triage', keep: ['untriaged'] },
  { value: 'open', label: 'In a card', keep: ['open'] },
  { value: 'resolved', label: 'Done', keep: ['resolved'] },
  { value: 'rejected', label: 'Rejected', keep: ['rejected'] },
  { value: 'all', label: 'All', keep: null },
];
const AGREEMENT = [
  { value: 'any', label: 'Any' },
  { value: 'two', label: 'Found by two models or more' },
  { value: 'disputed', label: 'Disputed' },
  { value: 'unweighed', label: 'Found by its review alone' },
];
const SEVERITIES = ['critical', 'high', 'medium', 'low'];
const NO_FILTERS = { status: 'pending', foundBy: [], fixedBy: [], severity: [], agreement: 'any', dates: 'found', from: '', to: '', search: '' };

const day = (instant) => (instant ? instant.slice(0, 10) : '');
/** The models that found a finding: its review's, then those of the reviews that found it too, on their own (migration 037). */
const finders = (f) => [{ model: f.review.model, harness: f.review.harness, at: f.review.created }, ...(f.foundToo ?? []).map((l) => ({ model: l.model, at: l.at }))];
const modelsOf = (list) => new Set(list.map((x) => x.model.toLowerCase())).size;
/** Other models' words on a finding, those the owner set aside left out. */
const words = (f, test) => (f.opinions ?? []).filter((o) => !o.dismissed && test(o));
/** The day a finding closed: its card's day done, or the day it was rejected. */
const closedOn = (f) => (f.status === 'resolved' ? f.cardDone ?? '' : f.status === 'rejected' ? day(f.triaged) : '');

/** Whether a finding passes the filters. */
function passes(f, filters) {
  const keep = STATUS_FILTERS.find((x) => x.value === filters.status)?.keep;
  if (keep && !keep.includes(f.status)) return false;
  if (filters.severity.length && !filters.severity.includes(f.severity)) return false;
  if (filters.foundBy.length && !finders(f).some((x) => filters.foundBy.includes(x.model))) return false;
  if (filters.fixedBy.length && !(f.fixedBy ?? []).some((x) => filters.fixedBy.includes(x.model))) return false;
  if (filters.agreement === 'two' && modelsOf(finders(f)) < 2) return false;
  if (filters.agreement === 'disputed' && !words(f, (o) => o.verdict === 'disagree').length) return false;
  if (filters.agreement === 'unweighed' && (finders(f).length > 1 || f.sameAs?.length)) return false;
  if (filters.from || filters.to) {
    const when = filters.dates === 'closed' ? closedOn(f) : day(f.review.created);
    if (!when || (filters.from && when < filters.from) || (filters.to && when > filters.to)) return false;
  }
  const q = filters.search.trim().toLowerCase();
  if (q && ![f.title, f.file, f.ref, f.category].some((t) => (t ?? '').toLowerCase().includes(q))) return false;
  return true;
}

/** The most serious first, then the latest review's, then in the review's order. */
const bySeverity = (a, b) =>
  SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) || b.review.number - a.review.number || a.number - b.number;

/**
 * Every finding of the project's reviews in one table: who found it (a model that found it too is
 * added to it), what other models said, where it stands and who fixed it, with filters over all
 * of these. The owners pick findings of any review and triage them together.
 */
function FindingsTable() {
  const s = useBoardState();
  const projectId = s.projectId;
  const [findings, setFindings] = useState(null);
  const [filters, setFilters] = useState(NO_FILTERS);
  // On a phone the filters fold behind a button (MI-140), which counts those set.
  const [unfolded, setUnfolded] = useState(false);
  const [opened, setOpened] = useState(() => new Set());
  const [selected, setSelected] = useState(() => new Set());
  // The picked findings being rejected and the reason, or made one card and its title, in a dialog.
  const [rejecting, setRejecting] = useState(null);
  const [grouping, setGrouping] = useState(null);
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  working.current = busy;

  const load = async () => {
    try {
      const { findings: all } = await api('GET', `${projectUrl(projectId)}/findings`);
      setFindings(all);
    } catch (err) {
      toast(message(err));
    }
  };
  useEffect(() => {
    setFindings(null);
    setSelected(new Set());
    load();
  }, [projectId]);
  // Changed elsewhere (a new review, a triage, a card done): read again.
  useEffect(() => {
    if (findings && !working.current) load();
  }, [s.reviews]);

  if (!findings) {
    return (
      <Center py={60}>
        <Loader size="sm" />
      </Center>
    );
  }
  if (!findings.length) {
    return (
      <Text c="dimmed" size="sm" className="kb-desc">
        No findings yet. Ask an agent for the prompt <Prompt name="review" /> to review the repository’s code, or <Prompt name="review_card" /> for a
        card’s: it records what it finds with create_review. The project’s owners triage each finding here: a card for it, or rejected with a reason.
      </Text>
    );
  }

  const owner = isOwner();
  const set = (key) => (value) => setFilters((was) => ({ ...was, [key]: value }));
  const shown = findings.filter((f) => passes(f, filters)).sort(bySeverity);
  const setCount = Object.keys(NO_FILTERS).filter((k) => String(filters[k]) !== String(NO_FILTERS[k])).length;
  const found = [...new Set(findings.flatMap((f) => finders(f).map((x) => x.model)))].sort();
  const fixers = [...new Set(findings.flatMap((f) => (f.fixedBy ?? []).map((x) => x.model)))].sort();
  const picked = findings.filter((f) => f.status === 'untriaged' && selected.has(f.ref)).sort(bySeverity);
  const summary = [
    `${plural(shown.length, 'finding')}${shown.length === findings.length ? '' : ` of ${findings.length}`}`,
    `${shown.filter((f) => f.status === 'untriaged').length} to triage`,
    `${shown.filter((f) => f.severity === 'critical' || f.severity === 'high').length} critical or high`,
    `${shown.filter((f) => modelsOf(finders(f)) > 1).length} found by two models or more`,
    `${shown.filter((f) => words(f, (o) => o.verdict === 'disagree').length).length} disputed`,
  ];
  const toggle = (key) => (was) => {
    const next = new Set(was);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    return next;
  };

  /** Triages the picked findings together, and shows the table as the board now has it. */
  const triage = async (body) => {
    setBusy(true);
    try {
      const { findings: all } = await api('POST', `${projectUrl(projectId)}/findings/triage`, {
        ...body,
        findings: picked.map((f) => ({ review: f.review.number, finding: f.number })),
      });
      setFindings(all);
      setSelected(new Set());
      await reloadProject();
      return true;
    } catch (err) {
      toast(message(err));
      return false;
    } finally {
      setBusy(false);
    }
  };
  /** Triages one finding (Reject too, beside a rejected one it is the same as), and shows the table again. */
  const triageOne = async (f, body) => {
    setBusy(true);
    try {
      const { findings: all } = await api('POST', `${projectUrl(projectId)}/findings/triage`, { ...body, findings: [{ review: f.review.number, finding: f.number }] });
      setFindings(all);
      await reloadProject();
    } catch (err) {
      toast(message(err));
    } finally {
      setBusy(false);
    }
  };
  /** Takes a link of the same findings away: not the same problem. */
  const unlink = async (l) => {
    setBusy(true);
    try {
      await api('DELETE', `${projectUrl(projectId)}/finding-links/${l.id}`);
      await load();
    } catch (err) {
      toast(message(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Box className="kb-findings-body">
        <Button
          size="xs"
          variant={unfolded ? 'light' : 'default'}
          className="kb-findings-toggle"
          leftSection={<IconFilter size={14} />}
          aria-expanded={unfolded}
          onClick={() => setUnfolded((was) => !was)}
        >
          {setCount ? `Filters · ${setCount}` : 'Filters'}
        </Button>
        <Stack gap="xs" className="kb-findings-filters" component="aside" aria-label="Filters" data-folded={unfolded ? undefined : true}>
          <Select
            label="Status"
            size="xs"
            data={STATUS_FILTERS.map(({ value, label }) => ({ value, label }))}
            value={filters.status}
            onChange={(v) => v && set('status')(v)}
            allowDeselect={false}
          />
          <MultiSelect label="Found by" size="xs" data={found} value={filters.foundBy} onChange={set('foundBy')} placeholder={filters.foundBy.length ? undefined : 'Any model'} clearable />
          <MultiSelect
            label="Fixed by"
            size="xs"
            data={fixers}
            value={filters.fixedBy}
            onChange={set('fixedBy')}
            placeholder={filters.fixedBy.length ? undefined : fixers.length ? 'Any model' : 'None yet'}
            disabled={!fixers.length}
            clearable
          />
          <MultiSelect label="Severity" size="xs" data={SEVERITIES} value={filters.severity} onChange={set('severity')} placeholder={filters.severity.length ? undefined : 'Any'} clearable />
          <Select label="Agreement" size="xs" data={AGREEMENT} value={filters.agreement} onChange={(v) => v && set('agreement')(v)} allowDeselect={false} />
          <Select
            label="Dates"
            size="xs"
            data={[
              { value: 'found', label: 'Found' },
              { value: 'closed', label: 'Closed' },
            ]}
            value={filters.dates}
            onChange={(v) => v && set('dates')(v)}
            allowDeselect={false}
          />
          <TextInput label="From" size="xs" type="date" value={filters.from} onChange={(e) => set('from')(e.currentTarget.value)} />
          <TextInput label="To" size="xs" type="date" value={filters.to} onChange={(e) => set('to')(e.currentTarget.value)} />
          <TextInput label="Search" size="xs" placeholder="Title or file" value={filters.search} onChange={(e) => set('search')(e.currentTarget.value)} />
          <Button size="xs" variant="subtle" color="gray" className="kb-findings-clear" leftSection={<IconFilterOff size={14} />} onClick={() => setFilters(NO_FILTERS)}>
            Clear
          </Button>
        </Stack>
        <Box className="kb-findings-main">
          <Text size="sm" c="dimmed" className="kb-findings-summary">
            {summary.join(' · ')}
          </Text>
          {owner && picked.length > 0 && (
            <Group gap="xs" mt="xs" className="kb-findings-picked">
              <Text size="sm" fw={500}>
                {plural(picked.length, 'finding')} picked
              </Text>
              <Button size="compact-sm" variant="default" disabled={busy} onClick={() => setGrouping({ title: picked[0].title })}>
                One new card…
              </Button>
              <Select
                size="xs"
                w={220}
                placeholder="Into a card…"
                aria-label="Put the picked findings into a card"
                searchable
                disabled={busy}
                data={cardOptions()}
                value={null}
                onChange={(key) => key && triage({ action: 'card', card: key })}
              />
              <Button size="compact-sm" variant="default" disabled={busy} onClick={() => setRejecting({ reason: '' })}>
                Reject…
              </Button>
              <Button size="compact-sm" variant="subtle" color="gray" onClick={() => setSelected(new Set())}>
                Clear
              </Button>
            </Group>
          )}
          {shown.length ? (
            <Grid
              className="kb-findings"
              records={shown}
              idAccessor="ref"
              // bySeverity's order stays among the findings of one severity, either way.
              sort={{ columnAccessor: 'severity', direction: 'asc' }}
              verticalAlign="top"
              rowClassName="kb-finding-row"
              customRowAttributes={(f) => ({ 'data-status': f.status })}
              // The owners pick findings to triage, in any review; one picked stays picked behind the filters.
              {...(owner && {
                selectedRecords: findings.filter((f) => selected.has(f.ref)),
                onSelectedRecordsChange: (records) => setSelected(new Set(records.map((f) => f.ref))),
                isRecordSelectable: (f) => f.status === 'untriaged',
                allRecordsSelectionCheckboxProps: { 'aria-label': 'Pick every finding to triage shown' },
                getRecordSelectionCheckboxProps: (f) => ({ 'aria-label': `Pick ${f.ref}` }),
              })}
              // A finding opens by its title only: the row holds links of its own.
              rowExpansion={{
                trigger: 'never',
                allowMultiple: true,
                expanded: { recordIds: [...opened], onRecordIdsChange: (refs) => setOpened(new Set(refs)) },
                content: ({ record: f }) => <FindingDetails f={f} owner={owner} busy={busy} onUnlink={unlink} onTriage={(body) => triageOne(f, body)} />,
              }}
              columns={findingColumns(opened, (f) => setOpened(toggle(f.ref)))}
            />
          ) : (
            <Text size="sm" c="dimmed" mt="md">
              No finding fits these filters.
            </Text>
          )}
        </Box>
      </Box>

      <Modal opened={rejecting !== null} onClose={() => setRejecting(null)} title={`Reject ${plural(picked.length, 'finding')}?`} centered>
        <Textarea
          label="Why"
          description="It stays with each finding, so that the next review does not raise it again."
          autosize
          minRows={3}
          data-autofocus
          value={rejecting?.reason ?? ''}
          onChange={(e) => {
            const reason = e.currentTarget.value;
            setRejecting({ reason });
          }}
        />
        <Group justify="flex-end" mt="md" gap="xs">
          <Button variant="default" size="xs" onClick={() => setRejecting(null)}>
            Cancel
          </Button>
          <Button
            size="xs"
            color="red"
            disabled={busy || !rejecting?.reason.trim()}
            onClick={async () => (await triage({ action: 'reject', reason: rejecting.reason })) && setRejecting(null)}
          >
            Reject
          </Button>
        </Group>
      </Modal>
      <Modal opened={grouping !== null} onClose={() => setGrouping(null)} title={`One new card of ${plural(picked.length, 'finding')}`} centered>
        <TextInput
          label="Its title"
          data-autofocus
          value={grouping?.title ?? ''}
          onChange={(e) => {
            const title = e.currentTarget.value;
            setGrouping({ title });
          }}
        />
        <Group justify="flex-end" mt="md" gap="xs">
          <Button variant="default" size="xs" onClick={() => setGrouping(null)}>
            Cancel
          </Button>
          <Button size="xs" disabled={busy || !grouping?.title.trim()} onClick={async () => (await triage({ action: 'new_card', title: grouping.title })) && setGrouping(null)}>
            Make the card
          </Button>
        </Group>
      </Modal>
    </>
  );
}

/** The columns of the findings' grid: how serious, the finding (its title opens it), who found it, what other models said, where it stands. */
const findingColumns = (opened, onOpen) => [
  {
    accessor: 'severity',
    title: 'Severity',
    noWrap: true,
    width: '1%',
    sortBy: (f) => SEVERITIES.indexOf(f.severity),
    render: (f) => <SeverityBadge severity={f.severity} size="xs" />,
  },
  {
    accessor: 'title',
    title: 'Finding',
    phone: 'title',
    render: (f) => (
      <>
        <UnstyledButton onClick={() => onOpen(f)} className="kb-finding-open" aria-expanded={opened.has(f.ref)}>
          <Group gap={4} wrap="nowrap" align="flex-start">
            {opened.has(f.ref) ? (
              <IconChevronDown size={14} className="kb-flex-none kb-finding-chevron" />
            ) : (
              <IconChevronRight size={14} className="kb-flex-none kb-finding-chevron" />
            )}
            <Text size="sm" fw={600}>
              {f.title}
            </Text>
          </Group>
        </UnstyledButton>
        <Group gap="xs" mt={2} className="kb-finding-where">
          <Anchor component="button" type="button" size="xs" onClick={() => go(state.project.id, 'review', f.review.number)}>
            {f.ref}
          </Anchor>
          <Location review={f.review} finding={f} size="xs" />
          {f.category && (
            <Text size="xs" c="dimmed">
              {f.category}
            </Text>
          )}
        </Group>
      </>
    ),
  },
  {
    accessor: 'foundBy',
    title: 'Found by',
    wide: true,
    sortBy: (f) => finders(f)[0].model,
    render: (f) => (
      <Stack gap={2}>
        {finders(f).map((x, i) => (
          <Tooltip key={`${x.model}-${i}`} label={[x.harness, formatInstant(x.at)].filter(Boolean).join(', ')}>
            <Text size="xs" className="kb-nowrap">
              <Text span fw={600} size="xs">
                {x.model}
              </Text>
              <Text span c="dimmed" size="xs">
                {` · ${formatDay(day(x.at))}`}
              </Text>
            </Text>
          </Tooltip>
        ))}
      </Stack>
    ),
  },
  {
    accessor: 'opinions',
    title: 'Other models',
    wide: true,
    sortable: false,
    render: (f) => (
      <Stack gap={2}>
        {words(f, (o) => o.verdict === 'agree' && !o.foundToo).map((o) => (
          <Tooltip key={o.model} label={`${o.harness}: checked it, it holds${o.reason ? ` (${o.reason})` : ''}`}>
            <Group gap={4} wrap="nowrap">
              <IconThumbUp size={13} color="var(--mantine-color-green-7)" className="kb-flex-none" />
              <Text size="xs" className="kb-nowrap">
                {o.model}
              </Text>
            </Group>
          </Tooltip>
        ))}
        {words(f, (o) => o.verdict === 'disagree').map((o) => (
          <Tooltip key={o.model} label={`${o.harness}: ${o.reason}`} multiline w={280}>
            <Group gap={4} wrap="nowrap">
              <IconThumbDown size={13} color="var(--mantine-color-red-7)" className="kb-flex-none" />
              <Text size="xs" className="kb-nowrap">
                {o.model}
              </Text>
            </Group>
          </Tooltip>
        ))}
      </Stack>
    ),
  },
  {
    accessor: 'status',
    title: 'Status',
    sortBy: (f) => Object.keys(STATUS).indexOf(f.status),
    render: (f) => (
      <>
        <Text size="xs" c={STATUS[f.status]?.[1] ?? 'dimmed'} className="kb-nowrap">
          {STATUS[f.status]?.[0] ?? f.status}
        </Text>
        {f.card && (
          <Anchor component="button" type="button" size="xs" onClick={() => openCard(f.card)} className="kb-nowrap">
            {f.card}
          </Anchor>
        )}
        {f.fixedBy?.length > 0 && (
          <Text size="xs" c="dimmed" className="kb-nowrap">
            {`by ${[...new Set(f.fixedBy.map((x) => x.model))].join(', ')}`}
          </Text>
        )}
      </>
    ),
  },
];

/** A finding opened in the grid: what it says, and what other models said of it. */
function FindingDetails({ f, owner, busy, onUnlink, onTriage }) {
  return (
    <Box className="kb-finding-details">
      {f.body && (
        <Typography className="kb-doc-body kb-finding-body">
          {/* markdown() escapes the text first and allows only a small, safe subset. */}
          <div dangerouslySetInnerHTML={{ __html: markdown(f.body, { headingOffset: 3 }) }} />
        </Typography>
      )}
      {f.scenario && (
        <Text size="sm" mt={6}>
          <Text span fw={600}>
            Fails when:
          </Text>{' '}
          {f.scenario}
        </Text>
      )}
      {f.state === 'rejected' && (
        <Text size="sm" mt={6}>
          <Text span fw={600}>
            Rejected:
          </Text>{' '}
          {f.reason}
        </Text>
      )}
      <Opinions finding={f} />
      <Links finding={f} owner={owner} busy={busy} onUnlink={onUnlink} onTriage={onTriage} />
    </Box>
  );
}

/**
 * What other models said of a finding before reviews were locked (MI-22): their word, kept as
 * history and read only. A "found it too" is a link now (Links).
 */
function Opinions({ finding }) {
  const said = (finding.opinions ?? []).filter((o) => !o.foundToo);
  if (!said.length) return null;
  return (
    <Stack gap={4} mt={8} className="kb-finding-opinions" aria-label="What other models said">
      {said.map((o) => (
        <Group key={o.model} gap="xs" wrap="nowrap" align="flex-start" className={o.dismissed ? 'kb-set-aside' : undefined}>
          {o.verdict === 'agree' ? (
            <IconThumbUp size={16} color="var(--mantine-color-green-7)" className="kb-flex-none" />
          ) : (
            <IconThumbDown size={16} color="var(--mantine-color-red-7)" className="kb-flex-none" />
          )}
          <Text size="sm" className="kb-grow">
            <Text span fw={600}>
              {o.model}
            </Text>{' '}
            {o.verdict === 'disagree' ? 'disagrees' : o.foundToo ? 'found it too' : 'checked it: it holds'}
            {o.reason && `: ${o.reason}`}
            <Text span size="xs" c="dimmed">
              {' · '}
              <Signature signed={o.signed} label="Opinion">
                {o.harness}
              </Signature>
              {o.dismissed && ` · set aside, not the same${o.dismissed.by ? `, by ${o.dismissed.by}` : ''}`}
            </Text>
          </Text>
        </Group>
      ))}
    </Stack>
  );
}

/** A link's word on how sure Jev was, or that a model said it found it too before reviews were locked. */
const sureness = (l) => (l.via === 'opinion' ? 'its model’s word' : `${Math.round(l.score * 100)}% sure`);

/**
 * The reviews that found a finding too, on their own, and the earlier finding it is the same as,
 * as Jev linked them (migration 037): beside a rejected one its reason, which the owner may give
 * this one too in a click; beside an accepted one its card; a resolved one possibly back. The
 * owner takes a link away when it is not the same problem.
 */
function Links({ finding: f, owner, busy, onTriage, onUnlink }) {
  const p = state.project;
  if (!f.foundToo?.length && !f.sameAs?.length) return null;
  const notSame = (l) =>
    owner && (
      <Button size="compact-xs" variant="subtle" color="gray" disabled={busy} onClick={() => onUnlink(l)}>
        Not the same
      </Button>
    );
  return (
    <Stack gap={4} mt={8} className="kb-finding-links" aria-label="The same finding">
      {(f.foundToo ?? []).map((l) => (
        <Group key={`too-${l.id}`} gap="xs" wrap="nowrap" align="flex-start">
          <IconThumbUp size={16} color="var(--mantine-color-green-7)" className="kb-flex-none" />
          <Text size="sm" className="kb-grow">
            <Text span fw={600}>
              {l.model}
            </Text>{' '}
            found it too
            {l.by && (
              <>
                {', in '}
                <Anchor component="button" type="button" size="sm" onClick={() => go(p.id, 'review', l.review)}>
                  {l.by}
                </Anchor>
              </>
            )}
            <Text span size="xs" c="dimmed">
              {` · ${sureness(l)}`}
            </Text>
          </Text>
          {notSame(l)}
        </Group>
      ))}
      {(f.sameAs ?? []).map((l) => (
        <Group key={`same-${l.id}`} gap="xs" wrap="nowrap" align="flex-start">
          <IconLink size={16} className="kb-flex-none" />
          <Text size="sm" className="kb-grow">
            The same as{' '}
            <Anchor component="button" type="button" size="sm" onClick={() => go(p.id, 'review', l.review)}>
              {l.ref}
            </Anchor>{' '}
            {l.title}
            <Text span size="xs" c="dimmed">
              {' · '}
              {l.status === 'rejected'
                ? `rejected: ${l.reason}`
                : l.status === 'resolved'
                  ? 'resolved: it may be back'
                  : l.status === 'open'
                    ? `accepted into ${l.card}, ${l.cardStatus === 'deleted' ? 'deleted' : columnLabel(l.cardStatus)}`
                    : 'found by both on their own'}
              {` · ${sureness(l)}`}
            </Text>
          </Text>
          {owner && l.status === 'rejected' && f.state === 'untriaged' && onTriage && (
            <Button size="compact-xs" variant="light" color="red" disabled={busy} onClick={() => onTriage({ findings: [f.number], action: 'reject', reason: l.reason })}>
              Reject too
            </Button>
          )}
          {notSame(l)}
        </Group>
      ))}
    </Stack>
  );
}

/** Where a finding is in the code: on GitHub at the commit reviewed, when the repository is known. */
function Location({ review, finding, size = 'sm' }) {
  if (!finding.file) return null;
  const range = finding.endLine && finding.endLine !== finding.line;
  const text = `${finding.file}${finding.line ? `:${finding.line}${range ? `-${finding.endLine}` : ''}` : ''}`;
  if (!review.repo) return <Code>{text}</Code>;
  const path = finding.file.split('/').map(encodeURIComponent).join('/');
  const lines = finding.line ? `#L${finding.line}${range ? `-L${finding.endLine}` : ''}` : '';
  return (
    <Anchor size={size} href={`https://github.com/${review.repo}/blob/${review.commit}/${path}${lines}`} target="_blank" rel="noopener noreferrer" className="kb-mono">
      {text}
    </Anchor>
  );
}

/** What an agent suggested for a finding, in words. */
function suggestion(review, f) {
  const a = f.advice;
  const together = review.findings.filter((o) => o.state === 'untriaged' && o.advice?.action === a.action && o.advice?.group === a.group && o.number !== f.number);
  const also = together.length ? `, with ${together.map((o) => `#${o.number}`).join(', ')}` : '';
  if (a.action === 'new_card') return `one new card${a.title ? ` “${a.title}”` : ''}${also}`;
  if (a.action === 'card') return `into ${a.card}${also}`;
  return `reject it${also}${a.reason ? `: ${a.reason}` : ''}`;
}

/**
 * One code review: what it looked at, and its findings, each with its triage. The project's
 * owners triage here: one or several findings into a new card or an existing one, or rejected
 * with a reason; an agent's suggestion is confirmed with a click.
 */
export function ReviewView({ number }) {
  const s = useBoardState();
  const p = s.project;
  const meta = s.reviews.find((r) => r.number === number) ?? null;
  const [review, setReview] = useState(null);
  const [missing, setMissing] = useState(false);
  const [selected, setSelected] = useState(() => new Set());
  // The findings being rejected and the reason, or made one card and its title, in a dialog.
  const [rejecting, setRejecting] = useState(null);
  const [grouping, setGrouping] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  working.current = busy;

  const load = async (projectId = state.projectId) => {
    try {
      const { review: found } = await api('GET', reviewUrl(number, projectId));
      setReview({ ...found, projectId });
      setMissing(false);
    } catch (err) {
      if (err.message === 'review_not_found') setMissing(true);
      else toast(message(err));
    }
  };

  useEffect(() => {
    setReview(null);
    setSelected(new Set());
    load();
  }, [number, s.projectId]);

  // Changed elsewhere (another window, a card of its findings moved): read again.
  useEffect(() => {
    if (review && !working.current) load(review.projectId);
  }, [meta]);

  if (missing) {
    return (
      <Center py={80}>
        <Text c="dimmed">That review is no longer here.</Text>
      </Center>
    );
  }
  if (!review || !p) {
    return (
      <Center py={80}>
        <Loader size="sm" />
      </Center>
    );
  }

  const owner = isOwner();
  const untriaged = review.findings.filter((f) => f.state === 'untriaged');
  const picked = untriaged.filter((f) => selected.has(f.number)).map((f) => f.number);

  /** Sends a triage, and shows the review as the board now has it. */
  const triage = async (body) => {
    setBusy(true);
    try {
      const { review: saved } = await api('POST', `${reviewUrl(number, review.projectId)}/triage`, body);
      setReview({ ...saved, projectId: review.projectId });
      setSelected((was) => new Set([...was].filter((n) => !body.findings.includes(n))));
      await reloadProject();
      return saved;
    } catch (err) {
      toast(message(err));
      return null;
    } finally {
      setBusy(false);
    }
  };

  /** Takes a link of the same findings away: not the same problem. The review is read again. */
  const unlink = async (l) => {
    setBusy(true);
    try {
      await api('DELETE', `${projectUrl(review.projectId)}/finding-links/${l.id}`);
      const { review: saved } = await api('GET', reviewUrl(number, review.projectId));
      setReview({ ...saved, projectId: review.projectId });
    } catch (err) {
      toast(message(err));
    } finally {
      setBusy(false);
    }
  };

  /** Weighs its findings against the earlier ones again, after Jev failed (cloud/links.mjs). */
  const link = async () => {
    setBusy(true);
    try {
      const { review: saved, linked } = await api('POST', `${reviewUrl(number, review.projectId)}/link`, {});
      setReview({ ...saved, projectId: review.projectId });
      toast(linked.linked ? `${plural(linked.linked, 'finding')} linked to the same earlier one.` : 'None of its findings is the same as an earlier one.');
    } catch (err) {
      toast(message(err));
    } finally {
      setBusy(false);
    }
  };
  // Not linked, though the project links the same findings: Jev failed, or it came before.
  const unlinked = state.project.reviewLinks?.on && !review.linkedAt && review.findings.length > 0;

  // An agent's suggestion, for the findings it groups together.
  const adviceGroup = (f) => untriaged.filter((o) => o.advice?.action === f.advice.action && o.advice?.group === f.advice.group);
  const confirmBody = (f) => {
    const findings = adviceGroup(f).map((o) => o.number);
    const a = f.advice;
    if (a.action === 'new_card') return { findings, action: 'new_card', ...(a.title ? { title: a.title } : {}) };
    if (a.action === 'card') return { findings, action: 'card', card: a.card };
    return { findings, action: 'reject', reason: a.reason };
  };
  const confirmAll = async () => {
    const seen = new Set();
    let confirmed = 0;
    for (const f of untriaged.filter((o) => o.advice)) {
      const group = `${f.advice.action}:${f.advice.group}`;
      if (seen.has(group)) continue;
      seen.add(group);
      if (!(await triage(confirmBody(f)))) break;
      confirmed += adviceGroup(f).length;
    }
    if (confirmed) toast(`${plural(confirmed, 'finding')} triaged as suggested.`);
  };
  const remove = async () => {
    try {
      await api('DELETE', reviewUrl(number, review.projectId));
      setDeleting(false);
      toast(`${review.key} deleted.`);
      await reloadProject();
      go(review.projectId, 'reviews');
    } catch (err) {
      toast(message(err));
    }
  };
  const toggle = (n) =>
    setSelected((was) => {
      const next = new Set(was);
      if (next.has(n)) next.delete(n);
      else next.add(n);
      return next;
    });

  const { counts } = review;
  const tally = [
    counts.untriaged && `${counts.untriaged} to triage`,
    counts.open && `${counts.open} with a card open`,
    counts.resolved && `${counts.resolved} resolved`,
    counts.rejected && `${counts.rejected} rejected`,
    counts.orphaned && `${counts.orphaned} whose card was deleted`,
  ].filter(Boolean);

  return (
    <Box className="kb-adr">
      <Group className="kb-adr-head" gap="sm" wrap="nowrap">
        <Anchor component="button" type="button" size="sm" onClick={() => go(p.id, 'reviews', 'runs')}>
          Code reviews
        </Anchor>
        <Text size="sm" c="dimmed">
          /
        </Text>
        <Text className="kb-key">{review.key}</Text>
        <ReviewBadge review={review} />
        <Box className="kb-spacer" />
        {owner && (
          <Menu position="bottom-end" withinPortal>
            <Menu.Target>
              <ActionIcon variant="subtle" color="gray" aria-label="More">
                <IconDots size={18} />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Item color="red" leftSection={<IconTrash size={14} />} onClick={() => setDeleting(true)}>
                Delete
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
        )}
      </Group>
      <Title order={1} className="kb-title kb-adr-title">
        {review.title}
      </Title>
      <Group gap={4} mt={4} wrap="nowrap">
        <Text size="xs" c="dimmed">
          {[`${review.harness} · ${review.model}`, `recorded by ${review.createdBy || 'someone'}${review.via === 'mcp' ? ' through an agent' : ''}`, formatInstant(review.created)].join(
            ' · ',
          )}
        </Text>
        <Signature signed={review.signed} label="Recorded" />
      </Group>
      <NextMove {...reviewMove(review, { owner })} />
      <Group gap="md" mt={8} className="kb-review-target">
        {review.repo && (
          <Group gap={4} wrap="nowrap">
            <IconBrandGithub size={15} />
            <Anchor size="sm" href={`https://github.com/${review.repo}`} target="_blank" rel="noopener noreferrer">
              {review.repo}
            </Anchor>
          </Group>
        )}
        {review.pr && (
          <Group gap={4} wrap="nowrap">
            <IconGitPullRequest size={15} />
            {review.repo ? (
              <Anchor size="sm" href={`https://github.com/${review.repo}/pull/${review.pr}`} target="_blank" rel="noopener noreferrer">
                #{review.pr}
              </Anchor>
            ) : (
              <Text size="sm">#{review.pr}</Text>
            )}
          </Group>
        )}
        {review.branch && (
          <Group gap={4} wrap="nowrap">
            <IconGitBranch size={15} />
            <Text size="sm">{review.branch}</Text>
          </Group>
        )}
        <Group gap={4} wrap="nowrap">
          <IconGitCommit size={15} />
          {review.repo ? (
            <Anchor size="sm" className="kb-mono" href={`https://github.com/${review.repo}/commit/${review.commit}`} target="_blank" rel="noopener noreferrer">
              {short(review.commit)}
            </Anchor>
          ) : (
            <Text size="sm" className="kb-mono">
              {short(review.commit)}
            </Text>
          )}
        </Group>
      </Group>
      {review.cards.length > 0 && (
        <Text size="sm" mt={6}>
          Looked at{' '}
          {review.cards.map((c, i) => (
            <span key={c.key}>
              {i > 0 && ', '}
              {c.deleted ? (
                <Text span c="dimmed" td="line-through">
                  {c.key}
                </Text>
              ) : (
                <Anchor component="button" type="button" size="sm" onClick={() => openCard(c.key)}>
                  {c.key}
                </Anchor>
              )}{' '}
              {c.title}
            </span>
          ))}
        </Text>
      )}
      {review.sameModel?.length > 0 && (
        <Alert color="orange" variant="light" mt="md" icon={<IconAlertTriangle size={18} />} title="Reviewed by the model that worked on it">
          <Text size="sm">
            {review.model} worked on {review.sameModel.join(', ')} before this review. A review by a different model sees what this one may miss.
          </Text>
        </Alert>
      )}
      {review.summary && (
        <Typography className="kb-doc-body kb-review-summary">
          {/* markdown() escapes the text first and allows only a small, safe subset. */}
          <div dangerouslySetInnerHTML={{ __html: markdown(review.summary, { headingOffset: 2 }) }} />
        </Typography>
      )}

      <Text size="xs" fw={700} c="dimmed" tt="uppercase" mt="lg">
        {plural(counts.total, 'finding')}
        {tally.length > 0 && `: ${tally.join(', ')}`}
      </Text>
      {unlinked && (
        <Alert color="orange" variant="light" mt="sm" icon={<IconLink size={18} />} title="Its findings are not linked to the earlier ones">
          <Group gap="xs" justify="space-between">
            <Text size="sm">Jev did not weigh them when the review was recorded, or the review came before the project linked the same findings.</Text>
            {canWrite() && (
              <Button size="xs" color="orange" loading={busy} onClick={link}>
                Link them
              </Button>
            )}
          </Group>
        </Alert>
      )}
      {owner && review.advised > 0 && (
        <Alert color="violet" variant="light" mt="sm" icon={<IconRobot size={18} />} title={`An agent suggested how to triage ${plural(review.advised, 'finding')}`}>
          <Group gap="xs" justify="space-between">
            <Text size="sm">Each suggestion is shown with its finding below, to confirm one by one, or all of them at once.</Text>
            <Button size="xs" color="violet" loading={busy} onClick={confirmAll}>
              Confirm all
            </Button>
          </Group>
        </Alert>
      )}
      {owner && picked.length > 0 && (
        <Paper withBorder radius="md" p="xs" mt="sm" className="kb-review-selection">
          <Group gap="xs">
            <Text size="sm" fw={500}>
              {plural(picked.length, 'finding')} picked
            </Text>
            <Button size="xs" disabled={busy} onClick={() => setGrouping({ findings: picked, title: review.findings.find((f) => f.number === picked[0]).title })}>
              One card for {picked.length === 1 ? 'it' : 'them'}
            </Button>
            <Select
              size="xs"
              w={240}
              placeholder="Into a card…"
              aria-label="Put the picked findings into a card"
              searchable
              disabled={busy}
              data={cardOptions()}
              value={null}
              onChange={(key) => key && triage({ findings: picked, action: 'card', card: key })}
            />
            <Button size="xs" variant="default" disabled={busy} onClick={() => setRejecting({ findings: picked, reason: '' })}>
              Reject…
            </Button>
            <Button size="xs" variant="subtle" color="gray" onClick={() => setSelected(new Set())}>
              Clear
            </Button>
          </Group>
        </Paper>
      )}
      {!owner && counts.untriaged > 0 && (
        <Text size="xs" c="dimmed" mt="sm">
          The project’s owners triage its findings here.
        </Text>
      )}

      <Stack gap="sm" mt="sm">
        {review.findings.map((f) => (
          <Paper key={f.number} withBorder radius="md" p="sm" className="kb-finding" data-status={f.status}>
            <Group gap="sm" wrap="nowrap" align="flex-start">
              {owner && f.state === 'untriaged' && (
                <Checkbox mt={3} aria-label={`Pick #${f.number}`} checked={selected.has(f.number)} onChange={() => toggle(f.number)} />
              )}
              <Box className="kb-grow">
                <Group gap={8} wrap="nowrap" align="flex-start">
                  <Text className="kb-key kb-flex-none kb-finding-number">#{f.number}</Text>
                  <SeverityBadge severity={f.severity} size="xs" />
                  <Text size="sm" fw={600} className="kb-grow kb-finding-title">
                    {f.title}
                  </Text>
                  <Text size="xs" c={STATUS[f.status]?.[1] ?? 'dimmed'} className="kb-flex-none">
                    {STATUS[f.status]?.[0] ?? f.status}
                  </Text>
                </Group>
                {(f.file || f.category) && (
                  <Group gap="xs" mt={4}>
                    <Location review={review} finding={f} />
                    {f.category && (
                      <Text size="xs" c="dimmed">
                        {f.category}
                      </Text>
                    )}
                  </Group>
                )}
                {f.body && (
                  <Typography className="kb-doc-body kb-finding-body">
                    {/* markdown() escapes the text first and allows only a small, safe subset. */}
                    <div dangerouslySetInnerHTML={{ __html: markdown(f.body, { headingOffset: 3 }) }} />
                  </Typography>
                )}
                {f.scenario && (
                  <Text size="sm" mt={6}>
                    <Text span fw={600}>
                      Fails when:
                    </Text>{' '}
                    {f.scenario}
                  </Text>
                )}

                {f.state === 'accepted' && (
                  <Text size="sm" mt={6}>
                    Into{' '}
                    {f.cardStatus === 'deleted' ? (
                      <Text span c="dimmed" td="line-through">
                        {f.card}
                      </Text>
                    ) : (
                      <Anchor component="button" type="button" size="sm" onClick={() => openCard(f.card)}>
                        {f.card}
                      </Anchor>
                    )}{' '}
                    {f.cardTitle}
                    <Text span size="xs" c="dimmed">
                      {' · '}
                      {f.cardStatus === 'deleted' ? 'deleted: triage it again' : columnLabel(f.cardStatus)}
                      {f.triagedBy && ` · by ${f.triagedBy} ${formatInstant(f.triaged)}`}
                    </Text>
                  </Text>
                )}
                {f.state === 'rejected' && (
                  <Text size="sm" mt={6}>
                    <Text span fw={600}>
                      Rejected:
                    </Text>{' '}
                    {f.reason}
                    {f.triagedBy && (
                      <Text span size="xs" c="dimmed">
                        {` · by ${f.triagedBy} ${formatInstant(f.triaged)}`}
                      </Text>
                    )}
                  </Text>
                )}
                <Opinions finding={f} />
                <Links finding={f} owner={owner} busy={busy} onTriage={triage} onUnlink={unlink} />
                {f.state === 'untriaged' && f.advice && (
                  <Group gap="xs" mt={8} wrap="nowrap" className="kb-finding-advice">
                    <IconRobot size={16} color="var(--mantine-color-violet-6)" className="kb-flex-none" />
                    <Text size="sm" className="kb-grow">
                      Suggested: {suggestion(review, f)}
                      <Text span size="xs" c="dimmed">
                        {' · '}
                        <Signature signed={f.advice.signed} label="Suggestion">
                          {`${f.advice.by}${f.advice.via === 'mcp' ? ' through an agent' : ''}`}
                        </Signature>
                      </Text>
                    </Text>
                    {owner && (
                      <Button size="compact-xs" color="violet" variant="light" disabled={busy} onClick={() => triage(confirmBody(f))}>
                        Confirm
                      </Button>
                    )}
                  </Group>
                )}

                {owner && f.state === 'untriaged' && (
                  <Group gap="xs" mt={8}>
                    <Button size="compact-sm" variant="default" disabled={busy} onClick={() => triage({ findings: [f.number], action: 'new_card' })}>
                      New card
                    </Button>
                    <Select
                      size="xs"
                      w={220}
                      placeholder="Into a card…"
                      aria-label={`Put #${f.number} into a card`}
                      searchable
                      disabled={busy}
                      data={cardOptions()}
                      value={null}
                      onChange={(key) => key && triage({ findings: [f.number], action: 'card', card: key })}
                    />
                    <Button
                      size="compact-sm"
                      variant="default"
                      disabled={busy}
                      onClick={() => setRejecting({ findings: [f.number], reason: f.advice?.action === 'reject' ? f.advice.reason : '' })}
                    >
                      Reject…
                    </Button>
                  </Group>
                )}
                {owner && f.state !== 'untriaged' && (
                  <Button
                    size="compact-xs"
                    variant="subtle"
                    color="gray"
                    mt={6}
                    leftSection={<IconArrowBackUp size={13} />}
                    disabled={busy}
                    onClick={() => triage({ findings: [f.number], action: 'untriage' })}
                  >
                    Triage again
                  </Button>
                )}
              </Box>
            </Group>
          </Paper>
        ))}
        {!review.findings.length && (
          <Text size="sm" c="dimmed">
            This review found nothing.
          </Text>
        )}
      </Stack>

      <Modal
        opened={rejecting !== null}
        onClose={() => setRejecting(null)}
        title={rejecting?.findings.length > 1 ? `Reject ${rejecting.findings.map((n) => `#${n}`).join(', ')}?` : `Reject #${rejecting?.findings[0]}?`}
        centered
      >
        <Textarea
          label="Why"
          description="It stays with the finding, so that the next review does not raise it again."
          autosize
          minRows={3}
          data-autofocus
          value={rejecting?.reason ?? ''}
          onChange={(e) => {
            const reason = e.currentTarget.value;
            setRejecting((r) => ({ ...r, reason }));
          }}
        />
        <Group justify="flex-end" mt="md" gap="xs">
          <Button variant="default" size="xs" onClick={() => setRejecting(null)}>
            Cancel
          </Button>
          <Button
            color="red"
            size="xs"
            loading={busy}
            disabled={!rejecting?.reason?.trim()}
            onClick={async () => {
              if (await triage({ findings: rejecting.findings, action: 'reject', reason: rejecting.reason })) setRejecting(null);
            }}
          >
            Reject
          </Button>
        </Group>
      </Modal>
      <Modal opened={grouping !== null} onClose={() => setGrouping(null)} title={`One card for ${grouping?.findings.map((n) => `#${n}`).join(', ')}`} centered>
        <TextInput
          label="Its title"
          data-autofocus
          maxLength={300}
          value={grouping?.title ?? ''}
          onChange={(e) => {
            const title = e.currentTarget.value;
            setGrouping((g) => ({ ...g, title }));
          }}
        />
        <Text size="xs" c="dimmed" mt={6}>
          The card goes to To do, with the findings’ text, where they are in the code and the review they come from.
        </Text>
        <Group justify="flex-end" mt="md" gap="xs">
          <Button variant="default" size="xs" onClick={() => setGrouping(null)}>
            Cancel
          </Button>
          <Button
            size="xs"
            loading={busy}
            disabled={!grouping?.title?.trim()}
            onClick={async () => {
              if (await triage({ findings: grouping.findings, action: 'new_card', title: grouping.title })) setGrouping(null);
            }}
          >
            Make the card
          </Button>
        </Group>
      </Modal>
      <Modal opened={deleting} onClose={() => setDeleting(false)} title={`Delete ${review.key}?`} size="sm" centered>
        <Text size="sm">It leaves the project’s reviews; the cards made from its findings stay. It is kept in the database.</Text>
        <Group justify="flex-end" mt="md" gap="xs">
          <Button variant="default" size="xs" onClick={() => setDeleting(false)}>
            Keep
          </Button>
          <Button color="red" size="xs" onClick={remove} data-autofocus>
            Delete
          </Button>
        </Group>
      </Modal>
    </Box>
  );
}
