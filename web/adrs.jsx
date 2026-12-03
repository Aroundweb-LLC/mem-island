// The project's decisions (ADRs): what the sidebar, a card's dialog and the Decisions view
// share. The view itself (AdrsView.jsx) loads when it is first opened.
import { Badge } from '@mantine/core';
import { projectUrl } from './legacy.js';

// A decision just proposed opens to be written in, not read.
export const opening = { edit: null };

export const adrUrl = (number, projectId) => `${projectUrl(projectId)}/adrs${number ? `/${number}` : ''}`;

const DECISIONS = {
  proposed: ['Proposed', 'yellow'],
  accepted: ['Accepted', 'green'],
  rejected: ['Rejected', 'red'],
  superseded: ['Superseded', 'gray'],
};

/** Where a decision stands: its status, and for an accepted one how far its cards carry it out. */
export function AdrBadge({ adr, size = 'sm' }) {
  const [label, color] = DECISIONS[adr.status] ?? [adr.status, 'gray'];
  if (adr.status === 'accepted' && adr.state) {
    const carried = { implemented: ['Implemented', 'green'], 'in-progress': ['In progress', 'blue'], 'needs-cards': ['Needs cards', 'orange'] }[adr.state];
    if (carried) {
      return (
        <Badge size={size} variant="light" radius="sm" color={carried[1]} className="kb-flex-none">
          {carried[0]}
        </Badge>
      );
    }
  }
  return (
    <Badge size={size} variant="light" radius="sm" color={color} className="kb-flex-none">
      {label}
    </Badge>
  );
}
