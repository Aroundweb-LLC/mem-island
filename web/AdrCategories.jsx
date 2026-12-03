// The categories of a project's decisions (MI-93): a tree of three levels on the left of the
// Decisions page, which filters its grid. They are for the people who use the page: an ADR is as
// it was whatever category it is in, and nothing else on the board shows them.
import { ActionIcon, Badge, Box, Button, Group, Menu, Modal, MultiSelect, NavLink, Select, Stack, Text, TextInput, Tooltip } from '@mantine/core';
import { IconArrowsMove, IconCategory, IconDots, IconListCheck, IconPencil, IconPlus, IconTrash } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { ADR_CATEGORY_DEPTH } from '../core/board.mjs';
import { adrUrl } from './adrs.jsx';
import { api, canWrite, message, projectUrl, reloadProject, state, toast } from './legacy.js';

// What the tree shows besides a category: every decision, or those in none.
export const ALL = 'all';
export const NONE = 'none';

const categoryUrl = (id) => `${projectUrl(state.projectId)}/adr-categories${id ? `/${encodeURIComponent(id)}` : ''}`;

/** Puts a decision in a category (its id), or in none (null). */
export async function setAdrCategory(number, category) {
  await api('POST', `${adrUrl(number, state.projectId)}/category`, { category });
}

/**
 * The tree as the page reads it, of what the board gives (`categories`, each with its `parent`, by
 * name; `placed`, a category's id by an ADR's number) and the project's live decisions.
 */
export function categoryTree({ categories = [], placed = {} } = {}, adrs = []) {
  const byId = new Map(categories.map((k) => [k.id, k]));
  const children = (parent) => categories.filter((k) => (k.parent ?? null) === parent);
  // What is above one, from the top down, itself last.
  const line = (id) => {
    const out = [];
    for (let k = byId.get(id); k && out.length < ADR_CATEGORY_DEPTH; k = byId.get(k.parent)) out.unshift(k);
    return out;
  };
  const level = (id) => line(id).length;
  const under = (id, left = ADR_CATEGORY_DEPTH) => [id, ...(left > 1 ? children(id).flatMap((k) => under(k.id, left - 1)) : [])];
  const height = (id, left = ADR_CATEGORY_DEPTH) => 1 + (left > 1 ? Math.max(0, ...children(id).map((k) => height(k.id, left - 1))) : 0);
  /** The category a decision is in, or null. */
  const of = (number) => (byId.has(placed[number]) ? placed[number] : null);
  /** The decisions a choice of the tree shows: a category's with those of what is under it. */
  const within = (id) => {
    if (id === ALL) return adrs;
    if (id === NONE) return adrs.filter((a) => !of(a.number));
    const ids = new Set(under(id));
    return adrs.filter((a) => ids.has(of(a.number)));
  };
  /** Every category, a parent before what is under it, each with its level from 1. */
  const flat = (parent = null, depth = 1) => children(parent).flatMap((k) => [{ ...k, level: depth }, ...(depth < ADR_CATEGORY_DEPTH ? flat(k.id, depth + 1) : [])]);
  const path = (id) => line(id).map((k) => k.name).join(' / ');
  /** Where a category may go with what is under it: not under itself or one of its own, nor deeper than the tree. */
  const homes = (id) => {
    const own = new Set(under(id));
    return flat().filter((k) => !own.has(k.id) && k.level + height(id) <= ADR_CATEGORY_DEPTH);
  };
  return { categories, byId, children, level, under, of, within, flat, path, homes };
}

/** The tree's choices for a select: each category by its place, with All and Uncategorized where `filter`. */
export const categoryOptions = (tree, { filter = false } = {}) => [
  ...(filter
    ? [
        { value: ALL, label: 'All categories' },
        { value: NONE, label: 'Uncategorized' },
      ]
    : []),
  ...tree.flat().map((k) => ({ value: k.id, label: `${'— '.repeat(k.level - 1)}${k.name}` })),
];

/** The category of one decision, on its own page: picked from the tree, or none. */
export function AdrCategorySelect({ number, tree }) {
  const [busy, setBusy] = useState(false);
  if (!tree.categories.length) return null;
  const current = tree.of(number);
  if (!canWrite()) {
    return current ? (
      <Badge size="sm" variant="light" color="gray" radius="sm" className="kb-flex-none" leftSection={<IconCategory size={12} />}>
        {tree.path(current)}
      </Badge>
    ) : null;
  }
  return (
    <Select
      size="xs"
      aria-label="Category"
      className="kb-adr-category-select"
      placeholder="No category"
      leftSection={<IconCategory size={14} />}
      clearable
      disabled={busy}
      data={tree.flat().map((k) => ({ value: k.id, label: tree.path(k.id) }))}
      value={current}
      onChange={async (value) => {
        setBusy(true);
        try {
          await setAdrCategory(number, value || null);
          await reloadProject();
        } catch (err) {
          toast(message(err));
        } finally {
          setBusy(false);
        }
      }}
    />
  );
}

