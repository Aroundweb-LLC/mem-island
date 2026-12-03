// The Memory page's Changes: what changed in the documents of Memory, and who changed it
// (GET /api/projects/<id>/memory-changes, migrations 029 and 034), each with its lines, and an
// undo; a page of them at a time.
import { Badge, Box, Button, Center, Group, Loader, Paper, Stack, Text, UnstyledButton } from '@mantine/core';
import { IconChevronDown, IconChevronRight } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { lineDiff } from '../core/diff.mjs';
import { api, canWrite, formatInstant, message, refreshInbox, reloadProject, render, toast } from './legacy.js';
import { Signature } from './signature.jsx';
import { useBoardState } from './store.js';

const KINDS = { added: ['Added', 'teal'], changed: ['Changed', 'blue'], renamed: ['Renamed', 'gray'], removed: ['Removed', 'red'] };
const CHANNELS = { page: 'On the page', mcp: 'An agent', cli: 'The command line', owner: 'The board itself' };
// The unchanged lines shown on each side of a change; the rest are folded.
const CONTEXT = 3;
// Never seen, what is new is of the last two weeks, as the Dashboard counts it (cloud/store.mjs).
const FRESH = 14 * 24 * 3600 * 1000;

const changesUrl = (projectId) => `/api/projects/${encodeURIComponent(projectId)}/memory-changes`;

/** Who made a change, in a few words: an agent's harness and model, or a person's name. */
export function who(signed) {
  if (signed.agent) return [signed.agent.harness, signed.agent.model].filter(Boolean).join(' · ') || CHANNELS.mcp;
  return signed.user?.name || signed.user?.email || CHANNELS[signed.via] || 'Someone';
}

/**
 * Every change of the memory, the latest first. Opening it is seeing them: those new since the
 * user last looked keep their mark while the tab is open, and leave the Dashboard.
 */
export function ChangesTab() {
  const p = useBoardState().project;
  const [data, setData] = useState(null);
  // Up to when the user had seen them when the tab opened: what is new is after it.
  const [before, setBefore] = useState(undefined);
  const [error, setError] = useState(null);
  // The older pages read with Show more: kept while the first page is read again.
  const [older, setOlder] = useState({ changes: [], more: null });
  const [loading, setLoading] = useState(false);
  // Read again whenever the project is (every change on the board reads it again).
  useEffect(() => {
    let gone = false;
    api('GET', changesUrl(p.id))
      .then(async (d) => {
        if (gone) return;
        setData(d);
        setOlder((was) => (was.changes.length ? was : { changes: [], more: null }));
        setError(null);
        setBefore((was) => (was === undefined ? d.seen : was));
        const latest = d.changes[0]?.at;
        if (latest && (!d.seen || latest > d.seen)) {
          await api('POST', `${changesUrl(p.id)}/seen`, { at: latest }).catch(() => {});
          await refreshInbox();
          render();
        }
      })
      .catch((err) => !gone && setError(message(err)));
    return () => {
      gone = true;
    };
  }, [p]);

  if (error) {
    return (
      <Text c="red" size="sm">
        {error}
      </Text>
    );
  }
  if (!data || before === undefined) {
    return (
      <Center py={40}>
        <Loader size="sm" />
      </Center>
    );
  }
  const isNew = (c) => !c.yours && (before ? c.at > before : Date.now() - new Date(c.at).getTime() < FRESH);
  const first = new Set(data.changes.map((c) => c.id));
  const changes = [...data.changes, ...older.changes.filter((c) => !first.has(c.id))];
  const more = older.more ?? data.more;
  const showMore = async () => {
    setLoading(true);
    try {
      const d = await api('GET', `${changesUrl(p.id)}?before=${changes[changes.length - 1].id}`);
      setOlder({ changes: [...older.changes, ...d.changes], more: d.more });
    } catch (err) {
      toast(message(err));
    } finally {
      setLoading(false);
    }
  };
  return (
    <Stack gap="sm">
      <Text size="sm" c="dimmed">
        Every change to the documents of Memory, the latest first: who made it, and what it changed. One author’s changes to a document within half an hour are
        one. Undo a change while its document is as the change left it; the undo is a change of its own.
      </Text>
      {changes.length ? (
        <Stack gap={6}>
          {changes.map((c) => (
            <Change key={c.id} change={c} isNew={isNew(c)} />
          ))}
          {more && (
            <Center>
              <Button size="xs" variant="subtle" loading={loading} onClick={showMore}>
                Show more
              </Button>
            </Center>
          )}
        </Stack>
      ) : (
        <Text size="sm" c="dimmed">
          No changes yet. Whatever an agent, or a person, writes into Memory from now on shows here.
        </Text>
      )}
    </Stack>
  );
}

