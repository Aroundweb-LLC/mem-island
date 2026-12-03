import { ActionIcon, Autocomplete, Box, Button, Center, Checkbox, CloseButton, Group, Loader, Menu, Modal, NumberInput, Select, Stack, Text, Textarea, TextInput, Title, Typography } from '@mantine/core';
import { IconArrowBarToDown, IconArrowBarToUp, IconArrowDown, IconArrowUp, IconCalendarDue, IconChecklist, IconDots, IconHandStop, IconHistory, IconLink, IconSchema, IconTag, IconTrash, IconUserQuestion } from '@tabler/icons-react';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { adrUrl } from './adrs.jsx';
import { moveInColumn, placeInColumn } from './Board.jsx';
import { entitiesUrl, entityUrl } from './entities.js';
import { linked } from './explain.jsx';
import { IconDecision } from './icons.js';
import { api, canWrite, cardByKey, cardLink, closeDialog, columns, message, patchCard, projectUrl, reloadProject, render, state, toast } from './legacy.js';
import { markdown } from './markdown.js';
import { Recover } from './Recover.jsx';
import { askWaitingOn } from './WaitingOn.jsx';

// The card's text is written as it shows, as a document is (Tiptap): it loads when first edited.
const RichEditor = lazy(() => import('./RichEditor.jsx').then((m) => ({ default: m.RichEditor })));

/**
 * Saves a change of a card, unless it changed meanwhile (`base`, the version it was read at):
 * then it says so and the board is read again. Answers whether it was saved.
 */
export async function saveCard(key, patch) {
  const before = cardByKey(key);
  try {
    const { card } = await api('PATCH', `${projectUrl()}/cards/${encodeURIComponent(key)}`, { ...patch, base: before?.updated });
    Object.assign(cardByKey(key) ?? {}, card);
    render();
    return true;
  } catch (err) {
    toast(message(err));
    if (err.message === 'card_changed') await reloadProject();
    return false;
  }
}

// What a card's dialog says of its title and text, in a document's words (DocumentView.jsx, MI-49).
export const SAVE_STATUS = { saved: 'Saved', dirty: 'Not saved yet', saving: 'Saving…', conflict: 'Changed elsewhere', error: 'Not saved' };

/**
 * How the card's title and text stand (MI-49): saved, written and not saved yet, being saved,
 * changed elsewhere meanwhile (then the change waits for Keep mine or Load theirs), or not saved.
 * The editors say while they hold a change (`drafting`), and save through `save`.
 */
export function useCardSave(card) {
  const [drafts, setDrafts] = useState({});
  // What the last save came to, and the change that waits while the card changed elsewhere.
  const [sent, setSent] = useState({ status: 'saved', pending: null });
  const drafting = (field, changed) => setDrafts((d) => (Boolean(d[field]) === changed ? d : { ...d, [field]: changed }));
  const send = async (patch, base) => {
    setSent({ status: 'saving', pending: null });
    try {
      const { card: saved } = await api('PATCH', `${projectUrl()}/cards/${encodeURIComponent(card.key)}`, base === undefined ? patch : { ...patch, base });
      Object.assign(cardByKey(card.key) ?? {}, saved);
      setSent({ status: 'saved', pending: null });
      render();
      return true;
    } catch (err) {
      if (err.message === 'card_changed') setSent({ status: 'conflict', pending: patch });
      else {
        toast(message(err));
        setSent({ status: 'error', pending: null });
      }
      return false;
    }
  };
  return {
    status: sent.status === 'saved' && (drafts.title || drafts.body) ? 'dirty' : sent.status,
    drafting,
    save: (patch) => send(patch, cardByKey(card.key)?.updated),
    /** The change made here, over the one made elsewhere. */
    keepMine: () => send(sent.pending),
    /** The card as it is now, the change made here let go. */
    loadTheirs: async () => {
      await reloadProject();
      setSent({ status: 'saved', pending: null });
    },
  };
}

