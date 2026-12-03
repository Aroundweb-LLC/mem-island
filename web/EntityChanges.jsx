// What changed in a project's entities (ADR-7, MI-86): an agent's change of an entity holds at once,
// so here its people see who wrote what, and undo it. The Entities page's Changes are every version
// of every entity, the latest first (GET /api/projects/<id>/entity-changes, 054_entity_changes.sql);
// an entity's Versions are its own, with a way back to each.
import { Badge, Box, Button, Center, Group, Loader, Modal, Paper, Stack, Text, UnstyledButton } from '@mantine/core';
import { IconChevronDown, IconChevronRight } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { counted, entityChangesUrl, entityUrl } from './entities.js';
import { api, canWrite, formatInstant, message, refreshInbox, reloadProject, render, toast } from './legacy.js';
import { Diff, who } from './MemoryChanges.jsx';
import { go } from './route.js';
import { Signature } from './signature.jsx';
import { useBoardState } from './store.js';

const KINDS = {
  created: ['Created', 'teal'],
  changed: ['Changed', 'blue'],
  renamed: ['Renamed', 'gray'],
  deleted: ['Deleted', 'red'],
  restored: ['Restored', 'teal'],
};
// Never seen, what is new is of the last two weeks, as the Dashboard counts it (cloud/entities.mjs).
const FRESH = 14 * 24 * 3600 * 1000;

/** What a change did to its entity, in a few words: "line, text, 2 fields changed, 1 link added". */
export function did(c) {
  const of = (delta, one) =>
    [delta.added && `${counted(delta.added, one)} added`, delta.changed && `${counted(delta.changed, one)} changed`, delta.removed && `${counted(delta.removed, one)} removed`].filter(Boolean);
  const fields = of(c.fields, 'field');
  return [
    ...['name', 'kind', 'line'].filter((part) => c.changed.includes(part)),
    ...(c.changed.includes('body') ? ['text'] : []),
    ...fields,
    ...(c.changed.includes('fields') && !fields.length ? ['fields in another order'] : []),
    ...of(c.links, 'link'),
  ].join(', ');
}

/** A link as a line: its label, the entity it goes to, and its line of explanation. */
const linkLine = (l) => `${l.label || 'linked to'} → ${l.toName ?? 'an entity that is gone'}${l.note ? `: ${l.note}` : ''}`;
const fieldLine = (f) => `${f.name}${f.text ? `: ${f.text}` : ''}`;

/** What a version changed, whole: its name, kind and line, its fields and links one by one, and its text's lines. */
function Details({ version: v }) {
  const was = v.was ?? { name: '', kind: '', line: '', body: '', fields: [], links: [] };
  const became = v.became;
  const rows = [];
  for (const [part, label] of [['name', 'Name'], ['kind', 'Kind'], ['line', 'Line']]) {
    if (was[part] === became[part]) continue;
    if (was[part]) rows.push(['del', `${label}: ${was[part]}`]);
    if (became[part]) rows.push(['add', `${label}: ${became[part]}`]);
  }
  for (const [list, line] of [['fields', fieldLine], ['links', linkLine]]) {
    const before = new Map(was[list].map((x) => [x.id, x]));
    const after = new Set(became[list].map((x) => x.id));
    for (const x of was[list]) if (!after.has(x.id)) rows.push(['del', line(x)]);
    for (const x of became[list]) {
      const old = before.get(x.id);
      if (!old) rows.push(['add', line(x)]);
      else if (line(old) !== line(x)) rows.push(['del', line(old)], ['add', line(x)]);
    }
  }
  const text = (was.body ?? '') !== (became.body ?? '');
  return (
    <Stack gap="xs">
      {rows.length > 0 && (
        <Box className="kb-diff">
          {rows.map(([op, line], i) => (
            <div key={i} className="kb-diff-line" data-op={op}>
              <span className="kb-diff-op">{op === 'del' ? '−' : '+'}</span>
              {line}
            </div>
          ))}
        </Box>
      )}
      {text && <Diff was={was.body ?? ''} became={became.body ?? ''} />}
      {!rows.length && !text && (
        <Text size="sm" c="dimmed">
          {v.became.deleted ? 'It was deleted as it was.' : v.changed.includes('fields') || v.changed.includes('links') ? 'Only the order changed.' : 'Nothing else changed.'}
        </Text>
      )}
    </Stack>
  );
}

