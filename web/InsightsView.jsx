// Insights (MI-24): the Dashboard's second tab, what work in the project came to over a period
// beside another (GET /api/projects/<id>/insights, cloud/insights.mjs): how its cards moved, its
// code reviews' findings and the changes of its memory, and the same by model.
import { Anchor, Box, Button, Center, Group, Loader, Modal, Paper, SegmentedControl, Stack, Table, Text, Title, UnstyledButton } from '@mantine/core';
import { IconDownload } from '@tabler/icons-react';
import { DatePickerInput } from '@mantine/dates';
import dayjs from 'dayjs';
import { useEffect, useState } from 'react';
import { linked } from './explain.jsx';
import { api, formatDay, message, openCard, state } from './legacy.js';
import { go } from './route.js';

// How long a period is; Custom picks both periods.
const SPANS = [
  { value: '7', label: '7 days' },
  { value: '30', label: '30 days' },
  { value: '90', label: '90 days' },
  { value: 'custom', label: 'Custom' },
];

/** The last `days` days, today the last of them, and as many days before them. */
function lastDays(days) {
  const day = (d) => d.format('YYYY-MM-DD');
  const from = dayjs().subtract(days - 1, 'day');
  return [
    [day(from), day(dayjs())],
    [day(from.subtract(days, 'day')), day(from.subtract(1, 'day'))],
  ];
}

const inDays = (v) => `${v} d`;
const inShare = (v) => `${v}%`;
const inHours = (v) => (v < 48 ? `${v} h` : `${Math.round(v / 2.4) / 10} d`);

// Each section's figures: a label, its value in a period's figures, and how it is shown.
const SECTIONS = [
  {
    title: 'Cards',
    about: 'The cards done in the period, and the moves into Waiting and out of Done in it.',
    rows: [
      ['Cards done', (p) => p.cards.done],
      ['Median days from started to done', (p) => p.cards.days, inDays],
      ['Cards that went to Waiting', (p) => p.cards.waited],
      ['Median time in Waiting', (p) => p.cards.waitingHours, inHours],
      ['Cards taken back out of Done', (p) => p.cards.reopened],
    ],
  },
  {
    title: 'Code reviews',
    about:
      'The reviews recorded in the period and their findings, as you triaged them. A finding that repeats an earlier one is one Jev linked to it, where the project turned links on.',
    rows: [
      ['Reviews recorded', (p) => p.reviews.reviews],
      ['Findings', (p) => p.reviews.findings],
      ['Critical and high findings', (p) => p.reviews.critical + p.reviews.high],
      ['Findings accepted', (p) => p.reviews.accepted],
      ['Findings rejected', (p) => p.reviews.rejected],
      ['Findings that repeat an earlier one', (p) => p.reviews.repeated],
    ],
  },
  {
    title: 'Reading the memory',
    about: (p) =>
      `Of the cards done in the period that an agent took (claim_card): whether its session read the memory first (get_project, in that session or, where the read named none, the same account within two hours), and how those cards fared beside the rest. ${p.reads?.since ? `Mem-Island keeps MCP’s calls since ${formatDay(p.reads.since)}, for a year.` : 'Mem-Island keeps no MCP call of this project yet.'}`,
    rows: [
      ['Cards done that an agent took', (p) => p.reads?.took],
      ['Share whose session read the memory first', (p) => p.reads?.share, inShare],
      ['Median days to done, read first', (p) => p.reads?.readFirst.days, inDays],
      ['Median days to done, not read first', (p) => p.reads?.notRead.days, inDays],
      ['Accepted findings per card, read first', (p) => p.reads?.readFirst.accepted],
      ['Accepted findings per card, not read first', (p) => p.reads?.notRead.accepted],
      ['Share whose session ran Mem-Island’s hooks', (p) => p.reads?.hooks?.share, inShare],
      ['Read the memory first, with hooks', (p) => p.reads?.hooks?.readWith, inShare],
      ['Read the memory first, without hooks', (p) => p.reads?.hooks?.readWithout, inShare],
    ],
  },
  {
    title: 'Memory',
    about: 'The changes of the documents in Memory, by agents (through MCP) and by people.',
    rows: [
      ['Changes of the memory', (p) => p.memory.changes],
      ['By agents', (p) => p.memory.agents],
      ['By people', (p) => p.memory.people],
      ['Memory documents changed', (p) => p.memory.documents],
    ],
  },
];

