// A document's versions (GET /api/projects/<id>/documents/<doc>/versions, migration 034): every
// revision that made one, the latest first, kept by Postgres whichever way the change came; each
// with its lines and who made it, and a way back to it.
import { Badge, Box, Button, Center, Group, Loader, Modal, Paper, Stack, Text, UnstyledButton } from '@mantine/core';
import { IconChevronDown, IconChevronRight } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { api, canWrite, formatInstant, message, reloadProject, toast } from './legacy.js';
import { Diff, who } from './MemoryChanges.jsx';
import { Signature } from './signature.jsx';

const KINDS = {
  created: ['Created', 'teal'],
  changed: ['Changed', 'blue'],
  renamed: ['Renamed', 'gray'],
  moved: ['Moved', 'gray'],
  deleted: ['Deleted', 'red'],
  restored: ['Restored', 'teal'],
};

const projectPath = (projectId) => `/api/projects/${encodeURIComponent(projectId)}`;

/**
 * The versions of a document, a page at a time, in a dialog. `onRestored` gets the document once
 * one is brought back.
 */
export function DocumentVersions({ projectId, doc, onClose, onRestored }) {
  const [versions, setVersions] = useState(null);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const url = `${projectPath(projectId)}/documents/${encodeURIComponent(doc.id)}/versions`;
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
  }, [url, doc.updated]);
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
  const restore = async (version, side) => {
    try {
      const { document } = await api('POST', `${projectPath(projectId)}/versions/${version.id}/restore`, { side });
      toast(`Brought back: ${document.name}`);
      await reloadProject();
      onRestored(document);
    } catch (err) {
      toast(message(err));
    }
  };
  // The oldest version read, when there are no more: the document was there before it, as it was then.
  const oldest = !more && versions?.length ? versions[versions.length - 1] : null;
  return (
    <Modal opened onClose={onClose} title={`${doc.name}: its versions`} size="lg" centered>
      {!versions ? (
        <Center py="md">
          <Loader size="sm" />
        </Center>
      ) : (
        <Stack gap={6} className="kb-versions">
          <Text size="sm" c="dimmed">
            Every change to this document, the latest first, whoever made it: on the page, by an agent, or otherwise. One author’s changes within half an hour are
            one version. Bring one back and it is a version of its own.
          </Text>
          {versions.map((v) => (
            <Version key={v.id} projectId={projectId} version={v} onRestore={() => restore(v, 'became')} />
          ))}
          {!versions.length && (
            <Text size="sm" c="dimmed">
              No versions yet: whatever changes it from now on shows here.
            </Text>
          )}
          {more && (
            <Center>
              <Button size="xs" variant="subtle" loading={loading} onClick={showMore}>
                Show more
              </Button>
            </Center>
          )}
          {oldest?.was && !oldest.was.deleted && (
            <Paper withBorder radius="md" p="xs">
              <Group gap="sm" wrap="nowrap">
                <Text size="sm" className="kb-grow">
                  As it was before {formatInstant(oldest.firstAt)}: {oldest.was.name}
                </Text>
                {canWrite() && (
                  <Button size="compact-xs" variant="subtle" onClick={() => restore(oldest, 'was')}>
                    Bring back
                  </Button>
                )}
              </Group>
            </Paper>
          )}
        </Stack>
      )}
    </Modal>
  );
}

/** One version: what it did, by whom and when; its lines when opened, and Bring back. */
function Version({ projectId, version: v, onRestore }) {
  const [open, setOpen] = useState(false);
  const [full, setFull] = useState(null);
  const [busy, setBusy] = useState(false);
  const toggle = async () => {
    const next = !open;
    setOpen(next);
    if (next && !full) {
      try {
        setFull((await api('GET', `${projectPath(projectId)}/versions/${v.id}`)).version);
      } catch (err) {
        toast(message(err));
        setOpen(false);
      }
    }
  };
  const [label, color] = KINDS[v.kind] ?? [v.kind, 'gray'];
  const renamed = v.was && v.was.name !== v.became.name;
  return (
    <Paper withBorder radius="md" className="kb-memory-item">
      <Group gap="sm" className="kb-memory-head kb-change-head">
        <UnstyledButton className="kb-memory-toggle kb-grow" onClick={toggle} aria-expanded={open}>
          <Group gap="sm" wrap="nowrap">
            <Box className="kb-flex-none kb-memory-chevron">{open ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}</Box>
            <Badge size="sm" variant="light" color={color} radius="sm" className="kb-flex-none">
              {label}
            </Badge>
            <Box className="kb-grow">
              <Text size="sm" fw={500} className="kb-memory-title">
                {renamed ? `${v.was.name} → ${v.became.name}` : v.name}
              </Text>
              <Text size="xs" c="dimmed">
                {[who(v.signed), formatInstant(v.at)].join(' · ')}
              </Text>
            </Box>
          </Group>
        </UnstyledButton>
        <Group gap="sm" wrap="nowrap" className="kb-change-tail">
          {v.current && (
            <Badge size="sm" variant="light" color="gray" radius="sm" className="kb-flex-none">
              Current
            </Badge>
          )}
          <Text size="xs" className="kb-diff-count kb-flex-none" aria-label={`${v.lines.added} lines added, ${v.lines.removed} removed`}>
            <span data-op="add">+{v.lines.added}</span> <span data-op="del">−{v.lines.removed}</span>
          </Text>
          <Signature signed={v.signed} label="This version" />
          {canWrite() && !v.current && !v.became.deleted && (
            <Button
              size="compact-xs"
              variant="subtle"
              className="kb-flex-none"
              loading={busy}
              onClick={async () => {
                setBusy(true);
                await onRestore();
                setBusy(false);
              }}
            >
              Bring back
            </Button>
          )}
        </Group>
      </Group>
      {open && <Box className="kb-memory-text">{full ? <Diff was={full.was?.body ?? ''} became={full.became.body} /> : <Loader size="xs" />}</Box>}
    </Paper>
  );
}