/** The card's title: a click (or Enter) makes it a field; leaving it saves, Esc keeps it as it was. */
export function InlineTitle({ card, onEditing, saving }) {
  const [draft, setDraft] = useState(null);
  const cancelled = useRef(false);
  const writable = canWrite();
  const start = () => {
    if (!writable) return;
    cancelled.current = false;
    setDraft(card.title);
    onEditing(true);
  };
  const changed = draft !== null && draft.replace(/\s+/g, ' ').trim() !== card.title;
  useEffect(() => {
    saving?.drafting('title', changed);
  }, [changed]);
  const finish = async () => {
    const title = (draft ?? '').replace(/\s+/g, ' ').trim();
    setDraft(null);
    onEditing(false);
    if (cancelled.current || title === card.title) return;
    if (!title) {
      toast('A card needs a title: it stays as it was.');
      return;
    }
    await (saving ? saving.save({ title }) : saveCard(card.key, { title }));
  };
  if (draft !== null) {
    return (
      <TextInput
        id="card-title"
        aria-label="Title"
        size="md"
        maxLength={300}
        autoComplete="off"
        autoFocus
        className="kb-inline-title"
        value={draft}
        onChange={(e) => setDraft(e.currentTarget.value)}
        onBlur={finish}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            e.currentTarget.blur();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            cancelled.current = true;
            e.currentTarget.blur();
          }
        }}
      />
    );
  }
  return (
    <Title
      order={3}
      id="card-title"
      className="kb-card-heading"
      data-editable={writable || undefined}
      tabIndex={writable ? 0 : undefined}
      title={writable ? 'Click to change it' : undefined}
      onClick={start}
      onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), start())}
    >
      {card.title}
    </Title>
  );
}

/**
 * The card's text: shown as it reads; a click makes it editable as it shows, as a document is
 * (links still open). Leaving it saves, Ctrl+S too; Esc keeps it as it was.
 */
export function InlineBody({ card, onEditing, saving }) {
  const [draft, setDraft] = useState(null);
  const cancelled = useRef(false);
  const writable = canWrite();
  const start = (e) => {
    if (!writable || e?.target?.closest?.('a')) return;
    cancelled.current = false;
    setDraft(card.body ?? '');
    onEditing(true);
  };
  const changed = draft !== null && draft.trim() !== (card.body ?? '').trim();
  useEffect(() => {
    saving?.drafting('body', changed);
  }, [changed]);
  const finish = async () => {
    if (draft === null) return;
    const body = draft.trim();
    setDraft(null);
    onEditing(false);
    if (cancelled.current || body === (card.body ?? '').trim()) return;
    await (saving ? saving.save({ body }) : saveCard(card.key, { body }));
  };
  if (draft !== null) {
    return (
      <Box
        mt="md"
        className="kb-card-body kb-card-body-edit"
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) finish();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            cancelled.current = true;
            finish();
          }
        }}
      >
        <Recover compact>
          <Suspense
            fallback={
              <Center py="md">
                <Loader size="sm" />
              </Center>
            }
          >
            <RichEditor value={card.body ?? ''} onChange={setDraft} onSave={finish} autofocus compact />
          </Suspense>
        </Recover>
      </Box>
    );
  }
  return (
    <Box
      mt="md"
      className="kb-card-body"
      data-editable={writable || undefined}
      tabIndex={writable ? 0 : undefined}
      onClick={start}
      onKeyDown={(e) => e.key === 'Enter' && e.target === e.currentTarget && (e.preventDefault(), start())}
    >
      {card.body ? (
        // markdown() escapes the text first and allows only a small, safe subset.
        <Typography>
          <div dangerouslySetInnerHTML={{ __html: markdown(card.body, { headingOffset: 2 }) }} />
        </Typography>
      ) : (
        <Text c="dimmed" size="sm">
          {writable ? 'No details yet. Click to write them.' : 'No details yet.'}
        </Text>
      )}
    </Box>
  );
}

/** Copies a card's key, for an agent, or its link, for a person (MI-45). */
export async function copy(text, copied, name) {
  try {
    await navigator.clipboard.writeText(text);
    toast(`Copied ${copied}`);
  } catch {
    toast(`Copying is not allowed here: ${name} is ${text}.`);
  }
}

const EDITORS = [
  ['tags', 'Tag and group', IconTag],
  ['due', 'Due and repeat', IconCalendarDue],
  ['checklist', 'Checklist', IconChecklist],
  ['blockers', 'Waits on', IconHandStop],
  ['decisions', 'Decisions', IconDecision],
  ['entities', 'Entities', IconSchema],
];