const shown = (value, format) => (value === null || value === undefined ? '–' : format ? format(value) : String(value));
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const accepted = (p) => (p.reviews.findings ? Math.round((p.reviews.accepted / p.reviews.findings) * 100) : null);

// The questions Insights answers first (MI-54, the owner's on 2026-11-09), each one figure with
// its n, drawn over the period (`series`, cloud/insights.mjs), and what is behind it (`behind`).
const QUESTIONS = [
  {
    id: 'reading',
    ask: 'Is the memory read before the work?',
    value: (p) => p.reads?.share,
    format: inShare,
    n: (p) => p.reads?.took ?? 0,
    says: (p) => `of ${plural(p.reads?.took ?? 0, 'card')} done that an agent took, its session read the memory first`,
  },
  {
    id: 'speed',
    ask: 'How fast does work go?',
    value: (p) => p.cards.days,
    format: inDays,
    n: (p) => p.cards.done,
    says: (p) => `from started to done, the median of ${plural(p.cards.done, 'card')} done`,
  },
  {
    id: 'waiting',
    ask: 'What waits on people, and how long?',
    value: (p) => p.cards.waitingHours,
    format: inHours,
    n: (p) => p.cards.waited,
    says: (p) => `in Waiting, the median of ${plural(p.cards.waited, 'card')} that waited`,
  },
  {
    id: 'reviews',
    ask: 'What do the reviews find?',
    value: accepted,
    format: inShare,
    n: (p) => p.reviews.findings,
    says: (p) => `of ${plural(p.reviews.findings, 'finding')} accepted into cards; ${p.reviews.critical + p.reviews.high} critical or high`,
  },
  {
    id: 'memory',
    ask: 'Is the memory kept up?',
    value: (p) => p.memory.changes,
    n: (p) => p.memory.documents,
    says: (p) => `changes of Memory, ${p.memory.agents} by agents and ${p.memory.people} by people, in ${plural(p.memory.documents, 'document')}`,
  },
];

/** A question's values over the period as a line, gaps where there was nothing to measure: an inline SVG, within the CSP. */
export function Sparkline({ values, label }) {
  const numbers = values.filter((v) => typeof v === 'number');
  if (numbers.length < 2) return <Box className="kb-spark kb-spark-empty" aria-hidden="true" />;
  const max = Math.max(...numbers);
  const min = Math.min(...numbers, 0);
  const x = (i) => (values.length === 1 ? 50 : (i / (values.length - 1)) * 100);
  const y = (v) => 22 - (max === min ? 0.5 : (v - min) / (max - min)) * 20;
  const runs = [];
  let run = [];
  values.forEach((v, i) => {
    if (typeof v === 'number') run.push(`${x(i).toFixed(1)},${y(v).toFixed(1)}`);
    else if (run.length) (runs.push(run), (run = []));
  });
  if (run.length) runs.push(run);
  return (
    <svg className="kb-spark" viewBox="0 0 100 24" preserveAspectRatio="none" role="img" aria-label={label}>
      {runs.map((points, i) =>
        points.length > 1 ? (
          <polyline key={i} points={points.join(' ')} fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
        ) : (
          // A point alone, a dot that keeps its shape: a circle would be stretched into a dash by the
          // line's own stretching (preserveAspectRatio none, MI-141).
          <polyline key={i} points={`${points[0]} ${points[0]}`} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        ),
      )}
    </svg>
  );
}