/**
 * One change of an entity: what it did, by whom and when; what it changed, whole, when opened.
 * `named` shows the entity's name (the page's Changes); `action` is its button (Undo, Bring back).
 */
export function ChangeRow({ projectId, change: c, isNew = false, named = false, current = false, action = null }) {
  const [open, setOpen] = useState(false);
  const [full, setFull] = useState(null);
  const toggle = async () => {
    const next = !open;
    setOpen(next);
    if (next && !full) {
      try {
        setFull((await api('GET', `${entityUrl(projectId, c.entity)}/versions/${c.id}`)).version);
      } catch (err) {
        toast(message(err));
        setOpen(false);
      }
    }
  };
  const [label, color] = KINDS[c.kind] ?? [c.kind, 'gray'];
  const what = did(c);
  const meta = [named ? what : '', who(c.signed), formatInstant(c.at), c.undoes ? 'undid an earlier change' : ''].filter(Boolean).join(' · ');
  return (
    <Paper withBorder radius="md" className="kb-memory-item" data-new={isNew || undefined} data-change={c.id}>
      <Group gap="sm" className="kb-memory-head kb-change-head">
        <UnstyledButton className="kb-memory-toggle kb-grow" onClick={toggle} aria-expanded={open}>
          <Group gap="sm" wrap="nowrap">
            <Box className="kb-flex-none kb-memory-chevron">{open ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}</Box>
            <Badge size="sm" variant="light" color={color} radius="sm" className="kb-flex-none">
              {label}
            </Badge>
            <Box className="kb-grow">
              <Text size="sm" fw={500} className="kb-memory-title">
                {named ? c.name : what || label}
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
          {current && c.current && (
            <Badge size="sm" variant="light" color="gray" radius="sm" className="kb-flex-none">
              Current
            </Badge>
          )}
          <Text size="xs" className="kb-diff-count kb-flex-none" aria-label={`${c.lines.added} lines added, ${c.lines.removed} removed`}>
            <span data-op="add">+{c.lines.added}</span> <span data-op="del">−{c.lines.removed}</span>
          </Text>
          <Signature signed={c.signed} label="This change" />
          {action}
        </Group>
      </Group>
      {open && <Box className="kb-memory-text">{full ? <Details version={full} /> : <Loader size="xs" />}</Box>}
    </Paper>
  );
}

/**
 * Every change of the project's entities, the latest first. Opening it is seeing them: those new
 * since the user last looked keep their mark while the tab is open, and leave the Dashboard.
 */
