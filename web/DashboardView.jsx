import { Badge, Box, Button, Center, Checkbox, Group, Loader, Modal, Select, Stack, Tabs, Text, Textarea, Title, UnstyledButton } from '@mantine/core';
import { IconChartBar, IconChecks, IconLayoutDashboard } from '@tabler/icons-react';
import dayjs from 'dayjs';
import { useState } from 'react';
import { dueState } from './Board.jsx';
import { Flow } from './DashboardFlow.jsx';
import { GetStarted } from './GetStarted.jsx';
import { Insights } from './InsightsView.jsx';
import { acceptCard, acceptCards, api, canWrite, closeCard, formatDay, formatInstant, message, openCard, projectUrl, refreshInbox, reloadProject, render, setCardAside, setCardsAside, state, toast } from './legacy.js';
import { go } from './route.js';
import { SeverityBadge } from './reviews.jsx';
import { useBoardState } from './store.js';
import { PageTitle } from './explain.jsx';
import { WorkingNow } from './WorkingNow.jsx';

// The parts of GET /api/inbox, and how much each line counts: a project's proposed cards, its
// files for the vault and its changes of the memory and of its entities come as one line, and count
// as many as they are, as the dashboard shows them.
const PARTS = { decisions: 1, skills: 1, triage: 1, questions: 1, waiting: 1, due: 1, merged: 1, proposed: (p) => p.cards, vault: (v) => v.files, memory: (m) => m.changes, entities: (e) => e.changes, advice: 1 };

/** How many things wait on the user: in every project (the sidebar's count), or in one. */
export function inboxCount(inbox, project = null) {
  if (!inbox) return 0;
  return Object.entries(PARTS).reduce(
    (n, [part, weight]) =>
      n + (inbox[part] ?? []).filter((item) => !project || item.project === project).reduce((m, item) => m + (weight === 1 ? 1 : weight(item)), 0),
    0,
  );
}

/**
 * The agents' advice on decisions, accepted several at once, the exception to one at a time
 * (MI-53): each line as its advice says (accept it, reject it with its reason, keep it always in
 * memory), and for one to be accepted its first lines and the owner's word on whether it needs no
 * cards. Nothing is ticked at the start: the owner ticks each one.
 */
/**
 * The proposed cards, sorted at once (MI-111): tick those to take into To do, or to set aside
 * (Settings → Deleted brings each back), each opening first for whoever wants to read it.
 */