/**
 * The tree, the Decisions page's left column: All, Uncategorized, then the categories, each with
 * how many decisions it holds with what is under it. A click shows them in the grid; a category's
 * ⋮ makes one under it, renames it, moves it, picks its decisions or deletes it.
 */
export function CategoryTree({ tree, value, onChange }) {
  const [editing, setEditing] = useState(null);
  const writable = canWrite();
  const count = (id) => (
    <Badge size="xs" variant="light" color="gray" radius="sm">
      {tree.within(id).length}
    </Badge>
  );
  const node = (k, depth) => {
    const kids = depth < ADR_CATEGORY_DEPTH ? tree.children(k.id) : [];
    return (
      <NavLink
        key={k.id}
        label={
          <Tooltip label={k.name} position="right" openDelay={400} withinPortal>
            <span className="kb-folder-name">{k.name}</span>
          </Tooltip>
        }
        noWrap
        // Always open: the tree is three levels, and a click picks the category.
        opened
        disableRightSectionRotation
        active={value === k.id}
        rightSection={
          <Group gap={2} wrap="nowrap">
            {count(k.id)}
            {writable && <CategoryMenu category={k} deeper={depth < ADR_CATEGORY_DEPTH} movable={tree.categories.length > 1} onEdit={setEditing} />}
          </Group>
        }
        // A link with no address: the click picks the category and goes nowhere.
        onClick={(e) => {
          e.preventDefault();
          onChange(k.id);
        }}
        className="kb-doc-link kb-adr-category"
        childrenOffset={14}
        aria-label={`Category ${k.name}`}
      >
        {kids.length ? kids.map((child) => node(child, depth + 1)) : null}
      </NavLink>
    );
  };
  return (
    <Box className="kb-adr-tree" component="nav" aria-label="Categories">
      <Group justify="space-between" wrap="nowrap" className="kb-adr-tree-head">
        <Text size="xs" fw={600} c="dimmed" tt="uppercase">
          Categories
        </Text>
        {writable && (
          <ActionIcon size="sm" variant="subtle" color="gray" aria-label="New category" title="New category" onClick={() => setEditing({ mode: 'new', parent: null })}>
            <IconPlus size={14} />
          </ActionIcon>
        )}
      </Group>
      <Stack gap={1}>
        <NavLink
          component="button"
          type="button"
          label="All"
          noWrap
          active={value === ALL}
          rightSection={count(ALL)}
          onClick={() => onChange(ALL)}
          className="kb-doc-link kb-adr-category"
        />
        {tree.categories.length > 0 && (
          <NavLink
            component="button"
            type="button"
            label="Uncategorized"
            noWrap
            active={value === NONE}
            rightSection={count(NONE)}
            onClick={() => onChange(NONE)}
            className="kb-doc-link kb-adr-category"
          />
        )}
        {tree.children(null).map((k) => node(k, 1))}
      </Stack>
      {!tree.categories.length && (
        <Text size="xs" c="dimmed" className="kb-adr-tree-empty">
          {writable ? 'No categories yet: make one to sort the decisions by.' : 'No categories yet.'}
        </Text>
      )}
      <CategoryModal editing={editing} tree={tree} onClose={() => setEditing(null)} onGone={(id) => value === id && onChange(ALL)} />
    </Box>
  );
}