/** The two periods as a CSV file: each figure a line, a column a period. */
function exportCsv(periods) {
  const cell = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const lines = [['Figure', ...periods.map((p) => `${p.from}..${p.to}`)]];
  for (const q of QUESTIONS) {
    lines.push([q.ask, ...periods.map((p) => q.value(p) ?? '')]);
    lines.push([`  n`, ...periods.map((p) => q.n(p))]);
  }
  for (const section of SECTIONS) for (const [label, value] of section.rows) lines.push([`${section.title}: ${label}`, ...periods.map((p) => value(p) ?? '')]);
  const text = `${lines.map((l) => l.map(cell).join(',')).join('\n')}\n`;
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${state.projectId}-insights-${periods[0].from}..${periods[0].to}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** The questions, a figure each with its n and its line over the period; a click lists what is behind it. */
function Questions({ periods }) {
  const [first, second] = periods;
  const [open, setOpen] = useState(null);
  return (
    <>
      <Box className="kb-questions" mb="lg">
        {QUESTIONS.map((q) => {
          const value = q.value(first);
          return (
            <UnstyledButton key={q.id} className="kb-question" data-question={q.id} onClick={() => setOpen(q)} aria-label={`${q.ask} ${shown(value, q.format)}: what is behind it`}>
              <Text size="sm" fw={600}>
                {q.ask}
              </Text>
              <Group gap="sm" align="flex-end" wrap="nowrap" mt={4} className="kb-question-line">
                <Text className="kb-question-figure">{shown(value, q.format)}</Text>
                <Sparkline values={(first.series ?? []).map((b) => b[q.id])} label={`${q.ask}, over ${periodName(first)}`} />
              </Group>
              <Text size="xs" c="dimmed" className="kb-question-n">
                n = {q.n(first)} · {q.says(first)}
              </Text>
              {second && (
                <Text size="xs" c="dimmed">
                  Before: {shown(q.value(second), q.format)} (n = {q.n(second)})
                </Text>
              )}
            </UnstyledButton>
          );
        })}
      </Box>
      {open && <Behind question={open} period={first} onClose={() => setOpen(null)} />}
    </>
  );
}

/** What is behind a question's figure: its cards, each at its address (MI-45), or its reviews or documents. */
function Behind({ question, period, onClose }) {
  const items = period.behind?.[question.id] ?? [];
  const p = state.projectId;
  const name = (id) => state.documents.find((d) => d.id === id)?.name ?? 'A document deleted since';
  const line = (x) => {
    if (question.id === 'reviews') return { key: `CR-${x.review}`, text: `${plural(x.findings, 'finding')}, ${x.accepted} accepted`, open: () => go(p, 'review', x.review) };
    if (question.id === 'memory') return { key: name(x.document), text: plural(x.changes, 'change'), open: () => go(p, 'document', x.document) };
    const text =
      question.id === 'reading'
        ? `${x.read ? 'read the memory first' : 'did not read it first'}${x.days !== null ? ` · ${inDays(x.days)} to done` : ''}`
        : question.id === 'waiting'
          ? `${inHours(x.hours)} in Waiting`
          : x.days !== null
            ? `${inDays(x.days)} from started to done`
            : 'done, never started';
    return { key: x.key, text, open: () => openCard(x.key) };
  };
  return (
    <Modal opened onClose={onClose} title={question.ask} size="md">
      <Text size="sm" c="dimmed" mb="sm">
        {periodName(period)}: {question.says(period)}.
      </Text>
      {items.length ? (
        <Stack gap={4}>
          {items.map((x) => {
            const l = line(x);
            return (
              <Group key={l.key} gap={8} wrap="nowrap" className="kb-behind-line">
                <Anchor
                  component="button"
                  type="button"
                  size="sm"
                  className="kb-flex-none"
                  onClick={() => {
                    onClose();
                    l.open();
                  }}
                >
                  {l.key}
                </Anchor>
                <Text size="sm" c="dimmed" truncate="end">
                  {l.text}
                </Text>
              </Group>
            );
          })}
        </Stack>
      ) : (
        <Text size="sm">Nothing in this period.</Text>
      )}
    </Modal>
  );
}

/** How much the first period's value differs from the second's: +3, −2, 0; nothing without both. */
function change(a, b) {
  if (typeof a !== 'number' || typeof b !== 'number') return '';
  const d = Math.round((a - b) * 10) / 10;
  return d > 0 ? `+${d}` : d < 0 ? `−${-d}` : '0';
}

const periodName = (p) => (p.from === p.to ? formatDay(p.from) : `${formatDay(p.from)} – ${formatDay(p.to)}`);

/** The figures of a period beside another's, a table for each section, and the first period's by model. */
export function Insights({ s }) {
  const [span, setSpan] = useState('30');
  const [custom, setCustom] = useState(() => lastDays(30));
  const periods = (span === 'custom' ? custom : lastDays(Number(span))).filter(([from, to]) => from && to).map(([from, to]) => `${from}..${to}`);
  const asked = periods.join('&');
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  // Read again for other periods, and when the board changes.
  useEffect(() => {
    if (!periods.length) return undefined;
    let gone = false;
    setError(null);
    api('GET', `/api/projects/${encodeURIComponent(s.projectId)}/insights?a=${periods[0]}${periods[1] ? `&b=${periods[1]}` : ''}`)
      .then((answer) => !gone && setData(answer.periods))
      .catch((err) => !gone && setError(message(err)));
    return () => {
      gone = true;
    };
  }, [s.projectId, asked, s.cards]);

  const pick = (i) => (value) => setCustom((both) => both.map((one, j) => (j === i ? value : one)));
  return (
    <Box className="kb-insights">
      <Group gap="sm" align="flex-end" mb="md">
        <SegmentedControl size="xs" data={SPANS} value={span} onChange={setSpan} aria-label="Period" />
        {span === 'custom' && (
          <>
            <DatePickerInput type="range" size="xs" label="Period" value={custom[0]} onChange={pick(0)} allowSingleDateInRange className="kb-insights-range" />
            <DatePickerInput
              type="range"
              size="xs"
              label="Compared with"
              value={custom[1]}
              onChange={pick(1)}
              allowSingleDateInRange
              clearable
              className="kb-insights-range"
            />
          </>
        )}
        <Box className="kb-spacer" />
        {data && (
          <Button size="xs" variant="default" leftSection={<IconDownload size={14} />} onClick={() => exportCsv(data)}>
            Export CSV
          </Button>
        )}
      </Group>
      <Text size="xs" c="dimmed" mb="md">
        To see what the memory does, compare a period when it was open to agents with one when it was kept from them ({linked('Settings → Agents')}).
      </Text>
      {error ? (
        <Text c="red" size="sm">
          {error}
        </Text>
      ) : !data ? (
        <Center py={60}>
          <Loader size="sm" />
        </Center>
      ) : (
        <Figures periods={data} />
      )}
    </Box>
  );
}

function Figures({ periods }) {
  const [first, second] = periods;
  const models = first.models;
  return (
    <>
      <Questions periods={periods} />
      <Title order={3} size="h4" mb="sm">
        All figures
      </Title>
      {SECTIONS.map((section) => (
        <Box key={section.title} mb="lg">
          <Title order={4}>{section.title}</Title>
          <Text size="xs" c="dimmed" mb="xs">
            {typeof section.about === 'function' ? section.about(first) : section.about}
          </Text>
          <Table withTableBorder className="kb-insights-table">
            <Table.Thead>
              <Table.Tr>
                <Table.Th />
                {periods.map((p, i) => (
                  <Table.Th key={i} className="kb-num">
                    {periodName(p)}
                  </Table.Th>
                ))}
                {second && <Table.Th className="kb-num">Change</Table.Th>}
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {section.rows.map(([label, value, format]) => (
                <Table.Tr key={label}>
                  <Table.Td>{label}</Table.Td>
                  {periods.map((p, i) => (
                    <Table.Td key={i} className="kb-num">
                      {shown(value(p), format)}
                    </Table.Td>
                  ))}
                  {second && <Table.Td className="kb-num kb-insights-change">{change(value(first), value(second))}</Table.Td>}
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Box>
      ))}
      <Box mb="lg">
        <Title order={4}>By model</Title>
        <Text size="xs" c="dimmed" mb="xs">
          In {periodName(first)}: the cards done that each model worked on (it held them with claim_card), and the reviews it recorded.
        </Text>
        {models.length ? (
          <Box className="kb-insights-scroll">
            <Table withTableBorder className="kb-insights-table kb-insights-models">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Model</Table.Th>
                  <Table.Th>Harness</Table.Th>
                  <Table.Th className="kb-num">Cards done</Table.Th>
                  <Table.Th className="kb-num">Median days</Table.Th>
                  <Table.Th className="kb-num">Reviews</Table.Th>
                  <Table.Th className="kb-num">Findings</Table.Th>
                  <Table.Th className="kb-num">Accepted</Table.Th>
                  <Table.Th className="kb-num">Rejected</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {models.map((m) => (
                  <Table.Tr key={`${m.harness}|${m.model}`}>
                    <Table.Td>{m.model}</Table.Td>
                    <Table.Td>{m.harness}</Table.Td>
                    <Table.Td className="kb-num">{m.done}</Table.Td>
                    <Table.Td className="kb-num">{shown(m.days, inDays)}</Table.Td>
                    <Table.Td className="kb-num">{m.reviews}</Table.Td>
                    <Table.Td className="kb-num">{m.findings}</Table.Td>
                    <Table.Td className="kb-num">{m.accepted}</Table.Td>
                    <Table.Td className="kb-num">{m.rejected}</Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Box>
        ) : (
          <Text size="sm" c="dimmed">
            No model signed work done in this period.
          </Text>
        )}
      </Box>
    </>
  );
}