/**
 * The ⋮ menu of a card's dialog: its link, its place in its column, and Delete. On a phone, where
 * the dialog has no column for them (MI-81), the card's other parts come first, each changed in a
 * dialog of its own (`part`, which the dialog's column and checklist open too). Who only reads
 * the board has its link alone.
 */
export function CardMenu({ card, part, onPart, phone, onVersions = null }) {
  const open = part;
  const writable = canWrite();
  const show = onPart;
  const close = () => show(null);
  const place = placeInColumn(card);
  // Its place in its column, without dragging (MI-51).
  const moves = [
    ['top', 'Move to top', IconArrowBarToUp, place.first],
    ['up', 'Move up', IconArrowUp, place.first],
    ['down', 'Move down', IconArrowDown, place.last],
    ['bottom', 'Move to bottom', IconArrowBarToDown, place.last],
  ];
  // Its address, for a person (MI-45); a click on its key copies the key (MI-67).
  const copyLink = (
    <Menu.Item leftSection={<IconLink size={15} />} onClick={() => copy(cardLink(card.key), `the link to ${card.key}`, 'the link')}>
      Copy link
    </Menu.Item>
  );
  return (
    <>
      <Menu position="bottom-end" withinPortal shadow="md" width={200}>
        <Menu.Target>
          <ActionIcon variant="subtle" color="gray" aria-label="More" title="More">
            <IconDots size={18} />
          </ActionIcon>
        </Menu.Target>
        <Menu.Dropdown>
          {writable ? (
            <>
              {phone &&
                EDITORS.map(([id, label, Icon]) => (
                  <Menu.Item key={id} leftSection={<Icon size={15} />} onClick={() => show(id)}>
                    {label}
                  </Menu.Item>
                ))}
              {phone && <Menu.Divider />}
              {/* On a phone its Versions are here, the bar too narrow for them (MI-141). */}
              {phone && onVersions && (
                <Menu.Item leftSection={<IconHistory size={15} />} onClick={onVersions}>
                  Versions
                </Menu.Item>
              )}
              {copyLink}
              {/* Whom it waits on, while in Waiting (MI-72). */}
              {card.status === 'waiting' && (
                <Menu.Item
                  leftSection={<IconUserQuestion size={15} />}
                  onClick={async () => {
                    const who = await askWaitingOn([card], { always: true });
                    if (who !== null) await patchCard(card.key, { waitingOn: who });
                  }}
                >
                  Waiting on…
                </Menu.Item>
              )}
              <Menu.Divider />
              {moves.map(([where, label, Icon, there]) => (
                <Menu.Item key={where} leftSection={<Icon size={15} />} disabled={there} closeMenuOnClick={false} onClick={() => moveInColumn(card.key, where)}>
                  {label}
                </Menu.Item>
              ))}
              <Menu.Divider />
              <Menu.Item color="red" leftSection={<IconTrash size={15} />} onClick={() => show('delete')}>
                Delete card
              </Menu.Item>
            </>
          ) : (
            copyLink
          )}
        </Menu.Dropdown>
      </Menu>
      {open && (
        <Modal opened onClose={close} title={`${EDITORS.find(([id]) => id === open)?.[1] ?? 'Delete'} · ${card.key}`} size="md" centered zIndex={320}>
          {open === 'tags' && <TagsEditor card={card} onDone={close} />}
          {open === 'due' && <DueEditor card={card} onDone={close} />}
          {open === 'checklist' && <ChecklistEditor card={card} onDone={close} />}
          {open === 'blockers' && <BlockersEditor card={card} onDone={close} />}
          {open === 'decisions' && <DecisionsEditor card={card} onDone={close} />}
          {open === 'entities' && (
            <EntitiesEditor
              about="The project’s concepts this card is about: an agent reads them before it works on it. Tick the fields of each that this card carries out: the entity shows where each one stands."
              named={card.entities ?? []}
              save={(ids) => saveCard(card.key, { entities: ids })}
              carried={card.carriesOut ?? []}
              saveCarried={(list) => saveCard(card.key, { carriesOut: list })}
              onDone={close}
            />
          )}
          {open === 'delete' && <DeleteCard card={card} onDone={close} />}
        </Modal>
      )}
    </>
  );
}

