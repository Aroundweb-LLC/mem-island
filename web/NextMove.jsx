// Whose move it is (MI-101): at the top of a card, an ADR and a review, the steps of the flow it
// goes through, the one it is at, and the next move in words, the user's or an agent's. The
// steps that are the user's are the Dashboard's (`STEPS` in DashboardFlow.jsx), so the two never
// disagree. A phone shows the line alone.
import { Box, Button, Group, Text } from '@mantine/core';
import { IconArrowRight } from '@tabler/icons-react';
import { STEPS } from './DashboardFlow.jsx';

// The steps of each, by the Dashboard's names for them, with a shorter word where its name is long.
const CARD_STEPS = ['proposed', 'todo', 'doing', 'waiting', 'review', 'done'];
const ADR_STEPS = [
  ['adr_proposed', 'Proposed'],
  ['adr_accepted', 'Accepted'],
  ['adr_cards', 'Carried out by cards'],
];
const REVIEW_STEPS = [
  ['review', 'Findings to triage'],
  ['done', 'Triaged'],
];

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The steps, the one it is at marked, and the next move under them. */
export function NextMove({ steps, at, move }) {
  if (!move) return null;
  return (
    <Box className="kb-next" data-you={move.you || undefined} aria-label="Where it stands">
      {steps && (
        <ol className="kb-next-steps">
          {steps.map(([id, label]) => (
            <li key={id} className="kb-next-step" data-at={id === at || undefined} data-you={STEPS[id]?.yours || undefined} aria-current={id === at ? 'step' : undefined}>
              {label ?? STEPS[id]?.name ?? id}
            </li>
          ))}
        </ol>
      )}
      <Group gap="xs" wrap="nowrap" justify="space-between" className="kb-next-line">
        <Text size="sm">
          <span className="kb-next-who">{move.you ? 'Your move' : move.who ?? 'Next'}:</span> {move.text}
        </Text>
        {move.action && (
          <Button size="compact-xs" variant="light" rightSection={<IconArrowRight size={12} />} className="kb-flex-none" onClick={move.action.run}>
            {move.action.label}
          </Button>
        )}
      </Group>
    </Box>
  );
}

/**
 * Where a card stands: its step (Review while findings of its reviews wait to be triaged), and the
 * next move. `openReview` opens a review; `isOwner` says whether the user triages.
 */
export function cardMove(card, { label = (id) => id, openReview, owner }) {
  const untriaged = (card.reviews ?? []).filter((r) => r.untriaged > 0);
  const findings = untriaged.reduce((n, r) => n + r.untriaged, 0);
  const waitsOn = (card.blockedBy ?? []).filter((b) => b.status !== 'done');
  const at = card.status !== 'done' && findings > 0 ? 'review' : CARD_STEPS.includes(card.status) ? card.status : null;
  const steps = CARD_STEPS.map((id) => [id]);
  let move;
  if (card.status === 'proposed') move = { you: true, text: 'accept it into To do, or set it aside, below.' };
  else if (card.status === 'done') move = { who: 'Done', text: 'nothing waits on it.' };
  else if (at === 'review') {
    move = {
      you: owner,
      who: 'The owners’ move',
      text: `triage ${plural(findings, 'finding')} of its ${untriaged.length === 1 ? 'review' : 'reviews'}; it goes to Done once they are triaged.`,
      action: openReview && { label: 'Triage', run: () => openReview(untriaged[0].number) },
    };
  } else if (waitsOn.length) move = { who: 'Waits', text: `on ${waitsOn.map((b) => b.key).join(', ')}: an agent takes it once ${waitsOn.length === 1 ? 'that is' : 'they are'} done.` };
  else if (card.status === 'waiting') move = { you: true, text: 'it waits on you, or on someone: its comments say what is needed. Answer there, and move it back.' };
  else if (card.claim) move = { who: 'An agent’s move', text: `${card.claim.holder} is on it.` };
  else if (card.status === 'doing') move = { who: 'An agent’s move', text: 'it was started; no agent holds it now.' };
  else if (card.status === 'todo') move = { who: 'An agent’s move', text: 'it is ready: an agent takes it when you ask for it, or for the next card.' };
  else move = { who: 'Next', text: `it is in ${label(card.status)}, a column of the project’s own.` };
  return { steps: at ? steps : null, at, move };
}

/** Where an ADR stands: proposed (the owners'), accepted and carried out by its open cards, or set aside. */
export function adrMove(adr, { owner }) {
  const open = (adr.cards ?? []).filter((c) => !c.deleted && c.status !== 'done').length;
  if (adr.status === 'proposed') {
    return {
      steps: ADR_STEPS,
      at: 'adr_proposed',
      move: { you: owner, who: 'The owners’ move', text: owner ? 'accept or reject it, below.' : 'the project’s owners accept or reject it.' },
    };
  }
  if (adr.status === 'accepted') {
    if (open) return { steps: ADR_STEPS, at: 'adr_cards', move: { who: 'Agents’ move', text: `${plural(open, 'open card')} carr${open === 1 ? 'ies' : 'y'} it out.` } };
    return {
      steps: ADR_STEPS,
      at: 'adr_accepted',
      move: { who: 'Accepted', text: adr.noCards ? 'it needs no cards.' : (adr.cards ?? []).length ? 'its cards are done.' : 'no card carries it out yet: an agent proposes them, or you link them below.' },
    };
  }
  if (adr.status === 'rejected') return { steps: null, at: null, move: { who: 'Rejected', text: 'nothing waits on it.' } };
  return { steps: null, at: null, move: { who: 'Superseded', text: 'the decision that took its place is the one to keep to.' } };
}

/** Where a review stands: its findings to triage (the owners'), or triaged. */
export function reviewMove(review, { owner }) {
  const n = review.counts?.untriaged ?? 0;
  if (n) {
    return {
      steps: REVIEW_STEPS,
      at: 'review',
      move: { you: owner, who: 'The owners’ move', text: `${owner ? 'triage' : 'its owners triage'} ${plural(n, 'finding')}, below: its cards go to Done once they are.` },
    };
  }
  return { steps: REVIEW_STEPS, at: 'done', move: { who: 'Triaged', text: 'nothing of it waits on anyone.' } };
}