/** A category's ⋮. */
function CategoryMenu({ category, deeper, movable, onEdit }) {
  return (
    <Menu position="bottom-end" withinPortal shadow="md" width={220}>
      <Menu.Target>
        <ActionIcon size="sm" variant="subtle" color="gray" aria-label={`Category ${category.name}: more`} onClick={(e) => e.stopPropagation()}>
          <IconDots size={14} />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown onClick={(e) => e.stopPropagation()}>
        <Menu.Item leftSection={<IconListCheck size={14} />} onClick={() => onEdit({ mode: 'adrs', category })}>
          Its decisions…
        </Menu.Item>
        {deeper && (
          <Menu.Item leftSection={<IconPlus size={14} />} onClick={() => onEdit({ mode: 'new', parent: category })}>
            New category under it
          </Menu.Item>
        )}
        <Menu.Item leftSection={<IconPencil size={14} />} onClick={() => onEdit({ mode: 'rename', category })}>
          Rename
        </Menu.Item>
        {movable && (
          <Menu.Item leftSection={<IconArrowsMove size={14} />} onClick={() => onEdit({ mode: 'move', category })}>
            Move…
          </Menu.Item>
        )}
        <Menu.Divider />
        <Menu.Item color="red" leftSection={<IconTrash size={14} />} onClick={() => onEdit({ mode: 'delete', category })}>
          Delete category
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}

const TOP = 'top';

/** A category made, renamed, moved, given its decisions or deleted: { mode, category, parent }. */
function CategoryModal({ editing, tree, onClose, onGone }) {
  const [name, setName] = useState('');
  const [home, setHome] = useState(TOP);
  const [picked, setPicked] = useState([]);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setName(editing?.mode === 'rename' ? editing.category.name : '');
    setHome(editing?.category?.parent ?? TOP);
    setPicked(editing?.mode === 'adrs' ? state.adrs.filter((a) => tree.of(a.number) === editing.category.id).map((a) => String(a.number)) : []);
    setError(null);
    setBusy(false);
  }, [editing]);
  if (!editing) return null;
  const { mode, category, parent } = editing;
  const run = async (work) => {
    setBusy(true);
    try {
      await work();
      await reloadProject();
      onClose();
    } catch (err) {
      setError(message(err));
      setBusy(false);
    }
  };
  const buttons = (label, props = {}) => (
    <Group justify="flex-end" mt="md" gap="xs">
      <Button variant="default" size="xs" onClick={onClose} disabled={busy}>
        Cancel
      </Button>
      <Button type="submit" size="xs" loading={busy} {...props}>
        {label}
      </Button>
    </Group>
  );
  const failed = error && (
    <Text size="xs" c="red" mt="xs">
      {error}
    </Text>
  );

  if (mode === 'delete') {
    const under = tree.children(category.id).length;
    const held = state.adrs.filter((a) => tree.of(a.number) === category.id).length;
    const to = category.parent ? tree.byId.get(category.parent)?.name : null;
    return (
      <Modal opened onClose={onClose} title={`Delete ${category.name}`} size="sm" centered>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              await api('DELETE', categoryUrl(category.id));
              onGone(category.id);
              toast(`${category.name} deleted`);
            });
          }}
        >
          <Text size="sm">
            {under || held
              ? `Nothing is lost: ${[held && `its ${held === 1 ? 'decision goes' : `${held} decisions go`} ${to ? `to ${to}` : 'to Uncategorized'}`, under && `what is under it goes ${to ? `under ${to}` : 'to the top'}`].filter(Boolean).join(', and ')}.`
              : 'It is empty.'}
          </Text>
          {failed}
          {buttons('Delete category', { color: 'red' })}
        </form>
      </Modal>
    );
  }

  if (mode === 'adrs') {
    const before = new Set(state.adrs.filter((a) => tree.of(a.number) === category.id).map((a) => a.number));
    return (
      <Modal opened onClose={onClose} title={`Decisions in ${category.name}`} centered>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              const after = new Set(picked.map(Number));
              for (const number of after) if (!before.has(number)) await setAdrCategory(number, category.id);
              for (const number of before) if (!after.has(number)) await setAdrCategory(number, null);
            });
          }}
        >
          <MultiSelect
            label="Decisions"
            data-autofocus
            description="A decision is in one category: picked here, it leaves the one it was in."
            placeholder="Pick decisions"
            searchable
            clearable
            data={state.adrs.map((a) => ({ value: String(a.number), label: `${a.key} ${a.title}` }))}
            value={picked}
            onChange={setPicked}
          />
          {failed}
          {buttons('Save')}
        </form>
      </Modal>
    );
  }

  if (mode === 'move') {
    return (
      <Modal opened onClose={onClose} title={`Move ${category.name}`} size="sm" centered>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            run(() => api('PATCH', categoryUrl(category.id), { parent: home === TOP ? null : home }));
          }}
        >
          <Select
            label="Under"
            data-autofocus
            description="It goes with what is under it, where the tree stays within three levels."
            allowDeselect={false}
            data={[{ value: TOP, label: 'The top' }, ...tree.homes(category.id).map((k) => ({ value: k.id, label: tree.path(k.id) }))]}
            value={home}
            onChange={(value) => {
              setError(null);
              setHome(value ?? TOP);
            }}
          />
          {failed}
          {buttons('Move')}
        </form>
      </Modal>
    );
  }

  return (
    <Modal opened onClose={onClose} title={mode === 'rename' ? `Rename ${category.name}` : parent ? `New category under ${parent.name}` : 'New category'} size="sm" centered>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) {
            setError('Give the category a name.');
            return;
          }
          run(() => (mode === 'rename' ? api('PATCH', categoryUrl(category.id), { name }) : api('POST', categoryUrl(), { name, parent: parent?.id ?? null })));
        }}
      >
        <TextInput
          label="Name"
          data-autofocus
          placeholder="Infrastructure, Security, Billing…"
          description="For sorting the decisions on this page: it changes nothing of a decision."
          maxLength={80}
          autoComplete="off"
          value={name}
          error={error}
          onChange={(e) => {
            setError(null);
            setName(e.currentTarget.value);
          }}
        />
        {buttons(mode === 'rename' ? 'Rename' : 'Make it')}
      </form>
    </Modal>
  );
}
