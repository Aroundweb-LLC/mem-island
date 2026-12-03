// One entity (ADR-7, MI-86): a concept of the project, with its name, kind and line changed where
// they show, its fields (what must hold of it: a name and a text each, in an order), its links to
// other entities and theirs to it, its text, written as a document is, the cards and decisions
// that name it (MI-87), and its versions.
import { ActionIcon, Alert, Anchor, Box, Button, Center, Group, Loader, Menu, Modal, Paper, SegmentedControl, Select, Stack, Text, Textarea, TextInput, Tooltip, Typography } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconArrowDown, IconArrowUp, IconDots, IconHistory, IconPencil, IconPlus, IconTrash } from '@tabler/icons-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AdrBadge } from './adrs.jsx';
import { entitiesUrl, entityUrl } from './entities.js';
import { EntityVersions } from './EntityChanges.jsx';
import { linked } from './explain.jsx';
import { adviceText } from './DashboardView.jsx';
import { api, canWrite, columns, formatInstant, isOwner, message, openCard, refreshInbox, state, toast } from './legacy.js';
import { markdown } from './markdown.js';
import { RichEditor } from './RichEditor.jsx';
import { go } from './route.js';
import { Signature } from './signature.jsx';
import { Standing } from './standing.jsx';
import { useBoardState } from './store.js';

const STATUS = { loading: '', saved: 'Saved', dirty: 'Not saved yet', saving: 'Saving…', conflict: 'Changed elsewhere', error: 'Not saved' };

/** A line of the entity changed where it shows: saved when it is left, Escape puts it back. */
function Inline({ value, label, placeholder = '', maxLength, required = false, writable, className = '', multiline = false, onSave }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  if (!writable) {
    return value ? (
      <Text className={className} component={className === 'kb-doc-name' ? 'h1' : 'p'}>
        {value}
      </Text>
    ) : null;
  }
  const leave = async () => {
    const next = text.replace(/\s+/g, ' ').trim();
    if (next === value || (required && !next)) {
      setText(value);
      return;
    }
    if (!(await onSave(next))) setText(value);
  };
  const own = {
    variant: 'unstyled',
    'aria-label': label,
    placeholder,
    className,
    value: text,
    maxLength,
    onChange: (e) => setText(e.currentTarget.value.replace(/\n/g, ' ')),
    onBlur: leave,
    onKeyDown: (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        e.currentTarget.blur();
      }
      if (e.key === 'Escape') {
        setText(value);
        requestAnimationFrame(() => e.currentTarget?.blur());
      }
    },
  };
  // A line that may be longer than the screen wraps (MI-141), still one line of text: Enter leaves it.
  return multiline ? <Textarea {...own} autosize minRows={1} /> : <TextInput {...own} />;
}

/** A part of the page under its title. */
function Section({ title, about, children }) {
  return (
    <Box className="kb-entity-section">
      <Text size="sm" fw={700}>
        {title}
      </Text>
      {about && (
        <Text size="xs" c="dimmed">
          {about}
        </Text>
      )}
      <Stack gap={6} mt={8}>
        {children}
      </Stack>
    </Box>
  );
}

