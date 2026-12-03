// The work going on at once (MI-109): each card a session holds now, with the session, the branch
// it named when it claimed the card, and the card's pull request with its state and checks. Cards
// are the unit of parallel work: one session, one branch, one pull request each.
import { Anchor, Badge, Box, Group, Stack, Text } from '@mantine/core';
import { IconGitBranch } from '@tabler/icons-react';
import { ago } from './DashboardView.jsx';
import { openCard } from './legacy.js';

const CHECKS = {
  pending: ['yellow', 'checks running'],
  passing: ['green', 'checks pass'],
  failing: ['red', 'checks fail'],
};
const STATES = {
  open: 'green',
  draft: 'gray',
  merged: 'violet',
  closed: 'red',
};

/** A pull request in a word or two: its number and state, and its checks when GitHub said. */
export function PullBadges({ pull }) {
  if (!pull) return null;
  const state = pull.state === 'open' && pull.draft ? 'draft' : pull.state || 'open';
  const checks = pull.state === 'open' ? CHECKS[pull.checks] : null;
  return (
    <Group gap={4} wrap="nowrap" className="kb-flex-none">
      <Badge
        component="a"
        href={pull.url}
        target="_blank"
        rel="noopener noreferrer"
        size="sm"
        variant="light"
        color={STATES[state] ?? 'gray'}
        radius="sm"
        className="kb-pull-badge"
        title={`Pull request #${pull.ref} on ${pull.repo}`}
      >
        #{pull.ref} {state}
      </Badge>
      {checks && (
        <Badge size="sm" variant="dot" color={checks[0]} radius="sm">
          {checks[1]}
        </Badge>
      )}
    </Group>
  );
}

/** The branch a claim named, in code. */
export function BranchName({ branch, worktree }) {
  if (!branch && !worktree) return null;
  return (
    <Group gap={4} wrap="nowrap" className="kb-branch" title={worktree ? `In ${worktree}` : undefined}>
      <IconGitBranch size={14} className="kb-flex-none" />
      <Text size="xs" ff="monospace" truncate="end">
        {branch || worktree}
      </Text>
    </Group>
  );
}

/** The model that holds a card now, from the card's workers. */
const workerOf = (card) => (card.workers ?? []).filter((w) => w.holder === card.claim.holder).at(-1);

/** On the Dashboard: the cards sessions hold now, the latest taken first; nothing while none is held. */
export function WorkingNow({ s }) {
  const held = s.cards.filter((c) => c.claim).sort((a, b) => (a.claim.at < b.claim.at ? 1 : -1));
  if (!held.length) return null;
  return (
    <Box className="kb-working" mb="lg" aria-label="Working now">
      <Text size="xs" fw={700} c="dimmed" tt="uppercase" mb={6}>
        Working now · {held.length} {held.length === 1 ? 'card' : 'cards at once'}
      </Text>
      <Stack gap={6}>
        {held.map((card) => {
          const worker = workerOf(card);
          return (
            <Group key={card.key} gap="sm" wrap="nowrap" className="kb-working-line">
              <Anchor component="button" type="button" size="sm" truncate="end" className="kb-grow" onClick={() => openCard(card.key)}>
                {card.key} {card.title}
              </Anchor>
              <Text
                size="xs"
                c="dimmed"
                truncate="end"
                className="kb-working-who"
                title={[worker && `${worker.harness} · ${worker.model}`, card.claim.machine && `on ${card.claim.machine}`, card.claim.hooks && `hooks ${card.claim.hooks}`].filter(Boolean).join(' · ') || undefined}
              >
                {card.claim.holder}
                {card.claim.machine ? ` · ${card.claim.machine}` : ''} · {ago(card.claim.at)}
              </Text>
              <BranchName branch={card.claim.branch} worktree={card.claim.worktree} />
              <PullBadges pull={card.pull} />
            </Group>
          );
        })}
      </Stack>
    </Box>
  );
}