/** One change: what it did and to which document, by whom and when; its lines when opened. */
function Change({ change: c, isNew }) {
  const p = useBoardState().project;
  const [open, setOpen] = useState(false);
  const [full, setFull] = useState(null);
  const [busy, setBusy] = useState(false);
  const toggle = async () => {
    const next = !open;
    setOpen(next);
    if (next && !full) {
      try {
        setFull((await api('GET', `${changesUrl(p.id)}/${c.id}`)).change);
      } catch (err) {
        toast(message(err));
        setOpen(false);
      }
    }
  };
  const undo = async () => {
    setBusy(true);
    try {
      await api('POST', `${changesUrl(p.id)}/${c.id}/undo`);
      toast(`Undone: ${c.name}`);
      await reloadProject();
    } catch (err) {
      toast(message(err));
    } finally {
      setBusy(false);
    }
  };
  const [label, color] = KINDS[c.kind] ?? [c.kind, 'gray'];
  const renamed = c.was?.inMemory && c.became.inMemory && c.was.name !== c.became.name;
  const meta = [who(c.signed), formatInstant(c.at), c.undoes ? 'undid an earlier change' : ''].filter(Boolean).join(' · ');
  return (
    <Paper withBorder radius="md" className="kb-memory-item" data-new={isNew || undefined}>
      <Group gap="sm" className="kb-memory-head kb-change-head">
        <UnstyledButton className="kb-memory-toggle kb-grow" onClick={toggle} aria-expanded={open}>
          <Group gap="sm" wrap="nowrap">
            <Box className="kb-flex-none kb-memory-chevron">{open ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}</Box>
            <Badge size="sm" variant="light" color={color} radius="sm" className="kb-flex-none">
              {label}
            </Badge>
            <Box className="kb-grow">
              <Text size="sm" fw={500} className="kb-memory-title">
                {renamed ? `${c.was.name} → ${c.became.name}` : c.name}
              </Text>
              <Text size="xs" c="dimmed">
                {meta}
              </Text>
            </Box>
          </Group>
        </UnstyledButton>
        <Group gap="sm" wrap="nowrap" className="kb-change-tail">
          {isNew && (
            <Badge size="sm" variant="filled" color="primary" radius="sm" className="kb-flex-none">
              New
            </Badge>
          )}
          {c.undone && (
            <Badge size="sm" variant="light" color="gray" radius="sm" className="kb-flex-none">
              Undone
            </Badge>
          )}
          <Text size="xs" className="kb-diff-count kb-flex-none" aria-label={`${c.lines.added} lines added, ${c.lines.removed} removed`}>
            <span data-op="add">+{c.lines.added}</span> <span data-op="del">−{c.lines.removed}</span>
          </Text>
          <Signature signed={c.signed} label="This change" />
          {canWrite() && c.current && !c.undone && (
            <Button size="compact-xs" variant="subtle" color="orange" className="kb-flex-none" loading={busy} onClick={undo}>
              Undo
            </Button>
          )}
        </Group>
      </Group>
      {open && (
        <Box className="kb-memory-text">
          {full ? <Diff was={full.was?.inMemory ? full.was.body : ''} became={full.became.inMemory ? full.became.body : ''} /> : <Loader size="xs" />}
        </Box>
      )}
    </Paper>
  );
}

/** The lines a change removed and added, with a few unchanged ones around each; the rest folded. */
export function Diff({ was, became }) {
  const lines = lineDiff(was, became);
  if (!lines.some((l) => l.op !== ' ')) {
    return (
      <Text size="sm" c="dimmed">
        The text is the same.
      </Text>
    );
  }
  const shown = lines.map(() => false);
  lines.forEach((l, i) => {
    if (l.op === ' ') return;
    for (let k = Math.max(0, i - CONTEXT); k <= Math.min(lines.length - 1, i + CONTEXT); k += 1) shown[k] = true;
  });
  const rows = [];
  let folded = 0;
  lines.forEach((l, i) => {
    if (!shown[i]) {
      folded += 1;
      return;
    }
    if (folded) rows.push({ folded });
    folded = 0;
    rows.push(l);
  });
  if (folded) rows.push({ folded });
  return (
    <Box className="kb-diff">
      {rows.map((row, i) =>
        row.folded ? (
          <div key={i} className="kb-diff-gap">
            {row.folded} unchanged {row.folded === 1 ? 'line' : 'lines'}
          </div>
        ) : (
          <div key={i} className="kb-diff-line" data-op={row.op === '+' ? 'add' : row.op === '-' ? 'del' : 'same'}>
            <span className="kb-diff-op">{row.op === '-' ? '−' : row.op}</span>
            {row.text || ' '}
          </div>
        ),
      )}
    </Box>
  );
}