/** The entity's fields, in their order: each changed, moved or removed in its row, and a new one at the end. */
function Fields({ entity, writable, change }) {
  // The field being written: one of the entity's by its id, a new one, or none.
  const [editing, setEditing] = useState(null);
  const [draft, setDraft] = useState({ name: '', text: '' });
  const phone = useMediaQuery('(max-width: 48em)');
  const fields = entity.fields;
  const start = (field) => {
    setEditing(field ? field.id : 'new');
    setDraft(field ? { name: field.name, text: field.text } : { name: '', text: '' });
  };
  const save = async () => {
    const done = editing === 'new' ? await change('POST', '/fields', draft) : await change('PATCH', `/fields/${editing}`, draft);
    if (done) setEditing(null);
  };
  const move = (i, by) => {
    const next = [...fields];
    const [field] = next.splice(i, 1);
    next.splice(i + by, 0, field);
    return change('PATCH', '', { fields: next, base: entity.updated });
  };
  const form = (
    <Paper withBorder radius="md" p="sm" className="kb-entity-form">
      <TextInput
        label="Name"
        placeholder="Geographic position"
        maxLength={120}
        value={draft.name}
        onChange={(e) => {
          const name = e.currentTarget.value;
          setDraft((was) => ({ ...was, name }));
        }}
        data-autofocus
      />
      <Textarea
        mt="xs"
        label="What must hold"
        description="The requirement or the rule, in a few lines; for a thing such as a server, its value. Never a secret: say where it is kept."
        placeholder="Every one has it."
        autosize
        minRows={2}
        maxRows={8}
        maxLength={2000}
        value={draft.text}
        onChange={(e) => {
          const text = e.currentTarget.value;
          setDraft((was) => ({ ...was, text }));
        }}
      />
      <Group justify="flex-end" mt="sm" gap="xs">
        <Button variant="default" size="xs" onClick={() => setEditing(null)}>
          Cancel
        </Button>
        <Button size="xs" disabled={!draft.name.trim()} onClick={save}>
          {editing === 'new' ? 'Add the field' : 'Save'}
        </Button>
      </Group>
    </Paper>
  );
  return (
    <Section title="Fields" about="What must hold of it, one by one: at least these, not only these. Each says where it stands, by the cards that carry it out.">
      {fields.map((f, i) =>
        editing === f.id ? (
          <Box key={f.id}>{form}</Box>
        ) : (
          <Group key={f.id} className="kb-entity-row" gap="sm" wrap="nowrap" align="flex-start" data-field={f.id}>
            <Box className="kb-grow">
              <Text size="sm" fw={600}>
                {f.name}
              </Text>
              {f.text && (
                <Text size="sm" className="kb-entity-text">
                  {f.text}
                </Text>
              )}
              <Standing field={f} />
            </Box>
            {writable && phone && (
              // On a phone a field's four actions are one menu (MI-141), its text the room they took.
              <Menu position="bottom-end" withinPortal>
                <Menu.Target>
                  <ActionIcon size="sm" variant="subtle" color="gray" aria-label={`What to do with ${f.name}`} className="kb-flex-none">
                    <IconDots size={14} />
                  </ActionIcon>
                </Menu.Target>
                <Menu.Dropdown>
                  <Menu.Item leftSection={<IconArrowUp size={14} />} disabled={i === 0} onClick={() => move(i, -1)}>
                    Move up
                  </Menu.Item>
                  <Menu.Item leftSection={<IconArrowDown size={14} />} disabled={i === fields.length - 1} onClick={() => move(i, 1)}>
                    Move down
                  </Menu.Item>
                  <Menu.Item leftSection={<IconPencil size={14} />} onClick={() => start(f)}>
                    Change
                  </Menu.Item>
                  <Menu.Item leftSection={<IconTrash size={14} />} color="red" onClick={() => change('DELETE', `/fields/${f.id}`)}>
                    Remove
                  </Menu.Item>
                </Menu.Dropdown>
              </Menu>
            )}
            {writable && !phone && (
              <Group gap={2} wrap="nowrap" className="kb-flex-none">
                <ActionIcon size="sm" variant="subtle" color="gray" aria-label={`Move ${f.name} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                  <IconArrowUp size={14} />
                </ActionIcon>
                <ActionIcon size="sm" variant="subtle" color="gray" aria-label={`Move ${f.name} down`} disabled={i === fields.length - 1} onClick={() => move(i, 1)}>
                  <IconArrowDown size={14} />
                </ActionIcon>
                <ActionIcon size="sm" variant="subtle" color="gray" aria-label={`Change ${f.name}`} onClick={() => start(f)}>
                  <IconPencil size={14} />
                </ActionIcon>
                <ActionIcon size="sm" variant="subtle" color="red" aria-label={`Remove ${f.name}`} onClick={() => change('DELETE', `/fields/${f.id}`)}>
                  <IconTrash size={14} />
                </ActionIcon>
              </Group>
            )}
          </Group>
        ),
      )}
      {!fields.length && editing !== 'new' && (
        <Text size="sm" c="dimmed">
          No fields yet.
        </Text>
      )}
      {editing === 'new' && form}
      {writable && editing === null && (
        <Box>
          <Button size="xs" variant="default" leftSection={<IconPlus size={14} />} onClick={() => start(null)}>
            Add a field
          </Button>
        </Box>
      )}
    </Section>
  );
}

/** The links that go from the entity, changed and removed here, those that come to it, and a new one to another entity. */
function Links({ entity, others, writable, change, projectId }) {
  // The link being written: one of the entity's by its id, a new one, or none.
  const [editing, setEditing] = useState(null);
  const [draft, setDraft] = useState({ to: null, label: '', note: '' });
  const start = (link) => {
    setEditing(link ? link.id : 'new');
    setDraft(link ? { to: link.to.id, label: link.label, note: link.note } : { to: null, label: '', note: '' });
  };
  const save = async () => {
    const done =
      editing === 'new' ? await change('POST', '/links', draft) : await change('PATCH', `/links/${editing}`, { label: draft.label, note: draft.note });
    if (done) setEditing(null);
  };
  const open = (other) => (
    <Anchor component="button" type="button" size="sm" fw={600} onClick={() => go(projectId, 'entity', other.id)}>
      {other.name}
    </Anchor>
  );
  const form = (
    <Paper withBorder radius="md" p="sm" className="kb-entity-form">
      {editing === 'new' && (
        <Select
          label="To"
          placeholder="Another entity of the project"
          data={others.map((e) => ({ value: e.id, label: e.kind ? `${e.name} (${e.kind})` : e.name }))}
          value={draft.to}
          onChange={(to) => setDraft((was) => ({ ...was, to }))}
          searchable
          nothingFoundMessage="No entity of that name"
        />
      )}
      <TextInput
        mt={editing === 'new' ? 'xs' : 0}
        label="How"
        description="A label, read from this entity to the other."
        placeholder="has many, is a kind of, runs on"
        maxLength={80}
        value={draft.label}
        onChange={(e) => {
          const label = e.currentTarget.value;
          setDraft((was) => ({ ...was, label }));
        }}
      />
      <TextInput
        mt="xs"
        label="In a line"
        placeholder="Each belongs to one partner."
        maxLength={300}
        value={draft.note}
        onChange={(e) => {
          const note = e.currentTarget.value;
          setDraft((was) => ({ ...was, note }));
        }}
      />
      <Group justify="flex-end" mt="sm" gap="xs">
        <Button variant="default" size="xs" onClick={() => setEditing(null)}>
          Cancel
        </Button>
        <Button size="xs" disabled={editing === 'new' && !draft.to} onClick={save}>
          {editing === 'new' ? 'Add the link' : 'Save'}
        </Button>
      </Group>
    </Paper>
  );
  return (
    <Section title="Links" about="What it has to do with the project’s other entities. A link shows on both of them.">
      {entity.links.map((l) =>
        editing === l.id ? (
          <Box key={l.id}>{form}</Box>
        ) : (
          <Group key={l.id} className="kb-entity-row" gap="sm" wrap="nowrap" align="flex-start" data-link={l.id}>
            <Box className="kb-grow">
              <Text size="sm">
                {l.label || 'linked to'} → {open(l.to)}
              </Text>
              {l.note && (
                <Text size="xs" c="dimmed">
                  {l.note}
                </Text>
              )}
            </Box>
            {writable && (
              <Group gap={2} wrap="nowrap" className="kb-flex-none">
                <ActionIcon size="sm" variant="subtle" color="gray" aria-label={`Change the link to ${l.to.name}`} onClick={() => start(l)}>
                  <IconPencil size={14} />
                </ActionIcon>
                <ActionIcon size="sm" variant="subtle" color="red" aria-label={`Remove the link to ${l.to.name}`} onClick={() => change('DELETE', `/links/${l.id}`)}>
                  <IconTrash size={14} />
                </ActionIcon>
              </Group>
            )}
          </Group>
        ),
      )}
      {entity.linkedFrom.map((l) => (
        <Group key={l.id} className="kb-entity-row" gap="sm" wrap="nowrap" align="flex-start" data-linked-from={l.id}>
          <Box className="kb-grow">
            <Text size="sm">
              {open(l.from)} {l.label || 'links to'} → {entity.name}
            </Text>
            {l.note && (
              <Text size="xs" c="dimmed">
                {l.note}
              </Text>
            )}
          </Box>
          <Tooltip label={`Changed on ${l.from.name}, where it goes from`}>
            <Text size="xs" c="dimmed" className="kb-flex-none">
              from there
            </Text>
          </Tooltip>
        </Group>
      ))}
      {!entity.links.length && !entity.linkedFrom.length && editing !== 'new' && (
        <Text size="sm" c="dimmed">
          No links yet.
        </Text>
      )}
      {editing === 'new' && form}
      {writable && editing === null && (
        <Box>
          <Tooltip label="The project has no other entity yet" disabled={others.length > 0}>
            <Button size="xs" variant="default" leftSection={<IconPlus size={14} />} disabled={!others.length} onClick={() => start(null)}>
              Add a link
            </Button>
          </Tooltip>
        </Box>
      )}
    </Section>
  );
}

/**
 * The work and the calls that shaped it (MI-87): the cards that name the entity, by column in the
 * board's order, and the decisions. A card names its entities in its dialog, a decision on its page.
 */
function Work({ entity, projectId }) {
  const cards = entity.cards ?? [];
  const adrs = entity.adrs ?? [];
  const cols = columns();
  // A card in a column the board no longer has shows in To do, as on the board.
  const columnOf = (card) => (cols.some((c) => c.id === card.status) ? card.status : 'todo');
  const groups = cols.map((c) => ({ ...c, cards: cards.filter((k) => columnOf(k) === c.id) })).filter((g) => g.cards.length);
  return (
    <>
      <Section title="Cards" about="The work that names it, by column. A card names the entities it is about in its dialog.">
        {groups.map((g) => (
          <Box key={g.id} className="kb-entity-column">
            <Text size="xs" fw={700} c="dimmed" tt="uppercase">
              {g.label} · {g.cards.length}
            </Text>
            <Stack gap={4} mt={4}>
              {g.cards.map((k) => (
                <Group key={k.key} gap={8} wrap="nowrap">
                  <Anchor component="button" type="button" size="sm" className="kb-flex-none" onClick={() => openCard(k.key)}>
                    {k.key}
                  </Anchor>
                  <Text size="sm" truncate="end" className="kb-grow">
                    {k.title}
                  </Text>
                </Group>
              ))}
            </Stack>
          </Box>
        ))}
        {!cards.length && (
          <Text size="sm" c="dimmed">
            No card names it yet.
          </Text>
        )}
      </Section>
      <Section title="Decisions" about="The decisions (ADRs) that are about it. A decision names its entities on its page.">
        {adrs.map((a) => (
          <Group key={a.number} gap={8} wrap="nowrap">
            <Anchor component="button" type="button" size="sm" className="kb-flex-none" onClick={() => go(projectId, 'adr', a.number)}>
              {a.key}
            </Anchor>
            <Text size="sm" truncate="end" className="kb-grow">
              {a.title}
            </Text>
            <AdrBadge adr={{ status: a.status }} size="xs" />
          </Group>
        ))}
        {!adrs.length && (
          <Text size="sm" c="dimmed">
            No decision names it yet.
          </Text>
        )}
      </Section>
    </>
  );
}

/**
 * What the memory's assistant says of the entity (MI-90): that it may be out of date after
 * something happened, or that it may contradict or repeat another place. Advice, never an action:
 * a change of the entity closes it, or its owners dismiss it here.
 */
function Advice({ entity, onClosed }) {
  const [busy, setBusy] = useState(null);
  const advice = entity.advice ?? [];
  if (!advice.length) return null;
  const dismiss = async (a) => {
    setBusy(a.id);
    try {
      await api('POST', `/api/projects/${encodeURIComponent(state.projectId)}/advice/${a.id}`, { action: 'dismiss' });
      await onClosed();
      await refreshInbox();
    } catch (err) {
      toast(message(err));
    } finally {
      setBusy(null);
    }
  };
  return (
    <Stack gap="xs" mt="sm" className="kb-entity-advice">
      {advice.map((a) => {
        const t = adviceText({ ...a, entity: { id: entity.id, name: entity.name } });
        return (
          <Alert key={a.id} color="orange" variant="light" title={t.title}>
            <Group justify="space-between" gap="sm" wrap="nowrap" align="flex-start">
              <Text size="sm">
                {t.detail} Check it, and change it if so: a change closes this.
              </Text>
              {isOwner() && (
                <Button size="compact-xs" variant="default" className="kb-flex-none" loading={busy === a.id} onClick={() => dismiss(a)}>
                  Dismiss
                </Button>
              )}
            </Group>
          </Alert>
        );
      })}
    </Stack>
  );
}

export function EntityView({ id }) {
  const board = useBoardState();
  const p = board.project;
  const writable = canWrite();
  // The entity as last read or saved, and its text as it is being written.
  const [entity, setEntity] = useState(null);
  const [text, setText] = useState('');
  const [mode, setMode] = useState('view');
  const [status, setStatus] = useState('loading');
  const [missing, setMissing] = useState(false);
  // The project's other entities, for a new link.
  const [others, setOthers] = useState([]);
  const [versions, setVersions] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const entityRef = useRef(null);
  const textRef = useRef('');
  const saving = useRef(null);
  entityRef.current = entity;
  textRef.current = text;
  const projectId = p.id;
  const url = entityUrl(projectId, id);

  const read = useCallback(async () => (await api('GET', entityUrl(state.projectId, id))).entity, [id]);
  /** The entity as the API just gave it: its text too, unless one is being written here. */
  const took = useCallback((next) => {
    const writing = entityRef.current && textRef.current !== entityRef.current.body;
    entityRef.current = next;
    setEntity(next);
    if (!writing) setText(next.body);
  }, []);

  // Read at first, and again whenever the board is (an agent may have written it), unless a text waits to be saved here.
  useEffect(() => {
    if ((entityRef.current && textRef.current !== entityRef.current.body) || saving.current) return undefined;
    let gone = false;
    read()
      .then((next) => {
        if (gone) return;
        took(next);
        setMissing(false);
        setStatus('saved');
      })
      .catch((err) => {
        if (gone) return;
        if (err.message === 'entity_not_found') setMissing(true);
        else toast(message(err));
        setStatus('error');
      });
    api('GET', entitiesUrl(state.projectId))
      .then((d) => !gone && setOthers(d.entities.filter((e) => e.id !== id)))
      .catch(() => {});
    return () => {
      gone = true;
    };
  }, [id, p]);

  /** One change of the entity (a line of it, a field, a link): the entity comes back as it is now. */
  const change = async (method, path, body) => {
    try {
      const answer = await api(method, `${url}${path}`, body);
      took(answer.entity);
      return true;
    } catch (err) {
      toast(message(err));
      // Changed elsewhere meanwhile: shown as it is now.
      if (err.message === 'entity_changed') read().then(took).catch(() => {});
      return false;
    }
  };

  /** Saves the text that is written, against the entity it was written on (force: whatever it is now). */
  const save = useCallback(
    async ({ force = false } = {}) => {
      const current = entityRef.current;
      if (!current || saving.current) return saving.current;
      const body = textRef.current;
      if (body === current.body) return undefined;
      setStatus('saving');
      saving.current = api('PATCH', url, force ? { body } : { body, base: current.updated })
        .then((answer) => {
          entityRef.current = answer.entity;
          setEntity(answer.entity);
          setStatus(textRef.current === answer.entity.body ? 'saved' : 'dirty');
        })
        .catch((err) => {
          setStatus(err.message === 'entity_changed' ? 'conflict' : 'error');
          if (err.message !== 'entity_changed') toast(message(err));
        })
        .finally(() => {
          saving.current = null;
        });
      return saving.current;
    },
    [url],
  );

  // Saved a moment after the writing stops.
  useEffect(() => {
    if (!entity || status === 'conflict' || status === 'loading') return undefined;
    if (text === entity.body) {
      if (status === 'dirty') setStatus('saved');
      return undefined;
    }
    if (status !== 'saving') setStatus('dirty');
    const timer = setTimeout(save, 1200);
    return () => clearTimeout(timer);
  }, [text, entity]);

  // Leaving the entity, or the page, saves what waits.
  useEffect(
    () => () => {
      if (entityRef.current && textRef.current !== entityRef.current.body) save();
    },
    [id],
  );
  useEffect(() => {
    const warn = (e) => {
      if (entityRef.current && textRef.current !== entityRef.current.body) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  if (missing) {
    return (
      <Center py={80}>
        <Stack gap="xs" align="center">
          <Text c="dimmed">That entity is no longer here.</Text>
          <Anchor component="button" type="button" size="sm" onClick={() => go(projectId, 'entities')}>
            The project’s entities
          </Anchor>
        </Stack>
      </Center>
    );
  }
  if (!entity) {
    return (
      <Center py={80}>
        <Loader size="sm" />
      </Center>
    );
  }

  const remove = async () => {
    try {
      await api('DELETE', url);
      entityRef.current = null;
      setDeleting(false);
      toast(`${entity.name} deleted.`);
      go(projectId, 'entities');
    } catch (err) {
      toast(message(err));
    }
  };

  return (
    <Box className="kb-doc kb-entity" data-entity={entity.id}>
      <Group className="kb-doc-head" gap="sm" align="center">
        <Inline value={entity.name} label="Entity name" maxLength={120} required writable={writable} className="kb-doc-name" onSave={(name) => change('PATCH', '', { name })} />
        <Inline value={entity.kind} label="Kind" placeholder="Kind" maxLength={40} writable={writable} className="kb-entity-kind" onSave={(kind) => change('PATCH', '', { kind })} />
        <Menu position="bottom-end" withinPortal>
          <Menu.Target>
            <ActionIcon variant="subtle" color="gray" aria-label="More">
              <IconDots size={18} />
            </ActionIcon>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Item leftSection={<IconHistory size={14} />} onClick={() => setVersions(true)}>
              Versions
            </Menu.Item>
            {writable && (
              <Menu.Item color="red" leftSection={<IconTrash size={14} />} onClick={() => setDeleting(true)}>
                Delete
              </Menu.Item>
            )}
          </Menu.Dropdown>
        </Menu>
      </Group>
      <Inline
        value={entity.line}
        label="What it is, in a line"
        placeholder="What it is, in a line"
        maxLength={200}
        writable={writable}
        multiline
        className="kb-entity-line"
        onSave={(line) => change('PATCH', '', { line })}
      />
      <Group gap={4} wrap="nowrap" align="flex-start" className="kb-doc-meta">
        <Signature signed={entity.signed} label="Last change" />
        <Text size="xs" c="dimmed">
          Updated {formatInstant(entity.updated)}
        </Text>
      </Group>

      <Advice
        entity={entity}
        onClosed={async () => {
          const next = await read();
          entityRef.current = next;
          setEntity(next);
        }}
      />

      <Fields entity={entity} writable={writable} change={change} />
      <Links entity={entity} others={others} writable={writable} change={change} projectId={projectId} />

      <Box className="kb-entity-section">
        <Group justify="space-between" align="center" gap="sm">
          <Box>
            <Text size="sm" fw={700}>
              Text
            </Text>
            <Text size="xs" c="dimmed">
              How it behaves, and why: what a list of fields does not say.
            </Text>
          </Box>
          {writable && (
            <Group gap="sm" wrap="nowrap">
              <Text size="xs" c={status === 'conflict' || status === 'error' ? 'red' : 'dimmed'} className="kb-doc-status">
                {mode === 'edit' || status !== 'saved' ? STATUS[status] : ''}
              </Text>
              <SegmentedControl
                size="xs"
                value={mode}
                onChange={setMode}
                data={[
                  { value: 'view', label: 'View' },
                  { value: 'edit', label: 'Edit' },
                ]}
              />
            </Group>
          )}
        </Group>
        {status === 'conflict' && (
          <Alert color="orange" variant="light" mt="sm" title="This entity was changed elsewhere">
            <Text size="sm">Someone, or an agent, changed it after you began to write. Keep one of the two texts.</Text>
            <Group gap="xs" mt="xs">
              <Button
                size="xs"
                variant="default"
                onClick={async () => {
                  const next = await read();
                  entityRef.current = next;
                  setEntity(next);
                  setText(next.body);
                  setStatus('saved');
                }}
              >
                Load theirs
              </Button>
              <Button size="xs" color="orange" onClick={() => save({ force: true })}>
                Keep mine
              </Button>
            </Group>
          </Alert>
        )}
        {writable && mode === 'edit' ? (
          <Box mt="sm" className="kb-doc-editor kb-entity-editor">
            <RichEditor value={text} onChange={setText} onSave={save} />
          </Box>
        ) : (
          <Box className="kb-doc-body" mt="sm">
            {text.trim() ? (
              // markdown() escapes the text first and allows only a small, safe subset.
              <Typography>
                <div dangerouslySetInnerHTML={{ __html: markdown(text) }} />
              </Typography>
            ) : (
              <Text c="dimmed" size="sm">
                Nothing written yet.
              </Text>
            )}
          </Box>
        )}
      </Box>

      <Work entity={entity} projectId={projectId} />

      <Modal opened={deleting} onClose={() => setDeleting(false)} title={`Delete ${entity.name}?`} size="sm" centered>
        <Text size="sm">It leaves the project’s entities, its fields and links with it. {linked('Settings → Deleted')} brings it back.</Text>
        <Group justify="flex-end" mt="md" gap="xs">
          <Button variant="default" size="xs" onClick={() => setDeleting(false)}>
            Keep
          </Button>
          <Button color="red" size="xs" onClick={remove} data-autofocus>
            Delete
          </Button>
        </Group>
      </Modal>
      {versions && (
        <EntityVersions
          projectId={projectId}
          entity={entity}
          onClose={() => setVersions(false)}
          onRestored={(next) => {
            entityRef.current = next;
            setEntity(next);
            setText(next.body);
            setStatus('saved');
          }}
        />
      )}
    </Box>
  );
}
