// What agents' sessions did (MI-100, MI-103; cloud/trail.mjs): their signed changes, each a line
// that opens what it changed, whose Versions show the change. A card's trail is under its text: for
// each session that changed the card, what it changed elsewhere while it held it.
import { Anchor, Badge, Box, Group, Stack, Text } from '@mantine/core';
import { useEffect, useState } from 'react';
import { api, formatInstant, leaveCard, openCard, openProject, projectUrl, state } from './legacy.js';
import { go } from './route.js';

/** What a change is, in a word, and what it did. */
function said(ch) {
  const did = ch.deleted ? 'deleted' : ch.created ? 'made' : 'changed';
  switch (ch.kind) {
    case 'document':
      return { what: ch.memory ? 'Memory' : 'File', did };
    case 'entity':
      return { what: 'Entity', did };
    case 'adr':
      return { what: 'Decision', did: ch.created ? 'proposed' : 'changed' };
    case 'review':
      return { what: 'Review', did: 'recorded' };
    case 'comment':
      return { what: 'Comment', did: `on ${ch.key}` };
    default:
      return { what: 'Card', did: ch.deleted ? 'deleted' : ch.created ? 'proposed' : ch.status ? `in ${ch.status}` : 'changed' };
  }
}

/** Opens what a change changed: its own page, whose Versions show the change. */
export async function openChange(project, ch) {
  if (project && project !== state.projectId) await openProject(project);
  if (ch.kind === 'card' || ch.kind === 'comment') {
    openCard(ch.key);
    return;
  }
  leaveCard();
  const view = { document: 'document', entity: 'entity', adr: 'adr', review: 'review' }[ch.kind];
  go(state.projectId, view, ch.id ?? ch.number);
}

/** One change: what it was, its name opening it, and when. */
export function ChangeLine({ change: ch, project }) {
  const { what, did } = said(ch);
  const label = ch.kind === 'card' || ch.kind === 'comment' ? `${ch.key} ${ch.name}` : ch.name || '(no name)';
  return (
    <Group gap={8} wrap="nowrap" className="kb-trail-line">
      <Badge size="xs" variant="light" color={ch.memory ? 'violet' : 'gray'} radius="sm" className="kb-flex-none">
        {what}
      </Badge>
      <Anchor component="button" type="button" size="sm" truncate="end" className="kb-grow" onClick={() => openChange(project, ch)}>
        {label}
      </Anchor>
      <Text size="xs" c="dimmed" className="kb-flex-none">
        {did} · {formatInstant(ch.at)}
      </Text>
    </Group>
  );
}

/** A session as it says it is: its harness, model and name. */
export const sessionName = (s) => [s.harness, s.model, s.session].filter(Boolean).join(' · ');

/** Under a card: what its agents changed elsewhere while they held it; nothing while no agent changed it. */
export function CardTrail({ card }) {
  const [sessions, setSessions] = useState(null);
  const url = `${projectUrl()}/cards/${encodeURIComponent(card.key)}/trail`;
  useEffect(() => {
    let gone = false;
    api('GET', url)
      .then((d) => !gone && setSessions(d.sessions ?? []))
      .catch(() => !gone && setSessions([]));
    return () => {
      gone = true;
    };
  }, [url, card.updated]);
  if (!sessions?.length) return null;
  return (
    <Box mt="md" className="kb-card-trail">
      <Text size="xs" fw={700} c="dimmed" tt="uppercase" mb={4}>
        What its agents changed elsewhere
      </Text>
      <Stack gap="xs">
        {sessions.map((s) => (
          <Box key={sessionName(s)}>
            <Text size="xs" c="dimmed" mb={2}>
              {sessionName(s)}, {formatInstant(s.first)}
              {s.last !== s.first ? ` to ${formatInstant(s.last)}` : ''}
            </Text>
            {s.changes.length ? (
              <Stack gap={2}>
                {s.changes.map((ch, i) => (
                  <ChangeLine key={`${ch.kind}-${ch.id ?? ch.number ?? ch.key}-${i}`} change={ch} />
                ))}
              </Stack>
            ) : (
              <Text size="sm" c="dimmed">
                Nothing outside this card.
              </Text>
            )}
          </Box>
        ))}
      </Stack>
    </Box>
  );
}

/** A session's trail (MI-103), on the Agents page: every change it signed, in order, each opening what it changed; one project's alone when the page shows one (MI-172). */
export function SessionTrail({ session: one, project = null }) {
  const [changes, setChanges] = useState(null);
  const query = new URLSearchParams({ harness: one.harness ?? '', model: one.model ?? '', session: one.session ?? '', ...(project ? { project } : {}) }).toString();
  useEffect(() => {
    let gone = false;
    api('GET', `/api/agents/trail?${query}`)
      .then((d) => !gone && setChanges(d.changes ?? []))
      .catch(() => !gone && setChanges([]));
    return () => {
      gone = true;
    };
  }, [query]);
  if (!changes) return null;
  if (!changes.length) {
    return (
      <Text size="xs" c="dimmed">
        No change of its to show.
      </Text>
    );
  }
  return (
    <Stack gap={2} className="kb-session-trail">
      {changes.map((ch, i) => (
        <ChangeLine key={`${ch.project}-${ch.kind}-${ch.id ?? ch.number ?? ch.key}-${i}`} change={ch} project={ch.project} />
      ))}
    </Stack>
  );
}