function Actions({ onDone, onSave, saving, label = 'Save' }) {
  return (
    <Group gap="xs" justify="flex-end" mt="md">
      <Button variant="default" size="xs" onClick={onDone} disabled={saving}>
        Cancel
      </Button>
      <Button size="xs" onClick={onSave} loading={saving} data-autofocus>
        {label}
      </Button>
    </Group>
  );
}

/** Saves `patch` (when it changes anything) and closes the dialog it was made in. */
function useSave(card, onDone) {
  const [saving, setSaving] = useState(false);
  const save = async (patch) => {
    setSaving(true);
    const ok = await saveCard(card.key, patch);
    setSaving(false);
    if (ok) onDone();
  };
  return [saving, save];
}

function TagsEditor({ card, onDone }) {
  const [tag, setTag] = useState(card.tag || null);
  const [group, setGroup] = useState(card.group ?? '');
  const [saving, save] = useSave(card, onDone);
  const groups = [...new Set(state.cards.map((c) => c.group).filter(Boolean))].sort();
  return (
    <Stack gap="sm">
      <Select
        label="Tag"
        placeholder="No tag"
        clearable
        data={(state.project?.tags ?? []).map((t) => ({ value: t.id, label: t.label }))}
        value={tag}
        onChange={setTag}
        comboboxProps={{ zIndex: 400 }}
      />
      <Autocomplete
        label="Group"
        description="Free text under its title, to gather cards"
        maxLength={120}
        autoComplete="off"
        data={groups}
        value={group}
        onChange={setGroup}
        comboboxProps={{ zIndex: 400 }}
      />
      <Actions onDone={onDone} saving={saving} onSave={() => save({ tag: tag ?? '', group: group.replace(/\s+/g, ' ').trim() })} />
    </Stack>
  );
}

function DueEditor({ card, onDone }) {
  const [due, setDue] = useState(card.due ?? '');
  const [repeat, setRepeat] = useState(card.repeat ?? null);
  const [saving, save] = useSave(card, onDone);
  return (
    <Stack gap="sm">
      <TextInput label="Due" description="It does not change its place in its column" type="date" value={due} onChange={(e) => setDue(e.currentTarget.value)} />
      <Group grow align="flex-start">
        <Select
          label="Repeats"
          description="Done, it makes the next card"
          data={[
            { value: '', label: 'Never' },
            { value: 'day', label: 'Every … days' },
            { value: 'week', label: 'Every … weeks' },
            { value: 'month', label: 'Every … months' },
          ]}
          value={repeat?.unit ?? ''}
          allowDeselect={false}
          onChange={(unit) => setRepeat(unit ? { every: repeat?.every ?? 1, unit } : null)}
          comboboxProps={{ zIndex: 400 }}
        />
        <NumberInput
          label="Every"
          description=" "
          min={1}
          max={365}
          allowDecimal={false}
          disabled={!repeat}
          value={repeat?.every ?? 1}
          onChange={(every) => repeat && setRepeat({ ...repeat, every: Math.min(365, Math.max(1, Number(every) || 1)) })}
        />
      </Group>
      <Actions onDone={onDone} saving={saving} onSave={() => save({ due, repeat })} />
    </Stack>
  );
}

function ChecklistEditor({ card, onDone }) {
  const before = card.criteria ?? [];
  const [lines, setLines] = useState(before.map((c) => c.text).join('\n'));
  const [saving, save] = useSave(card, onDone);
  // One a line; a line kept keeps its tick.
  const criteria = () =>
    lines
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((text) => ({ text, done: before.some((c) => c.text === text && c.done) }));
  return (
    <Stack gap="sm">
      <Textarea
        label="Checklist"
        description="One line each: what has to be true for it to be done. An agent ticks them, and moves it to Done once all are ticked; here you tick them in the card."
        autosize
        minRows={4}
        maxRows={14}
        autoFocus
        value={lines}
        onChange={(e) => setLines(e.currentTarget.value)}
      />
      <Actions onDone={onDone} saving={saving} onSave={() => save({ criteria: criteria() })} />
    </Stack>
  );
}

