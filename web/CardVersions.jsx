// A card's versions (GET /api/projects/<id>/cards/<key>/versions, 035_card_revisions.sql): every
// change of the card, the latest first, kept by Postgres whichever way it came; each with what it
// changed and who made it, and a way back to its text.
import { Badge, Box, Button, Center, Group, Loader, Modal, Paper, Stack, Text, UnstyledButton } from '@mantine/core';
import { IconChevronDown, IconChevronRight } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { api, canWrite, formatInstant, message, projectUrl, reloadProject, toast } from './legacy.js';
import { Diff, who } from './MemoryChanges.jsx';
import { Signature } from './signature.jsx';

// What a version may have changed, as the list names it.
const FIELDS = { title: 'title', status: 'column', tag: 'tag', group: 'group', due: 'due day', repeat: 'repeat', criteria: 'checklist', scope: 'what it touches', waitingOn: 'whom it waits on', body: 'text', order: 'place', entities: 'entities' };

/** The versions of a card, a page at a time, in a dialog over its own. */
export function CardVersions({ card, onClose }) {
  const [versions, setVersions] = useState(null);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const url = `${projectUrl()}/cards/${encodeURIComponent(card.key)}/versions`;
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
  }, [url, card.updated]);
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
  return (
    <Modal opened onClose={onClose} title={`${card.key}: its versions`} size="lg" centered zIndex={320}>
      {!versions ? (
        <Center py="md">
          <Loader size="sm" />
        </Center>
      ) : (
        <Stack gap={6} className="kb-versions">
          <Text size="sm" c="dimmed">
            Every change to this card, the latest first, whoever made it: on the page, by an agent, or otherwise. Bring one back and the card takes its title, text,
            tag, group, due day, repeat and checklist again; it stays in its column.
          </Text>
          {versions.map((v, i) => (
            <Version key={v.id} card={card} version={v} latest={i === 0} />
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

/** One version: what it changed, by whom and when; its text's lines when opened, and Bring back. */
function Version({ card, version: v, latest }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const changed = v.was ? v.changed.map((f) => FIELDS[f] ?? f) : [];
  const label = !v.was ? 'Created' : v.card.deleted && !v.was.deleted ? 'Deleted' : v.was.deleted && !v.card.deleted ? 'Restored' : 'Changed';
  const restore = async () => {
    setBusy(true);
    try {
      await api('POST', `${projectUrl()}/cards/${encodeURIComponent(card.key)}/versions/${v.id}/restore`, {});
      toast(`Brought back: ${card.key} as of ${formatInstant(v.at)}`);
      await reloadProject();
    } catch (err) {
      toast(message(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Paper withBorder radius="md" className="kb-memory-item">
      <Group gap="sm" className="kb-memory-head kb-change-head">
        <UnstyledButton className="kb-memory-toggle kb-grow" onClick={() => setOpen(!open)} aria-expanded={open}>
          <Group gap="sm" wrap="nowrap">
            <Box className="kb-flex-none kb-memory-chevron">{open ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}</Box>
            <Badge size="sm" variant="light" color={label === 'Deleted' ? 'red' : label === 'Changed' ? 'blue' : 'teal'} radius="sm" className="kb-flex-none">
              {label}
            </Badge>
            <Box className="kb-grow">
              <Text size="sm" fw={500} className="kb-memory-title">
                {v.card.title}
              </Text>
              <Text size="xs" c="dimmed">
                {[who(v.signed), formatInstant(v.at), changed.length ? `its ${changed.join(', ')}` : ''].filter(Boolean).join(' · ')}
              </Text>
            </Box>
          </Group>
        </UnstyledButton>
        <Group gap="sm" wrap="nowrap" className="kb-change-tail">
          {latest && (
            <Badge size="sm" variant="light" color="gray" radius="sm" className="kb-flex-none">
              Current
            </Badge>
          )}
          <Text size="xs" className="kb-diff-count kb-flex-none" aria-label={`${v.lines.added} lines added, ${v.lines.removed} removed`}>
            <span data-op="add">+{v.lines.added}</span> <span data-op="del">−{v.lines.removed}</span>
          </Text>
          <Signature signed={v.signed} label="This version" />
          {canWrite() && !latest && !v.card.deleted && (
            <Button size="compact-xs" variant="subtle" className="kb-flex-none" loading={busy} onClick={restore}>
              Bring back
            </Button>
          )}
        </Group>
      </Group>
      {open && (
        <Box className="kb-memory-text">
          {v.was && v.was.title !== v.card.title && (
            <Text size="xs" c="dimmed" mb={4}>
              Title: {v.was.title} → {v.card.title}
            </Text>
          )}
          <Diff was={v.was?.body ?? ''} became={v.card.body} />
        </Box>
      )}
    </Paper>
  );
}
