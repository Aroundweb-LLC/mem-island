// The project's code reviews: what the sidebar, a card's dialog and the Reviews view share.
import { Badge } from '@mantine/core';
import { projectUrl } from './legacy.js';

export const reviewUrl = (number, projectId) => `${projectUrl(projectId)}/reviews${number ? `/${number}` : ''}`;

const STATES = { triage: ['Needs triage', 'yellow'], open: ['Open', 'blue'], closed: ['Closed', 'green'] };

/** Where a review stands: findings wait for triage, cards of its findings are open, or it is closed. */
export function ReviewBadge({ review, size = 'sm' }) {
  const [label, color] = STATES[review.state] ?? [review.state, 'gray'];
  return (
    <Badge size={size} variant="light" radius="sm" color={color} className="kb-flex-none">
      {label}
    </Badge>
  );
}

export const SEVERITY_COLORS = { critical: 'red', high: 'orange', medium: 'yellow', low: 'gray' };

/** How serious a finding is. */
export function SeverityBadge({ severity, size = 'sm' }) {
  return (
    <Badge size={size} variant="filled" radius="sm" color={SEVERITY_COLORS[severity] ?? 'gray'} className="kb-flex-none">
      {severity}
    </Badge>
  );
}