function SortProposed({ cards }) {
  const [picked, setPicked] = useState(null);
  const [busy, setBusy] = useState(false);
  const chosen = picked ? cards.filter((c) => picked.has(c.key)) : [];
  const run = async (what) => {
    setBusy(true);
    try {
      await what(chosen.map((c) => c.key));
      setPicked(null);
    } catch (err) {
      toast(message(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button size="compact-xs" variant="default" leftSection={<IconChecks size={14} />} onClick={() => setPicked(new Set(cards.map((c) => c.key)))}>
        Sort the proposed…
      </Button>
      <Modal opened={picked !== null} onClose={() => setPicked(null)} title={`The ${plural(cards.length, 'proposed card')}`} size="lg">
        <Text size="sm" c="dimmed" mb="sm">
          Tick the cards to take into To do, where agents take them, or to set aside. Open any you want to read in full first.
        </Text>
        <Stack gap={6} className="kb-sort-proposed">
          {picked &&
            cards.map((c) => (
              <Group key={c.key} gap="xs" wrap="nowrap">
                <Checkbox
                  checked={picked.has(c.key)}
                  onChange={(e) => {
                    const on = e.currentTarget.checked;
                    setPicked((was) => {
                      const next = new Set(was);
                      if (on) next.add(c.key);
                      else next.delete(c.key);
                      return next;
                    });
                  }}
                  aria-label={`${c.key} ${c.title}`}
                />
                <UnstyledButton className="kb-grow" onClick={() => openCard(c.key)}>
                  <Text size="sm" truncate="end">
                    <span className="kb-key">{c.key}</span> {c.title}
                  </Text>
                  {c.group && (
                    <Text size="xs" c="dimmed" truncate="end">
                      {c.group}
                    </Text>
                  )}
                </UnstyledButton>
              </Group>
            ))}
        </Stack>
        <Group justify="flex-end" gap="xs" mt="md">
          <Button variant="default" disabled={!chosen.length} loading={busy} onClick={() => run(setCardsAside)}>
            Set aside {chosen.length || ''}
          </Button>
          <Button disabled={!chosen.length} loading={busy} onClick={() => run(acceptCards)}>
            Accept {chosen.length || ''}
          </Button>
        </Group>
      </Modal>
    </>
  );
}

function AcceptSeveral({ decisions }) {
  const [picked, setPicked] = useState(null);
  const [busy, setBusy] = useState(false);
  if (!decisions.length) return null;
  const id = (d) => `${d.project}/${d.number}`;
  const open = () => setPicked(new Map(decisions.map((d) => [id(d), { on: false, noCards: Boolean(d.advice.noCards) }])));
  const set = (d, change) => setPicked((was) => new Map(was).set(id(d), { ...was.get(id(d)), ...change }));
  const chosen = picked ? decisions.filter((d) => picked.get(id(d))?.on) : [];
  const what = (d) =>
    d.advice.action === 'accept'
      ? 'Accept it'
      : d.advice.action === 'memory'
        ? 'Keep it always in memory'
        : d.advice.action === 'gist'
          ? `Its gist: ${d.advice.gist}${d.advice.from ? ` (in place of: ${d.advice.from})` : ''}`
          : `Reject it: ${d.advice.reason || 'no reason given'}`;
  const confirm = async () => {
    setBusy(true);
    let confirmed = 0;
    let skipped = 0;
    try {
      for (const project of [...new Set(chosen.map((d) => d.project))]) {
        const adrs = chosen.filter((d) => d.project === project).map((d) => ({ number: d.number, ...(d.advice.action === 'accept' ? { noCards: picked.get(id(d)).noCards } : {}) }));
        const result = await api('POST', `/api/projects/${encodeURIComponent(project)}/adrs/confirm`, { adrs });
        confirmed += result.confirmed.length;
        skipped += result.skipped.length;
        if (project === state.projectId) await reloadProject();
      }
      setPicked(null);
      toast(`The advice on ${plural(confirmed, 'decision')} accepted${skipped ? `; ${skipped} changed meanwhile, left as they are` : ''}.`);
    } catch (err) {
      toast(message(err));
    } finally {
      setBusy(false);
      await refreshInbox();
      render();
    }
  };
  return (
    <>
      <Button size="compact-xs" variant="default" leftSection={<IconChecks size={14} />} onClick={open}>
        Accept several…
      </Button>
      <Modal opened={picked !== null} onClose={() => setPicked(null)} title="Accept the agents’ advice" size="lg">
        <Text size="sm" c="dimmed" mb="sm">
          Tick the decisions whose advice you accept: each goes as its advice says. Open any you want to read in full first; for one you accept, say
          whether it needs no cards (its code carries it out already).
        </Text>
        <Stack gap="xs">
          {picked &&
            decisions.map((d) => {
              const pick = picked.get(id(d));
              return (
                <Box key={id(d)} className="kb-confirm-row">
                  <Checkbox checked={pick.on} onChange={(e) => set(d, { on: e.currentTarget.checked })} label={`${d.key} ${d.title}`} description={what(d)} />
                  {d.opening && (
                    <Text size="xs" c="dimmed" ml={30} mt={4} lineClamp={3} className="kb-confirm-opening">
                      {d.opening}
                    </Text>
                  )}
                  {d.advice.action === 'accept' && (
                    <Checkbox
                      size="xs"
                      ml={30}
                      mt={4}
                      disabled={!pick.on}
                      checked={pick.noCards}
                      onChange={(e) => set(d, { noCards: e.currentTarget.checked })}
                      label="Needs no cards"
                    />
                  )}
                </Box>
              );
            })}
        </Stack>
        <Group justify="flex-end" mt="md" gap="xs">
          <Button variant="default" size="xs" onClick={() => setPicked(null)}>
            Cancel
          </Button>
          <Button size="xs" disabled={busy || !chosen.length} onClick={confirm}>
            Accept {chosen.length || ''}
          </Button>
        </Group>
      </Modal>
    </>
  );
}

const ADVICE = { accept: 'accept it', reject: 'reject it', memory: 'keep it always in memory', gist: 'write its gist' };
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * The project's dashboard, two tabs: its Overview, how work moves through it, live, and below it
 * what waits on the user in it, one queue (what waits in their other projects is a click away;
 * its lines are those of GET /api/inbox for this project); and its Insights, what work in it
 * came to over a period, beside another.
 */
export function DashboardView({ tab = 'now' }) {
  const s = useBoardState();
  const p = s.project;
  if (!p) {
    return (
      <Center py={80}>
        <Loader size="sm" />
      </Center>
    );
  }
  return (
    <Box className="kb-dash">
      <Box className="kb-intro">
        <PageTitle
          explain={
            tab === 'insights'
              ? `What work in ${p.name} came to over a period, beside the one before it or another you pick.`
              : `What waits on you in ${p.name}, what holds up the most first, and how work moves through it: each step of the flow opens its page.`
          }
        >
          Dashboard
        </PageTitle>
      </Box>
      <Tabs value={tab} onChange={(next) => go(p.id, 'dashboard', next)} keepMounted={false} mb="md">
        <Tabs.List>
          <Tabs.Tab value="now" leftSection={<IconLayoutDashboard size={15} />}>
            Overview
          </Tabs.Tab>
          <Tabs.Tab value="insights" leftSection={<IconChartBar size={15} />}>
            Insights
          </Tabs.Tab>
        </Tabs.List>
      </Tabs>
      {tab === 'insights' ? (
        <Insights s={s} />
      ) : (
        <>
          <GetStarted p={p} />
          {/* The flow's tiles whole on a project without work, a thin strip once it has some (MI-48). */}
          <Flow s={s} strip={s.cards.length > 0 || s.adrs.length > 0} />
          <WorkingNow s={s} />
          <Pending s={s} />
        </>
      )}
    </Box>
  );
}

/** How long ago an instant was, in words: "2 hours ago", "3 days ago". */
export function ago(iso, now = Date.now()) {
  const ms = now - Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const minutes = Math.round(ms / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${plural(minutes, 'minute')} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${plural(hours, 'hour')} ago`;
  const days = Math.round(hours / 24);
  return days < 30 ? `${plural(days, 'day')} ago` : `on ${formatDay(String(iso).slice(0, 10))}`;
}

/** When a due day is, in words: today, tomorrow, in 3 days. */
function dueIn(day) {
  const days = dayjs(day).startOf('day').diff(dayjs().startOf('day'), 'day');
  return days <= 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`;
}

// The kinds of the queue, in the order of what each holds up (MI-48): an agent waiting for an
// answer first, then decisions, then findings (they keep cards from Done), then proposed cards,
// then what is due or late, then merged work left open (MI-166), then the rest.
export const QUEUE = ['question', 'mention', 'waiting', 'decision', 'skill', 'findings', 'proposed', 'due', 'merged', 'memory', 'entities', 'vault', 'assistant'];
const KIND_LABEL = { question: 'Question', mention: 'Mention', waiting: 'Waiting', decision: 'Decision', skill: 'Skill', findings: 'Findings', proposed: 'Proposed', due: 'Due', merged: 'Merged', memory: 'Memory', entities: 'Entities', vault: 'Vault', assistant: 'Assistant' };
const KIND_COLOR = { question: 'violet', mention: 'violet', waiting: 'orange', decision: 'grape', skill: 'grape', findings: 'red', proposed: 'blue', due: 'orange', merged: 'green', memory: 'teal', entities: 'indigo', vault: 'gray', assistant: 'cyan' };
const byTime = (a, b) => String(a).localeCompare(String(b));

/**
 * What waits on the user in the open project, as one queue (MI-48): each line its kind, its card
 * or decision, a line of why now, and its action, in QUEUE's order and, within a kind, the one
 * waiting longest first (the rest, the newest first).
 */
export function queue(s, inbox, { onAdvice = () => {} } = {}) {
  const id = s.projectId;
  const mine = (part) => (inbox?.[part] ?? []).filter((item) => item.project === id);
  const waitingOn = (key) => s.cards.filter((c) => c.status !== 'done' && (c.blockedBy ?? []).some((b) => b.key === key)).map((c) => c.key);
  const holds = (key) => {
    const waiters = waitingOn(key);
    return waiters.length ? `; ${waiters.join(', ')} ${waiters.length === 1 ? 'waits' : 'wait'} on it` : '';
  };
  const open = { label: 'Open', run: null };
  const items = [];
  for (const c of [...mine('questions')].sort((a, b) => byTime(a.comment.at, b.comment.at))) {
    items.push({
      kind: 'question',
      id: `question:${c.key}`,
      label: c.key,
      title: c.title,
      why: `An agent asked ${ago(c.comment.at)}${holds(c.key)}: ${c.comment.body}`,
      since: c.comment.at,
      // The card waits on the answer, and the cards that wait on it.
      unblocks: 1 + waitingOn(c.key).length,
      open: () => openCard(c.key),
      actions: [{ label: 'Answer', run: () => openCard(c.key), primary: true }],
    });
  }
  // A comment that mentions the user (MI-73), until they open the card.
  for (const m of [...mine('mentions')].sort((a, b) => byTime(a.at, b.at))) {
    items.push({
      kind: 'mention',
      id: `mention:${m.comment.id}`,
      label: m.key,
      title: m.title,
      why: `${m.comment.author || 'Someone'}${m.comment.agent ? '’s agent' : ''} mentioned you ${ago(m.at)}: ${m.comment.body}`,
      since: m.at,
      unblocks: 1 + waitingOn(m.key).length,
      open: () => openCard(m.key),
      actions: [{ label: 'Answer', run: () => openCard(m.key), primary: true }],
    });
  }
  for (const c of [...mine('waiting')].sort((a, b) => byTime(a.at, b.at))) {
    items.push({
      kind: 'waiting',
      id: `waiting:${c.key}`,
      label: c.key,
      title: c.title,
      why: `${c.waitingOnYou ? 'Waits on you' : 'In Waiting'}${c.at ? ` since ${ago(c.at)}` : ''}${holds(c.key)}${c.comment ? `: ${c.comment.body}` : ''}`,
      since: c.at,
      unblocks: 1 + waitingOn(c.key).length,
      open: () => openCard(c.key),
      actions: [{ ...open, run: () => openCard(c.key) }],
    });
  }
  for (const d of [...mine('decisions')].sort((a, b) => byTime(a.at, b.at))) {
    items.push({
      kind: 'decision',
      id: `decision:${d.number}`,
      label: d.key,
      title: d.title,
      why: d.advice
        ? `An agent advises to ${ADVICE[d.advice.action] ?? d.advice.action}${d.advice.noCards ? ', needing no cards' : ''}${d.advice.action === 'gist' ? `: ${d.advice.gist}` : d.advice.reason ? `: ${d.advice.reason}` : ''}`
        : `Proposed ${ago(d.at)}, waiting for your decision`,
      since: d.at,
      // Its open cards wait on it.
      unblocks: (s.adrs.find((a) => a.number === d.number)?.cards ?? []).filter((c) => !c.deleted && c.status !== 'done').length,
      open: () => go(id, 'adr', d.number),
      actions: [{ label: 'Decide', run: () => go(id, 'adr', d.number), primary: true }],
    });
  }
  // A skill or a version an agent proposed (ADR-9): no agent gets it until the owner accepts it.
  for (const x of mine('skills')) {
    items.push({
      kind: 'skill',
      id: `skill:${x.id}`,
      label: x.name,
      title: x.new ? `A new skill: ${x.name}` : `A new version of ${x.skill}`,
      why: `Proposed${x.agent ? ' by an agent' : ''} ${ago(x.at)}${x.note ? `: ${x.note}` : ''}`,
      since: x.at,
      unblocks: 0,
      open: () => go(id, 'skills', 'proposals'),
      actions: [{ label: 'Decide', run: () => go(id, 'skills', 'proposals'), primary: true }],
    });
  }
  const severe = (r) => r.critical * 1000 + r.high;
  for (const r of [...mine('triage')].sort((a, b) => severe(b) - severe(a) || byTime(a.at, b.at))) {
    const cards = r.cards ?? [];
    items.push({
      kind: 'findings',
      id: `findings:${r.number}`,
      label: r.key,
      title: r.title,
      why: [
        `${plural(r.findings, 'finding')} to triage`,
        cards.length ? `${cards.length === 1 ? 'keeps' : 'keep'} ${cards.join(', ')} from Done` : `recorded ${ago(r.at)}`,
        r.suggested ? `${r.suggested} with an agent’s suggestion` : '',
      ]
        .filter(Boolean)
        .join(' · '),
      severity: [r.critical > 0 && 'critical', r.high > 0 && 'high'].filter(Boolean),
      since: r.at,
      unblocks: cards.length,
      open: () => go(id, 'review', r.number),
      actions: [{ label: 'Triage', run: () => go(id, 'review', r.number), primary: true }],
    });
  }
  const proposed = s.cards.filter((c) => c.status === 'proposed').sort((a, b) => byTime(a.created, b.created) || a.order - b.order);
  for (const c of proposed) {
    items.push({
      kind: 'proposed',
      id: `proposed:${c.key}`,
      label: c.key,
      title: c.title,
      why: `An agent proposed it${c.created ? ` on ${formatDay(c.created)}` : ''}${c.group ? ` · ${c.group}` : ''}`,
      since: c.created,
      unblocks: waitingOn(c.key).length,
      open: () => openCard(c.key),
      actions: canWrite()
        ? [
            { label: 'Accept', run: () => acceptCard(c.key), primary: true },
            { label: 'Set aside', run: () => setCardAside(c.key) },
          ]
        : [{ ...open, run: () => openCard(c.key) }],
    });
  }
  for (const c of [...mine('due')].sort((a, b) => byTime(a.due, b.due))) {
    const late = dueState(c) === 'late';
    items.push({
      kind: 'due',
      id: `due:${c.key}`,
      kindLabel: late ? 'Late' : 'Due',
      kindColor: late ? 'red' : undefined,
      label: c.key,
      title: c.title,
      why: late ? `Late: was due ${formatDay(c.due)}${holds(c.key)}` : `Due ${dueIn(c.due)}, ${formatDay(c.due)}${holds(c.key)}`,
      unblocks: waitingOn(c.key).length,
      open: () => openCard(c.key),
      actions: [{ ...open, run: () => openCard(c.key) }],
    });
  }
  // Work merged on GitHub, the card still open and held by nobody (MI-166): someone closes it.
  for (const c of [...mine('merged')].sort((a, b) => byTime(a.at, b.at))) {
    const what = c.link.kind === 'pull' ? `Pull request #${c.link.ref}` : `Commit ${c.link.ref.slice(0, 7)}`;
    items.push({
      kind: 'merged',
      id: `merged:${c.key}`,
      label: c.key,
      title: c.title,
      why: `${what} merged ${ago(c.at)}, and nobody holds the card${holds(c.key)}`,
      since: c.at,
      unblocks: waitingOn(c.key).length,
      open: () => openCard(c.key),
      actions: canWrite()
        ? [
            { label: 'Move to Done', run: () => closeCard(c.key), primary: true },
            { ...open, run: () => openCard(c.key) },
          ]
        : [{ ...open, run: () => openCard(c.key) }],
    });
  }
  const rest = [];
  for (const m of mine('memory')) {
    rest.push({
      kind: 'memory',
      id: 'memory',
      at: m.at,
      label: 'Memory',
      title: `${plural(m.changes, 'change')} to the memory since you looked`,
      why: `The latest to ${m.latest}, ${ago(m.at)}${m.agents ? ', by an agent' : ''}`,
      open: () => go(id, 'memory', 'changes'),
      actions: [{ label: 'See them', run: () => go(id, 'memory', 'changes') }],
    });
  }
  // What others wrote in its entities, which holds at once (ADR-7): seen, and undone, on their page.
  for (const e of mine('entities')) {
    rest.push({
      kind: 'entities',
      id: 'entities',
      at: e.at,
      label: 'Entities',
      title: `${plural(e.changes, 'change')} to the entities since you looked`,
      why: `The latest to ${e.latest}, ${ago(e.at)}${e.agents ? ', by an agent' : ''}`,
      open: () => go(id, 'entities', 'changes'),
      actions: [{ label: 'See them', run: () => go(id, 'entities', 'changes') }],
    });
  }
  for (const v of mine('vault')) {
    rest.push({
      kind: 'vault',
      id: 'vault',
      at: v.at,
      label: 'Vault',
      title: `${plural(v.files, 'file')} sealed for the vault`,
      why: `The latest ${ago(v.at)}: open the vault to take them in`,
      open: () => go(id, 'vault', 'files'),
      actions: [{ label: 'Open the vault', run: () => go(id, 'vault', 'files') }],
    });
  }
  for (const a of mine('advice')) {
    const t = adviceText(a);
    rest.push({
      kind: 'assistant',
      id: `assistant:${a.id}`,
      at: a.at,
      label: t.label,
      title: t.title,
      why: t.detail,
      open: () => onAdvice(a),
      actions: [{ ...open, run: () => onAdvice(a) }],
    });
  }
  // What holds up the most cards first (MI-111), the kinds' order and each one's age kept among equals.
  return [...items.sort((a, b) => (b.unblocks ?? 0) - (a.unblocks ?? 0)), ...rest.sort((a, b) => byTime(b.at, a.at)).map((r) => ({ ...r, since: r.at }))];
}

// The lines the queue shows before Show more.
const LINES = 8;

/** What waits on the user in the open project, one queue (MI-48); and in their others, a count. */
function Pending({ s }) {
  const [all, setAll] = useState(false);
  const [advice, setAdvice] = useState(null);
  const inbox = s.inbox;
  const id = s.projectId;
  if (!inbox) {
    return (
      <Center py={40}>
        <Loader size="sm" />
      </Center>
    );
  }
  const items = queue(s, inbox, { onAdvice: setAdvice });
  const advised = (inbox.decisions ?? []).filter((d) => d.project === id && d.advice);
  const others = s.projects.filter((p) => p.id !== id).map((p) => ({ id: p.id, name: p.name, count: inboxCount(inbox, p.id) })).filter((p) => p.count > 0);
  const shown = all ? items : items.slice(0, LINES);
  const proposedHere = s.cards.filter((c) => c.status === 'proposed').sort((a, b) => byTime(a.created, b.created) || a.order - b.order);
  return (
    <Box component="section" mt="lg" aria-label="Waiting on you">
      <Group gap={8} mb="sm">
        {/* No count beside it (MI-173): the lines below say what waits, and a sum of changes read as work. */}
        <Title order={4}>Waiting on you</Title>
        <Box className="kb-spacer" />
        {advised.length > 1 && <AcceptSeveral decisions={advised} />}
        {canWrite() && proposedHere.length > 1 && <SortProposed cards={proposedHere} />}
        {others.length > 0 && (
          <Group gap={6}>
            <Text size="xs" c="dimmed">
              In your other projects:
            </Text>
            {others.map((o) => (
              <Button key={o.id} size="compact-xs" variant="light" color="primary" onClick={() => go(o.id, 'dashboard')}>
                {o.name} · {o.count}
              </Button>
            ))}
          </Group>
        )}
      </Group>
      {items.length === 0 ? (
        <Text c="dimmed" size="sm">
          Nothing waits on you in {s.project.name}.
        </Text>
      ) : (
        <Stack gap={0} className="kb-queue" role="list">
          {shown.map((item) => (
            <QueueLine key={item.id} item={item} />
          ))}
        </Stack>
      )}
      {items.length > LINES && (
        <Button variant="subtle" size="xs" mt={6} onClick={() => setAll((a) => !a)}>
          {all ? 'Show fewer' : `Show ${items.length - LINES} more`}
        </Button>
      )}
      {advice && <AdviceModal advice={advice} onClose={() => setAdvice(null)} />}
    </Box>
  );
}

/** A line of the queue: its kind, its card or decision, why now, and its action. */
function QueueLine({ item }) {
  return (
    <Box className="kb-queue-line" data-kind={item.kind} role="listitem">
      <Badge size="xs" variant="light" radius="sm" color={item.kindColor ?? KIND_COLOR[item.kind]} className="kb-queue-kind">
        {item.kindLabel ?? KIND_LABEL[item.kind]}
      </Badge>
      <UnstyledButton className="kb-queue-main" onClick={item.open}>
        <Group gap={8} wrap="nowrap">
          <Text className="kb-key kb-flex-none">{item.label}</Text>
          <Text size="sm" fw={500} truncate="end" className="kb-grow">
            {item.title}
          </Text>
          {item.severity?.map((sv) => (
            <SeverityBadge key={sv} severity={sv} size="xs" />
          ))}
        </Group>
        <Text size="xs" c="dimmed" lineClamp={2} className="kb-queue-why">
          {item.why}
        </Text>
        {(item.unblocks > 0 || item.since) && (
          <Group gap={8} mt={2} wrap="nowrap" className="kb-queue-meta">
            {item.unblocks > 0 && (
              <Text size="xs" fw={600} c="orange" className="kb-queue-holds">
                Holds up {plural(item.unblocks, 'card')}
              </Text>
            )}
            {item.since && (
              <Text size="xs" c="dimmed" className="kb-queue-since" title={formatInstant(item.since)}>
                Waiting {ago(item.since).replace(/ ago$/, '')}
              </Text>
            )}
          </Group>
        )}
      </UnstyledButton>
      <Group gap={6} wrap="nowrap" className="kb-queue-actions">
        {item.actions.map((a) => (
          <Button key={a.label} size="compact-xs" variant={a.primary ? 'light' : 'default'} onClick={a.run}>
            {a.label}
          </Button>
        ))}
      </Group>
    </Box>
  );
}

/**
 * What the memory's assistant says of an advice: a line for the Dashboard (MI-23). It is about a
 * Memory document, or about an entity (MI-90); the other place it names may be either too.
 */
export function adviceText(a) {
  const s = a.source ?? {};
  const doc = a.entity ? (a.entity.name ?? 'An entity') : (a.document?.name ?? 'A document');
  if (a.kind === 'stale') {
    const because = s.kind === 'card' ? `${s.key} is done` : s.kind === 'adr' ? `${s.key} is ${s.status}` : `${s.repo}#${s.ref} of ${s.key} was merged`;
    return { label: 'Stale', title: `${doc} may be out of date`, detail: `${because}: ${s.title}` };
  }
  const other = s.kind === 'adr' ? `${s.key} ${s.title}` : s.kind === 'entity' ? `the entity ${s.name}` : `the document ${s.name}`;
  if (a.kind === 'contradiction') return { label: 'Clash', title: `${doc} may contradict ${other}`, detail: 'An agent wrote it: read both.' };
  // An entity and a document, or two entities: one fact, two homes (ADR-7).
  if (a.kind === 'repeat') return { label: 'Repeat', title: `${doc} may repeat ${other}`, detail: a.entity || s.kind === 'entity' ? 'A fact has one home: an entity or a document.' : 'Repeats take the memory’s budget.' };
  return { label: s.key ?? 'Comment', title: `A decision in a comment on ${s.key}`, detail: `${s.author}: ${s.excerpt}` };
}

function AdviceModal({ advice, onClose }) {
  const s = advice.source ?? {};
  const t = adviceText(advice);
  const memoryDocs = (state.documents ?? []).filter((d) => (state.folders ?? []).some((f) => f.id === d.folder && f.name.toLowerCase() === 'memory'));
  const [document, setDocument] = useState(memoryDocs.find((d) => /decided/i.test(d.name))?.id ?? memoryDocs[0]?.id ?? null);
  const [text, setText] = useState(advice.kind === 'decision' ? `- ${s.excerpt} (${s.author}, ${s.key}, ${formatDay(advice.at.slice(0, 10))})` : '');
  const [busy, setBusy] = useState(false);
  const close = async (body) => {
    setBusy(true);
    try {
      await api('POST', `${projectUrl()}/advice/${advice.id}`, body);
      toast(body.action === 'add' ? 'Added to the memory' : 'Dismissed');
      onClose();
      await refreshInbox();
      if (body.action === 'add') await reloadProject();
    } catch (err) {
      toast(message(err), 'error');
    } finally {
      setBusy(false);
    }
  };
  const openSource = () => {
    onClose();
    if (s.kind === 'adr') go(state.projectId, 'adr', Number(String(s.key).slice(4)));
    else if (s.kind === 'document') go(state.projectId, 'document', s.id);
    else if (s.kind === 'entity') go(state.projectId, 'entity', s.id);
    else openCard(s.key);
  };
  return (
    <Modal opened onClose={onClose} title={t.title} size="lg">
      <Stack gap="sm">
        <Text size="sm">{t.detail}</Text>
        <Text size="xs" c="dimmed">
          {advice.model} · {Math.round(advice.score * 100)}% sure · {formatInstant(advice.at)}
        </Text>
        {advice.kind === 'decision' && (
          <>
            <Select
              label="Add it to"
              data={memoryDocs.map((d) => ({ value: d.id, label: d.name }))}
              value={document}
              onChange={setDocument}
              allowDeselect={false}
              comboboxProps={{ withinPortal: false }}
            />
            <Textarea label="The line it adds, at the end" value={text} onChange={(e) => setText(e.currentTarget.value)} autosize minRows={2} maxRows={8} />
          </>
        )}
        <Group gap={8} justify="flex-end">
          <Button variant="subtle" onClick={openSource}>
            Open {s.kind === 'adr' ? s.key : s.kind === 'document' || s.kind === 'entity' ? s.name : s.key}
          </Button>
          {advice.entity && (
            <Button variant="subtle" onClick={() => (onClose(), go(state.projectId, 'entity', advice.entity.id))}>
              Open {advice.entity.name}
            </Button>
          )}
          {advice.document && (
            <Button variant="subtle" onClick={() => (onClose(), go(state.projectId, 'document', advice.document.id))}>
              Open {advice.document.name}
            </Button>
          )}
          <Button variant="default" loading={busy} onClick={() => close({ action: 'dismiss' })}>
            Dismiss
          </Button>
          {advice.kind === 'decision' && (
            <Button loading={busy} disabled={!document || !text.trim()} onClick={() => close({ action: 'add', document, text })}>
              Add to the memory
            </Button>
          )}
        </Group>
      </Stack>
    </Modal>
  );
}