function BlockersEditor({ card, onDone }) {
  const [busy, setBusy] = useState(false);
  const blockedBy = card.blockedBy ?? [];
  const others = state.cards.filter((c) => c.key !== card.key && c.status !== 'done' && !blockedBy.some((b) => b.key === c.key));
  const label = (status) => columns().find((c) => c.id === status)?.label ?? status;
  const put = async (keys) => {
    setBusy(true);
    try {
      await api('PUT', `${projectUrl()}/cards/${encodeURIComponent(card.key)}/blockers`, { blockers: keys });
      await reloadProject();
    } catch (err) {
      toast(message(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Stack gap="sm">
      <Text size="sm" c="dimmed">
        The cards to be done first: an agent leaves this one until they are.
      </Text>
      {blockedBy.length === 0 && (
        <Text size="sm" c="dimmed">
          It waits on no card.
        </Text>
      )}
      {blockedBy.map((b) => (
        <Group key={b.key} gap={8} wrap="nowrap">
          <Text size="sm" className="kb-key kb-flex-none">
            {b.key}
          </Text>
          <Text size="sm" truncate="end" className="kb-grow">
            {b.title} · {label(b.status)}
          </Text>
          <CloseButton size="sm" aria-label={`It no longer waits on ${b.key}`} disabled={busy} onClick={() => put(blockedBy.filter((x) => x.key !== b.key).map((x) => x.key))} />
        </Group>
      ))}
      {others.length > 0 && (
        <Select
          placeholder="It waits on…"
          aria-label="It waits on another card"
          searchable
          disabled={busy}
          data={others.map((c) => ({ value: c.key, label: `${c.key} ${c.title}` }))}
          value={null}
          onChange={(value) => value && put([...blockedBy.map((b) => b.key), value])}
          comboboxProps={{ zIndex: 400 }}
        />
      )}
      <Group justify="flex-end" mt="xs">
        <Button size="xs" variant="default" onClick={onDone}>
          Done
        </Button>
      </Group>
    </Stack>
  );
}

function DecisionsEditor({ card, onDone }) {
  const [busy, setBusy] = useState(false);
  const adrs = card.adrs ?? [];
  const others = state.adrs.filter((a) => (a.status === 'proposed' || a.status === 'accepted') && !adrs.some((x) => x.number === a.number));
  const link = async (number) => {
    setBusy(true);
    try {
      await api('POST', `${adrUrl(number)}/cards`, { add: [card.key] });
      await reloadProject();
    } catch (err) {
      toast(message(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Stack gap="sm">
      <Text size="sm" c="dimmed">
        The decisions (ADRs) it carries out: an agent keeps to them.
      </Text>
      {adrs.map((a) => (
        <Text key={a.number} size="sm">
          {a.key} {a.title}
        </Text>
      ))}
      {others.length ? (
        <Select
          placeholder="Link it to a decision…"
          aria-label="Link it to a decision"
          searchable
          disabled={busy}
          data={others.map((a) => ({ value: String(a.number), label: `${a.key} ${a.title}` }))}
          value={null}
          onChange={(value) => value && link(Number(value))}
          comboboxProps={{ zIndex: 400 }}
        />
      ) : (
        !adrs.length && (
          <Text size="sm" c="dimmed">
            The project has no proposed or accepted decision to link it to.
          </Text>
        )
      )}
      <Group justify="flex-end" mt="xs">
        <Button size="xs" variant="default" onClick={onDone}>
          Done
        </Button>
      </Group>
    </Stack>
  );
}

/** An entity's fields, each to tick when the card carries it out (MI-89): read as its row shows. */
function CarriedFields({ entity, ticked, busy, onChange }) {
  const [fields, setFields] = useState(null);
  useEffect(() => {
    let gone = false;
    api('GET', entityUrl(state.projectId, entity.id))
      .then((d) => !gone && setFields(d.entity.fields))
      .catch(() => !gone && setFields([]));
    return () => {
      gone = true;
    };
  }, [entity.id]);
  if (!fields?.length) return null;
  return (
    <Stack gap={4} pl="md" className="kb-carried-fields">
      {fields.map((f) => (
        <Checkbox
          key={f.id}
          size="xs"
          label={f.name}
          disabled={busy}
          checked={ticked.includes(f.id)}
          onChange={(e) => onChange(e.currentTarget.checked ? [...ticked, f.id] : ticked.filter((id) => id !== f.id))}
        />
      ))}
    </Stack>
  );
}

/**
 * The entities a card or a decision is about (MI-87), the whole list: one more from the project's
 * (read as the editor opens), and each taken off where `mayRemove` lets. `save(ids)` answers
 * whether the list was saved. A card's come with their fields to tick (`carried`, what it carries
 * out now: [{ entity, fields: [{ id }] }]; `saveCarried` takes the whole list).
 */
export function EntitiesEditor({ about, named, save, onDone, mayRemove = true, carried = null, saveCarried = null }) {
  const [busy, setBusy] = useState(false);
  const [all, setAll] = useState(null);
  useEffect(() => {
    let gone = false;
    api('GET', entitiesUrl(state.projectId))
      .then((d) => !gone && setAll(d.entities))
      .catch((err) => {
        toast(message(err));
        if (!gone) setAll([]);
      });
    return () => {
      gone = true;
    };
  }, []);
  const put = async (ids) => {
    setBusy(true);
    await save(ids);
    setBusy(false);
  };
  const ids = named.map((e) => e.id);
  const others = (all ?? []).filter((e) => !ids.includes(e.id));
  // What it carries out, by entity: the whole list goes back with one entity's fields changed.
  const tickedOf = (id) => ((carried ?? []).find((x) => x.entity === id)?.fields ?? []).map((f) => f.id);
  const tick = async (id, fields) => {
    setBusy(true);
    await saveCarried([...ids.filter((other) => other !== id).map((other) => ({ entity: other, fields: tickedOf(other) })), { entity: id, fields }].filter((x) => x.fields.length));
    setBusy(false);
  };
  return (
    <Stack gap="sm">
      <Text size="sm" c="dimmed">
        {about}
      </Text>
      {named.map((e) => (
        <Box key={e.id}>
          <Group gap={8} wrap="nowrap">
            <Text size="sm" truncate="end" className="kb-grow">
              {e.name}
              {e.kind ? ` · ${e.kind}` : ''}
            </Text>
            {mayRemove && <CloseButton size="sm" aria-label={`No longer about ${e.name}`} disabled={busy} onClick={() => put(ids.filter((id) => id !== e.id))} />}
          </Group>
          {saveCarried && <CarriedFields entity={e} ticked={tickedOf(e.id)} busy={busy} onChange={(fields) => tick(e.id, fields)} />}
        </Box>
      ))}
      {all === null ? (
        <Center py="xs">
          <Loader size="xs" />
        </Center>
      ) : others.length ? (
        <Select
          placeholder="It is about…"
          aria-label="Name an entity it is about"
          searchable
          disabled={busy}
          data={others.map((e) => ({ value: e.id, label: e.kind ? `${e.name} · ${e.kind}` : e.name }))}
          value={null}
          onChange={(value) => value && put([...ids, value])}
          comboboxProps={{ zIndex: 400 }}
        />
      ) : (
        !named.length && (
          <Text size="sm" c="dimmed">
            The project has no entity yet: its Entities page makes them.
          </Text>
        )
      )}
      <Group justify="flex-end" mt="xs">
        <Button size="xs" variant="default" onClick={onDone}>
          Done
        </Button>
      </Group>
    </Stack>
  );
}

function DeleteCard({ card, onDone }) {
  const [saving, setSaving] = useState(false);
  return (
    <Stack gap="sm">
      <Text size="sm">
        Delete {card.key}, {card.title}? {linked('Settings → Deleted')} brings it back.
      </Text>
      <Group gap="xs" justify="flex-end">
        <Button variant="default" size="xs" onClick={onDone} disabled={saving}>
          Keep it
        </Button>
        <Button
          color="red"
          size="xs"
          loading={saving}
          onClick={async () => {
            setSaving(true);
            try {
              await api('DELETE', `${projectUrl()}/cards/${encodeURIComponent(card.key)}`);
              onDone();
              closeDialog();
              state.cards = state.cards.filter((c) => c.key !== card.key);
              render();
              toast(`${card.key} deleted. Settings → Deleted brings it back.`);
            } catch (err) {
              toast(message(err));
              setSaving(false);
            }
          }}
        >
          Delete
        </Button>
      </Group>
    </Stack>
  );
}
