// The Dashboard's flow (DashboardView.jsx): a tile for each step a card or a decision goes
// through, with how much is at it now, each opening its page; between them, what happens along
// the way. The steps that are the user's are marked while something waits at them. A phone
// stacks the tiles. Decisions lead back to cards (MI-97): an accepted one's cards go to the board.
import { Box, Text, UnstyledButton } from '@mantine/core';
import { IconArrowsDownUp, IconChevronRight, IconCornerLeftUp } from '@tabler/icons-react';
import dayjs from 'dayjs';
import { go } from './route.js';

// Each step: its name, the page it opens, what it is, and whether it waits on the user.
export const STEPS = {
  proposed: { name: 'Proposed', page: 'tasks', about: 'New work agents found', yours: true },
  todo: { name: 'To do', page: 'tasks', about: 'Ready, in your order' },
  doing: { name: 'In progress', page: 'tasks', about: 'An agent at work' },
  waiting: { name: 'Waiting', page: 'tasks', about: 'A question for you', yours: true },
  review: { name: 'Review', page: 'reviews', about: 'Findings to triage', yours: true },
  done: { name: 'Done', page: 'tasks', about: 'Finished' },
  adr_proposed: { name: 'Proposed decisions', page: 'adrs', about: 'ADRs to accept or reject', yours: true },
  adr_accepted: { name: 'Accepted decisions', page: 'adrs', about: 'What you decided' },
  adr_cards: { name: 'Carrying out decisions', page: 'adrs', about: 'Open cards that carry out accepted decisions' },
  memory: { name: 'Memory', page: 'memory', about: 'Every agent reads it first, and keeps it up to date' },
};

// The steps a strip shows (MI-48), in the flow's order.
const STRIP = ['proposed', 'todo', 'doing', 'waiting', 'review', 'done', 'adr_proposed', 'adr_cards', 'memory'];

/**
 * How work moves, live: the project's numbers now at each step, each step opening its page. A
 * project with work has it as a strip, its numbers alone; a new one, as tiles saying each step.
 */
export function Flow({ s, strip = false }) {
  const id = s.projectId;
  const count = (status) => s.cards.filter((c) => c.status === status).length;
  const decisions = (status) => s.adrs.filter((a) => a.status === status).length;
  const folder = s.folders.find((f) => f.name.toLowerCase() === 'memory');
  // The project's own columns are not steps of the flow: their cards are named under it.
  const own = (s.project.columns ?? []).filter((c) => !c.standard).map((c) => ({ ...c, cards: count(c.id) })).filter((c) => c.cards > 0);
  const week = dayjs().subtract(6, 'day').format('YYYY-MM-DD');
  const doneThisWeek = s.cards.filter((c) => c.status === 'done' && c.done >= week).length;
  const kept = s.adrs.filter((a) => a.status === 'accepted' && a.inMemory).length;
  // The open cards that carry out an accepted decision, each once however many it carries out.
  const carrying = new Set(
    s.adrs.filter((a) => a.status === 'accepted').flatMap((a) => (a.cards ?? []).filter((c) => !c.deleted && c.status !== 'done').map((c) => c.key)),
  ).size;
  const values = {
    proposed: count('proposed'),
    todo: count('todo'),
    doing: count('doing'),
    waiting: count('waiting'),
    review: s.reviews.reduce((n, r) => n + r.counts.untriaged, 0),
    done: count('done'),
    adr_proposed: decisions('proposed'),
    adr_accepted: decisions('accepted'),
    adr_cards: carrying,
    memory: folder ? s.documents.filter((d) => d.folder === folder.id).length : 0,
  };
  const about = {
    done: doneThisWeek ? `${doneThisWeek} in the last 7 days` : undefined,
    adr_accepted: kept ? `What you decided; ${kept} kept in memory` : undefined,
  };
  if (strip) {
    return (
      <Box className="kb-flow-strip" component="nav" aria-label="How work moves">
        {STRIP.map((name) => {
          const { name: label, yours } = STEPS[name];
          return (
            <UnstyledButton
              key={name}
              className="kb-flow-chip"
              data-step={name}
              data-waits={(yours && values[name] > 0) || undefined}
              title={about[name] ?? STEPS[name].about}
              onClick={() => go(id, STEPS[name].page)}
            >
              <span className="kb-flow-chip-count">{values[name]}</span> {label}
            </UnstyledButton>
          );
        })}
      </Box>
    );
  }
  const step = (name, slim = false) => (
    <Step key={name} name={name} value={values[name]} about={about[name]} slim={slim} onClick={() => go(id, STEPS[name].page)} />
  );

  return (
    <Box className="kb-flow" component="section" aria-label="How work moves">
      <Text className="kb-flow-lane">Cards</Text>
      <Box className="kb-flow-row kb-flow-cards">
        {step('proposed')}
        <Arrow says="you take it" />
        {step('todo')}
        <Arrow says="an agent claims it" />
        {step('doing')}
        {/* Waiting hangs under In progress: a question goes out, and its answer comes back. */}
        <Box className="kb-flow-loop">
          <IconArrowsDownUp size={16} aria-hidden />
          <span className="kb-flow-says">it asks, you answer</span>
        </Box>
        {step('waiting', true)}
        <Arrow says="an agent reviews it" />
        {step('review')}
        <Arrow says="you triage" />
        {step('done')}
      </Box>
      <Text className="kb-flow-lane">Decisions and memory</Text>
      <Box className="kb-flow-row kb-flow-decisions">
        {step('adr_proposed', true)}
        <Arrow says="you accept" />
        {step('adr_accepted', true)}
        {/* Above Accepted decisions, the way back up to the cards: theirs go to the board. */}
        <UnstyledButton
          className="kb-flow-back"
          data-step="adr_cards"
          title={STEPS.adr_cards.about}
          aria-label={`${STEPS.adr_cards.name}: ${values.adr_cards}`}
          onClick={() => go(id, STEPS.adr_cards.page)}
        >
          <IconCornerLeftUp size={16} aria-hidden />
          <span className="kb-flow-says">their cards go to the board</span>
          <span className="kb-flow-back-count">{values.adr_cards} open</span>
        </UnstyledButton>
        <Arrow says="you keep it in memory" />
        {step('memory', true)}
      </Box>
      {own.length > 0 && (
        <Text size="xs" c="dimmed" className="kb-flow-own">
          In the project’s own columns: {own.map((c) => `${c.label} ${c.cards}`).join(' · ')}
        </Text>
      )}
    </Box>
  );
}

/** A step: how many are at it, its name and what it is; the user's glows while something waits at it. */
function Step({ name, value, about, slim, onClick }) {
  const { name: label, about: what, yours } = STEPS[name];
  return (
    <UnstyledButton
      className="kb-flow-step"
      data-step={name}
      data-slim={slim || undefined}
      data-you={yours || undefined}
      data-waits={(yours && value > 0) || undefined}
      aria-label={`${label}: ${value}`}
      onClick={onClick}
    >
      <span className="kb-flow-head">
        <span className="kb-flow-count">{value}</span>
        <span className="kb-flow-name">{label}</span>
      </span>
      <span className="kb-flow-about">{about ?? what}</span>
    </UnstyledButton>
  );
}

/** What happens between two steps; narrow, the arrow alone, its words on hover. */
function Arrow({ says }) {
  return (
    <Box className="kb-flow-arrow" title={says}>
      <span className="kb-flow-says">{says}</span>
      <IconChevronRight size={18} aria-hidden />
    </Box>
  );
}