export function EntityChangesTab() {
  const p = useBoardState().project;
  const [data, setData] = useState(null);
  // Up to when the user had seen them when the tab opened: what is new is after it.
  const [before, setBefore] = useState(undefined);
  const [error, setError] = useState(null);
  // The older pages read with Show more: kept while the first page is read again.
  const [older, setOlder] = useState({ changes: [], more: null });
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(null);
  // Read again whenever the project is (every change on the board reads it again).
  useEffect(() => {
    let gone = false;
    api('GET', entityChangesUrl(p.id))
      .then(async (d) => {
        if (gone) return;
        setData(d);
        setError(null);
        setBefore((was) => (was === undefined ? d.seen : was));
        const latest = d.changes[0]?.at;
        if (latest && (!d.seen || latest > d.seen)) {
          await api('POST', `${entityChangesUrl(p.id)}/seen`, { at: latest }).catch(() => {});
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
      const d = await api('GET', `${entityChangesUrl(p.id)}?before=${changes[changes.length - 1].id}`);
      setOlder({ changes: [...older.changes, ...d.changes], more: d.more });
    } catch (err) {
      toast(message(err));
    } finally {
      setLoading(false);
    }
  };
  const undo = async (c) => {
    setBusy(c.id);
    try {
      await api('POST', `${entityChangesUrl(p.id)}/${c.id}/undo`);
      toast(`Undone: ${c.name}`);
      await reloadProject();
    } catch (err) {
      toast(message(err));
    } finally {
      setBusy(null);
    }
  };
  return (
    <Stack gap="sm" mt="sm">
      <Text size="sm" c="dimmed">
        Every change to this project’s entities, the latest first: who made it, and what it changed. What an agent writes in an entity holds at once; one
        author’s changes to an entity within half an hour are one. Undo a change while its entity is as the change left it; the undo is a change of its own.
      </Text>
      {changes.length ? (
        <Stack gap={6}>
          {changes.map((c) => (
            <ChangeRow
              key={c.id}
              projectId={p.id}
              change={c}
              isNew={isNew(c)}
              named
              action={
                <>
                  {c.kind !== 'deleted' && (
                    <Button size="compact-xs" variant="subtle" className="kb-flex-none" onClick={() => go(p.id, 'entity', c.entity)}>
                      Open
                    </Button>
                  )}
                  {canWrite() && c.current && !c.undone && (
                    <Button size="compact-xs" variant="subtle" color="orange" className="kb-flex-none" loading={busy === c.id} onClick={() => undo(c)}>
                      Undo
                    </Button>
                  )}
                </>
              }
            />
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
          No changes yet. Whatever an agent, or a person, writes in an entity from now on shows here.
        </Text>
      )}
    </Stack>
  );
}

/** The versions of an entity, a page at a time, in a dialog. `onRestored` gets the entity once one is brought back. */
export function EntityVersions({ projectId, entity, onClose, onRestored }) {
  const [versions, setVersions] = useState(null);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(null);
  const url = `${entityUrl(projectId, entity.id)}/versions`;
  useEffect(() => {
    let gone = false;
    api('GET', url)
      .then((d) => {
        if (gone) return;
        setVersions(d.versions);
        setMore(d.more);
      })
      .catch((err) => {
        toast(message(err));
        if (!gone) setVersions([]);
      });
    return () => {
      gone = true;
    };
  }, [url, entity.updated]);
  const showMore = async () => {
    setLoading(true);
    try {
      const d = await api('GET', `${url}?before=${versions[versions.length - 1].id}`);
      setVersions([...versions, ...d.versions]);
      setMore(d.more);
    } catch (err) {
      toast(message(err));
    } finally {
      setLoading(false);
    }
  };
  const restore = async (v) => {
    setBusy(v.id);
    try {
      const { entity: back } = await api('POST', `${url}/${v.id}/restore`, { side: 'became' });
      toast(`Brought back: ${back.name}`);
      onRestored(back);
    } catch (err) {
      toast(message(err));
    } finally {
      setBusy(null);
    }
  };
  return (
    <Modal opened onClose={onClose} title={`${entity.name}: its versions`} size="lg" centered>
      {!versions ? (
        <Center py="md">
          <Loader size="sm" />
        </Center>
      ) : (
        <Stack gap={6} className="kb-versions">
          <Text size="sm" c="dimmed">
            Every change to this entity, the latest first, whoever made it: on the page, by an agent, or otherwise. Each is the entity whole, its fields and
            links with it. Bring one back and it is a version of its own.
          </Text>
          {versions.map((v) => (
            <ChangeRow
              key={v.id}
              projectId={projectId}
              change={v}
              current
              action={
                canWrite() &&
                !v.current &&
                v.kind !== 'deleted' && (
                  <Button size="compact-xs" variant="subtle" className="kb-flex-none" loading={busy === v.id} onClick={() => restore(v)}>
                    Bring back
                  </Button>
                )
              }
            />
          ))}
          {more && (
            <Center>
              <Button size="xs" variant="subtle" loading={loading} onClick={showMore}>
                Show more
              </Button>
            </Center>
          )}
        </Stack>
      )}
    </Modal>
  );
}
