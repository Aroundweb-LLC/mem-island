import { Anchor, Badge, Button, Group, Text, Tooltip } from '@mantine/core';
import { useState } from 'react';
import { AdrBadge } from './adrs.jsx';
import { IconMemory } from './icons.js';
import { api, canWrite, cloud, message, reloadProject, state, toast } from './legacy.js';
import { go } from './route.js';
import { useBoardState } from './store.js';

/** The model that summarizes into a project's memory, and where the text goes; null without one. */
export const summaries = () => cloud.session?.summaries ?? null;

/**
 * Has the model summarize a document or an ADR into the project's memory (cloud/summary.mjs), and
 * reads the project again: the summary's document, or null when it failed (said in a toast).
 */
export async function summarize(kind, id) {
  const path = kind === 'adr' ? `adrs/${id}` : `documents/${encodeURIComponent(id)}`;
  try {
    const { document } = await api('POST', `/api/projects/${encodeURIComponent(state.projectId)}/${path}/summary`);
    await reloadProject();
    toast(`The summary is in Memory: ${document.name}`);
    return document;
  } catch (err) {
    toast(message(err));
    return null;
  }
}

/** A source's summary in the memory (a document of the project's), or undefined. */
export const summaryFor = (s, kind, id) => s.documents.find((d) => d.summaryOf?.kind === kind && d.summaryOf.id === String(id));

/** The button that has the model write it, or write it again. */
function SummarizeButton({ kind, id, again = false }) {
  const [busy, setBusy] = useState(false);
  const model = summaries();
  if (!model || !canWrite()) return null;
  return (
    <Tooltip label={`Into memory: ${model.model} writes what the next session needs to know of it, as a document of the folder Memory. Its text goes to ${model.provider}.`} multiline w={280}>
      <Button
        size="xs"
        variant="light"
        color={again ? 'orange' : 'primary'}
        loading={busy}
        leftSection={<IconMemory size={14} />}
        onClick={async () => {
          setBusy(true);
          await summarize(kind, id);
          setBusy(false);
        }}
      >
        {again ? 'Summarize again' : 'Summarize'}
      </Button>
    </Tooltip>
  );
}

/**
 * A document's or an ADR's summary in the memory: the button that writes it, or the summary
 * there, with the button to write it again once the source changed (`updated` is the source's).
 * `summarizable` is false for an ADR the project has not accepted, or keeps in memory whole.
 */
export function SummaryControl({ kind, id, updated, summarizable = true }) {
  const s = useBoardState();
  const summary = summaryFor(s, kind, id);
  if (!summary) return summarizable ? <SummarizeButton kind={kind} id={id} /> : null;
  // A summary of a decision, from before the index (MI-160): the owner deletes it on its page.
  if (kind === 'adr') {
    return (
      <Anchor component="button" type="button" size="xs" onClick={() => go(s.projectId, 'document', summary.id)}>
        <Badge size="sm" variant="light" color="orange" radius="sm" leftSection={<IconMemory size={12} />} title="The memory gives it by its gist now: delete the summary on its page.">
          An old summary in memory
        </Badge>
      </Anchor>
    );
  }
  const behind = summary.summaryOf.updated !== updated || !summarizable;
  return (
    <Group gap={6} wrap="nowrap">
      <Anchor component="button" type="button" size="xs" onClick={() => go(s.projectId, 'document', summary.id)}>
        <Badge size="sm" variant="light" color={behind ? 'orange' : 'grape'} radius="sm" leftSection={<IconMemory size={12} />}>
          {behind ? 'Its summary is behind' : 'Summarized in memory'}
        </Badge>
      </Anchor>
      {behind && summarizable && <SummarizeButton kind={kind} id={id} again />}
    </Group>
  );
}

/** What a summary in the memory was written from: its source, by whom, and whether it is behind it. */
export function SummaryNote({ doc }) {
  const s = useBoardState();
  const of = doc.summaryOf;
  const source = of.kind === 'adr' ? s.adrs.find((a) => String(a.number) === of.id) : s.documents.find((d) => d.id === of.id);
  const name = of.kind === 'adr' ? `ADR-${of.id}${source ? ` ${source.title}` : ''}` : (source?.name ?? 'a document');
  // An ADR's summary says where its decision stands, so that no one takes it for one it is not.
  const unaccepted = of.kind === 'adr' && source && source.status !== 'accepted';
  const behind = !source || source.updated !== of.updated || unaccepted;
  return (
    <Group gap={6} wrap="wrap" className="kb-summary-note">
      <IconMemory size={14} />
      <Text size="xs" c="dimmed">
        A summary of{' '}
        {source ? (
          <Anchor component="button" type="button" size="xs" onClick={() => (of.kind === 'adr' ? go(s.projectId, 'adr', of.id) : go(s.projectId, 'document', of.id))}>
            {name}
          </Anchor>
        ) : (
          `${name}, deleted since`
        )}
        , written by {of.model}
      </Text>
      {of.kind === 'adr' && source && <AdrBadge adr={{ status: source.status }} />}
      {source && behind && (
        <>
          <Badge size="sm" variant="light" color="orange" radius="sm">
            Behind its source
          </Badge>
          {!unaccepted && !source.inMemory && <SummarizeButton kind={of.kind} id={of.id} again />}
        </>
      )}
    </Group>
  );
}

export { SummarizeButton };
