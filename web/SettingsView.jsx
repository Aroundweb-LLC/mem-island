import { ActionIcon, Alert, Badge, Box, Button, Code, ColorSwatch, CopyButton, Group, List, Modal, NumberInput, Paper, SegmentedControl, Select, Stack, Switch, Tabs, Text, Textarea, TextInput, Title, Tooltip } from '@mantine/core';
import { IconArrowBackUp, IconArrowDown, IconArrowUp, IconBrandGithub, IconColumns3, IconDownload, IconFileText, IconInfoCircle, IconLayoutBoard, IconSchema, IconTags, IconTrash, IconUsers } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { MEMORY_ASSIST, RELATED, RELATED_THRESHOLD, RELEASE_NOTES, REVIEW_LINKS, releaseName, releasePattern } from '../core/board.mjs';
import { Grid } from './grid.jsx';
import { languageOptions } from './languages.js';
import { IconAgentSession } from './icons.js';
import { api, canWrite, cloud, COLORS, COLUMNS_MAX, deleteProject, downloadExport, formatInstant, isOwner, linkGithub, message, plural, projectUrl, refreshProjects, reloadProject, state, toast } from './legacy.js';
import { Prompt } from './prompt.jsx';
import { go } from './route.js';
import { agentReads, statusColor, tagColor, useBoardState } from './store.js';

const TABS = [
  ['general', 'General', IconInfoCircle],
  ['tags', 'Tags', IconTags],
  ['columns', 'Columns', IconColumns3],
  ['members', 'Members', IconUsers],
  ['github', 'GitHub', IconBrandGithub],
  ['agents', 'Agents', IconAgentSession],
  ['deleted', 'Deleted', IconTrash],
];

/** The project's settings, a page of tabs. Only its owners change them; the others read them. */
export function SettingsView({ tab }) {
  const board = useBoardState();
  const p = board.project;
  if (!p) return null;
  const current = TABS.some(([id]) => id === tab) ? tab : 'general';
  return (
    <Box className="kb-settings">
      <Box className="kb-intro">
        <Title order={1} className="kb-title">
          Settings
        </Title>
        <Text c="dimmed" size="sm" className="kb-desc">
          {p.name}
          {!isOwner() && ' · only its owners change these'}
        </Text>
      </Box>
      <Tabs value={current} onChange={(next) => go(p.id, 'settings', next)} keepMounted={false}>
        <Tabs.List>
          {TABS.map(([id, label, Icon]) => (
            <Tabs.Tab key={id} value={id} leftSection={<Icon size={15} />}>
              {label}
            </Tabs.Tab>
          ))}
        </Tabs.List>
        <Tabs.Panel value="general" pt="lg">
          <GeneralTab key={p.id} />
        </Tabs.Panel>
        <Tabs.Panel value="tags" pt="lg">
          <TagsTab key={p.id} />
        </Tabs.Panel>
        <Tabs.Panel value="columns" pt="lg">
          <ColumnsTab key={p.id} />
        </Tabs.Panel>
        <Tabs.Panel value="members" pt="lg">
          <MembersTab key={p.id} />
        </Tabs.Panel>
        <Tabs.Panel value="github" pt="lg">
          <GithubTab key={p.id} />
        </Tabs.Panel>
        <Tabs.Panel value="agents" pt="lg">
          <AgentsTab key={p.id} />
          <RelatedSettings key={`related:${p.id}`} />
          <LinksSettings key={`links:${p.id}`} />
          <AssistSettings key={`assist:${p.id}`} />
          <ReleaseNotesSettings key={`release-notes:${p.id}`} />
        </Tabs.Panel>
        <Tabs.Panel value="deleted" pt="lg">
          <DeletedTab key={p.id} />
        </Tabs.Panel>
      </Tabs>
    </Box>
  );
}

/** Saves part of the project (name and description, tags, columns, or what agents read), then reads it again. */
async function saveProject(fields) {
  await api('PATCH', projectUrl(), fields);
  await refreshProjects();
  await reloadProject();
  toast('Saved');
}

function useSaving() {
  const [saving, setSaving] = useState(false);
  const run = async (work) => {
    setSaving(true);
    try {
      await work();
    } catch (err) {
      toast(message(err));
    } finally {
      setSaving(false);
    }
  };
  return [saving, run];
}

function SaveBar({ changed, saving, onSave, onReset }) {
  if (!isOwner()) return null;
  return (
    <Group gap="xs" mt="lg">
      <Button size="xs" onClick={onSave} loading={saving} disabled={!changed}>
        Save
      </Button>
      {changed && (
        <Button size="xs" variant="default" onClick={onReset} disabled={saving}>
          Undo the changes
        </Button>
      )}
    </Group>
  );
}

// ---------------------------------------------------------------------------

function GeneralTab() {
  const p = state.project;
  const owner = isOwner();
  const [name, setName] = useState(p.name);
  const [description, setDescription] = useState(p.description);
  const [language, setLanguage] = useState(p.language ?? 'en');
  const [saving, run] = useSaving();
  const changed = name !== p.name || description !== p.description || language !== (p.language ?? 'en');
  return (
    <Stack gap="md" className="kb-settings-panel">
      <TextInput label="Name" maxLength={80} value={name} onChange={(e) => setName(e.currentTarget.value)} readOnly={!owner} autoComplete="off" />
      <Textarea
        label="Description"
        description="Shown under the project’s name. Plain text."
        maxLength={500}
        autosize
        minRows={2}
        value={description}
        onChange={(e) => setDescription(e.currentTarget.value)}
        readOnly={!owner}
      />
      <TextInput label="Key prefix" description="Cards are numbered with it, as its cards show. It cannot change." value={p.prefix} readOnly className="kb-mono-input" />
      <Select
        label="The board’s language"
        description="The page is in English; what agents write on this board (cards, comments, memory, summaries, decisions, reviews) is written in this language. Changing it translates nothing already there."
        searchable
        allowDeselect={false}
        data={languageOptions(p.language)}
        value={language}
        onChange={(value) => value && setLanguage(value)}
        readOnly={!owner}
      />
      {owner && <ExportProject />}
      <SaveBar
        changed={changed}
        saving={saving}
        onSave={() => run(() => saveProject({ name, description, language }))}
        onReset={() => {
          setName(p.name);
          setDescription(p.description);
          setLanguage(p.language ?? 'en');
        }}
      />
      {owner && <DangerZone />}
    </Stack>
  );
}

/** The project to take away (MI-9): its owners download it as one .zip, which bin/import.mjs reads back. */
function ExportProject() {
  return (
    <Paper withBorder radius="md" p="sm">
      <Group gap="sm" justify="space-between" wrap="nowrap" className="kb-stack-phone">
        <Text size="sm">
          Take the project with you: its cards and their threads, documents, decisions, reviews, skills, the versions of its cards and documents, and its
          vault as it is kept, encrypted, in one .zip.
        </Text>
        <ExportButton />
      </Group>
    </Paper>
  );
}

function ExportButton({ label = 'Download the export' }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      size="xs"
      variant="default"
      className="kb-flex-none"
      leftSection={<IconDownload size={14} />}
      loading={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await downloadExport();
        } catch (err) {
          toast(message(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      {label}
    </Button>
  );
}

/** The project deleted, for good (MI-40): by its owners, its export offered first, its id typed again. */
function DangerZone() {
  const [opened, setOpened] = useState(false);
  return (
    <Paper withBorder radius="md" p="sm" className="kb-danger-zone">
      <Title order={2} className="kb-danger-title">
        Danger zone
      </Title>
      <Group gap="sm" justify="space-between" wrap="nowrap" className="kb-stack-phone">
        <Text size="sm">Delete this project and everything in it, for good. It cannot be undone.</Text>
        <Button size="xs" color="red" variant="outline" className="kb-flex-none" leftSection={<IconTrash size={14} />} onClick={() => setOpened(true)}>
          Delete this project…
        </Button>
      </Group>
      {opened && <DeleteProject onClose={() => setOpened(false)} />}
    </Paper>
  );
}

function DeleteProject({ onClose }) {
  const board = useBoardState();
  const p = board.project;
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const others = Math.max(0, (p.members ?? 1) - 1);
  const goes = [
    [board.cards.length, 'card', 'with their threads, checklists and versions'],
    [board.documents.length, 'document', 'the memory among them, with their versions'],
    [board.adrs.length, 'decision', ''],
    [board.reviews.length, 'review', 'with their findings'],
    [board.skills.length, 'skill', ''],
  ];
  return (
    <Modal opened onClose={busy ? () => {} : onClose} title={`Delete ${p.name}?`} size="lg" centered>
      <Stack gap="sm">
        <Text size="sm">What goes with it:</Text>
        <List size="sm" spacing={2}>
          {goes.map(([n, word, more]) => (
            <List.Item key={word}>
              {plural(n, word)}
              {more && `, ${more}`}
            </List.Item>
          ))}
          <List.Item>its vault and the files waiting in its inbox</List.Item>
          <List.Item>what its agents did in it, and its figures</List.Item>
          {others > 0 && <List.Item>{plural(others, 'other member')} lose it, and their tokens for it alone are revoked</List.Item>}
        </List>
        <Paper withBorder radius="md" p="sm">
          <Group gap="sm" justify="space-between" wrap="nowrap">
            <Text size="sm">Take it with you first: one .zip, which the board can read back.</Text>
            <ExportButton label="Download the export first" />
          </Group>
        </Paper>
        <Alert color="red" variant="light" title="Erased for good: your right to erasure under the GDPR">
          <Text size="sm">
            Deleting this project erases everything in it from Mem-Island, now: its cards and their threads, its documents and memory, its decisions,
            reviews and skills, every version of them, and its vault. Nothing of it stays with us, but for our encrypted backups, which keep it up
            to 14 days to recover from a failure; then it is gone for good.
          </Text>
          <Text size="sm" mt="xs">
            Your account and your workspace stay. On GitHub, the Mem-Island app stays installed on your repositories, and their AGENTS.md still names this
            project: remove them there. This cannot be undone.
          </Text>
        </Alert>
        <TextInput
          label={
            <>
              Type <Code>{p.id}</Code> to delete it
            </>
          }
          value={typed}
          onChange={(e) => setTyped(e.currentTarget.value)}
          autoComplete="off"
          spellCheck={false}
          data-autofocus
          className="kb-mono-input"
        />
        <Group justify="flex-end" gap="xs">
          <Button variant="default" size="xs" onClick={onClose} disabled={busy}>
            Keep it
          </Button>
          <Button
            color="red"
            size="xs"
            disabled={typed !== p.id}
            loading={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await deleteProject(typed);
                toast(`Deleted ${p.name}`);
              } catch (err) {
                toast(message(err));
                setBusy(false);
              }
            }}
          >
            Delete this project for good
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

// ---------------------------------------------------------------------------

const COLOR_DATA = COLORS.map((c) => ({ value: c, label: c }));

function TagsTab() {
  const p = state.project;
  const owner = isOwner();
  const fresh = () => p.tags.map((t) => ({ ...t }));
  const [tags, setTags] = useState(fresh);
  const [saving, run] = useSaving();
  const changed = JSON.stringify(tags.map(({ id, label, color }) => [id, label, color])) !== JSON.stringify(p.tags.map(({ id, label, color }) => [id, label, color]));
  const set = (i, patch) => setTags((list) => list.map((t, n) => (n === i ? { ...t, ...patch } : t)));
  const used = (id) => state.cards.filter((c) => c.tag === id).length;
  return (
    <Stack gap="sm" className="kb-settings-panel">
      <Text size="sm" c="dimmed">
        Tags group cards across columns, and filter the board.
      </Text>
      {tags.map((tag, i) => (
        <Group key={tag.id ?? `new-${i}`} gap="xs" wrap="nowrap" align="center">
          <ColorSwatch color={`var(--mantine-color-${tagColor(tag.color)}-6)`} size={14} withShadow={false} />
          <TextInput
            aria-label={`Tag ${i + 1} label`}
            placeholder="Label"
            maxLength={40}
            value={tag.label}
            onChange={(e) => set(i, { label: e.currentTarget.value })}
            readOnly={!owner}
            className="kb-grow"
          />
          <Select
            aria-label={`Tag ${i + 1} colour`}
            data={COLOR_DATA}
            value={tag.color}
            onChange={(color) => color && set(i, { color })}
            allowDeselect={false}
            disabled={!owner}
            w={120}
            renderOption={({ option }) => (
              <Group gap={8} wrap="nowrap">
                <ColorSwatch color={`var(--mantine-color-${tagColor(option.value)}-6)`} size={12} withShadow={false} />
                {option.label}
              </Group>
            )}
          />
          <Text size="xs" c="dimmed" w={70} ta="right">
            {tag.id ? `${used(tag.id)} card${used(tag.id) === 1 ? '' : 's'}` : 'new'}
          </Text>
          {owner && (
            <Tooltip label={tag.id && used(tag.id) ? 'Its cards keep the tag, shown as unknown' : 'Remove'}>
              <ActionIcon variant="subtle" color="gray" aria-label={`Remove tag ${tag.label || i + 1}`} onClick={() => setTags((list) => list.filter((_, n) => n !== i))}>
                <IconTrash size={16} />
              </ActionIcon>
            </Tooltip>
          )}
        </Group>
      ))}
      {!tags.length && (
        <Text size="sm" c="dimmed">
          No tags yet.
        </Text>
      )}
      {owner && (
        <Box>
          <Button size="xs" variant="default" onClick={() => setTags((list) => [...list, { label: '', color: COLORS[list.length % COLORS.length] }])}>
            Add tag
          </Button>
        </Box>
      )}
      <SaveBar
        changed={changed}
        saving={saving}
        onSave={() =>
          run(() =>
            saveProject({
              tags: tags.filter((t) => t.label.trim()).map((t) => ({ ...(t.id ? { id: t.id } : {}), label: t.label.trim(), color: t.color })),
            }),
          )
        }
        onReset={() => setTags(fresh())}
      />
    </Stack>
  );
}

// ---------------------------------------------------------------------------

/** The board's columns, left to right: the four standard ones stay; the project's own can be added, renamed, moved and removed. */
function ColumnsTab() {
  const p = state.project;
  const owner = isOwner();
  const fresh = () => ({ columns: p.columns.map((c) => ({ ...c })), moves: {} });
  const [draft, setDraft] = useState(fresh);
  const [removing, setRemoving] = useState(null);
  const [target, setTarget] = useState('todo');
  const [saving, run] = useSaving();
  const { columns, moves } = draft;
  const changed = JSON.stringify(columns.map((c) => [c.id, c.label, c.note])) !== JSON.stringify(p.columns.map((c) => [c.id, c.label, c.note]));
  // Where a column's cards will be once the removals so far are saved.
  const landing = (status) => {
    let s = status;
    for (let n = 0; moves[s] && n < 20; n += 1) s = moves[s];
    return s;
  };
  const cardsOf = (column) => (column.id ? state.cards.filter((c) => landing(c.status) === column.id).length : 0);
  const update = (change) => setDraft((d) => change({ columns: d.columns.map((c) => ({ ...c })), moves: { ...d.moves } }));
  const move = (i, by) =>
    update((d) => {
      d.columns.splice(i + by, 0, ...d.columns.splice(i, 1));
      return d;
    });
  const remove = (i, to) => {
    update((d) => {
      const [gone] = d.columns.splice(i, 1);
      if (gone.id && to) d.moves[gone.id] = to;
      return d;
    });
    setRemoving(null);
  };
  const add = () =>
    update((d) => {
      // A new column goes before Done, where work that is not finished goes.
      const done = d.columns.findIndex((c) => c.id === 'done');
      d.columns.splice(done === -1 ? d.columns.length : done, 0, { label: '', note: '', standard: false });
      return d;
    });
  const custom = columns.filter((c) => !c.standard).length;
  const save = () => {
    if (columns.some((c) => !c.standard && c.id && !c.label.trim())) {
      toast('Give every column a name.');
      return;
    }
    return run(() =>
      saveProject({
        columns: columns
          .filter((c) => c.standard || c.label.trim())
          .map((c) => (c.standard ? { id: c.id } : { ...(c.id ? { id: c.id } : {}), label: c.label.trim(), note: (c.note ?? '').trim() })),
        moves,
      }),
    );
  };

  return (
    <Stack gap="xs" className="kb-settings-panel">
      <Text size="sm" c="dimmed">
        Top to bottom is left to right on the board. The standard columns cannot be renamed or removed.
      </Text>
      {columns.map((column, i) => {
        const name = column.label.trim() || 'the new column';
        const arrows = owner && (
          <Group gap={0} wrap="nowrap">
            <ActionIcon variant="subtle" color="gray" aria-label={`Move ${name} up`} disabled={i === 0} onClick={() => move(i, -1)}>
              <IconArrowUp size={16} />
            </ActionIcon>
            <ActionIcon variant="subtle" color="gray" aria-label={`Move ${name} down`} disabled={i === columns.length - 1} onClick={() => move(i, 1)}>
              <IconArrowDown size={16} />
            </ActionIcon>
          </Group>
        );
        const dot = <ColorSwatch color={`var(--mantine-color-${statusColor(column)}-6)`} size={10} withShadow={false} />;
        if (column.standard) {
          return (
            <Group key={column.id} gap="sm" wrap="nowrap" className="kb-column-row">
              {dot}
              <Text size="sm" fw={500} className="kb-grow">
                {column.label}{' '}
                <Text span size="xs" c="dimmed">
                  {column.note}
                </Text>
              </Text>
              {arrows}
              <Badge size="xs" variant="light" color="gray" w={70}>
                Standard
              </Badge>
            </Group>
          );
        }
        const cards = cardsOf(column);
        if (removing === i) {
          const others = columns.filter((c) => c !== column && c.id).map((c) => ({ value: c.id, label: c.label.trim() || c.id }));
          return (
            <Paper key={column.id ?? `new-${i}`} withBorder p="xs" radius="md" className="kb-column-row">
              <Group gap="xs" wrap="wrap">
                {dot}
                <Text size="sm">
                  {column.label.trim() || 'This column'} holds {cards} card{cards === 1 ? '' : 's'}. Move them to
                </Text>
                <Select size="xs" w={160} data={others} value={target} onChange={(v) => v && setTarget(v)} allowDeselect={false} aria-label={`Move the cards of ${name} to`} />
                <Button size="xs" variant="default" onClick={() => setRemoving(null)}>
                  Keep
                </Button>
                <Button size="xs" color="red" onClick={() => remove(i, target)}>
                  Remove
                </Button>
              </Group>
            </Paper>
          );
        }
        return (
          <Group key={column.id ?? `new-${i}`} gap="xs" wrap="nowrap" className="kb-column-row">
            {dot}
            <TextInput
              aria-label={`Column ${i + 1} name`}
              placeholder="Name"
              maxLength={40}
              value={column.label}
              readOnly={!owner}
              onChange={(e) => {
                const label = e.currentTarget.value;
                update((d) => ((d.columns[i].label = label), d));
              }}
              w={180}
            />
            <TextInput
              aria-label={`Column ${i + 1} note`}
              placeholder="Note, optional"
              maxLength={120}
              value={column.note ?? ''}
              readOnly={!owner}
              onChange={(e) => {
                const note = e.currentTarget.value;
                update((d) => ((d.columns[i].note = note), d));
              }}
              className="kb-grow"
            />
            {arrows}
            {owner && (
              <Button
                size="xs"
                variant="default"
                w={70}
                onClick={() => {
                  if (cards) {
                    setTarget('todo');
                    setRemoving(i);
                  } else remove(i);
                }}
              >
                Remove
              </Button>
            )}
          </Group>
        );
      })}
      {owner && (
        <Box>
          <Button size="xs" variant="default" onClick={add} disabled={custom >= COLUMNS_MAX}>
            Add column
          </Button>
        </Box>
      )}
      <SaveBar
        changed={changed}
        saving={saving}
        onSave={save}
        onReset={() => {
          setDraft(fresh());
          setRemoving(null);
        }}
      />
    </Stack>
  );
}

// ---------------------------------------------------------------------------

const ROLES = [
  { value: 'owner', label: 'Owner' },
  { value: 'editor', label: 'Editor' },
  { value: 'viewer', label: 'Viewer' },
];
const roleLabel = (role) => ROLES.find((r) => r.value === role)?.label ?? role;

function MembersTab() {
  const owner = isOwner();
  const [data, setData] = useState(null);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('editor');
  const [saving, run] = useSaving();
  const load = async () => {
    try {
      setData(await api('GET', `${projectUrl()}/members`));
    } catch (err) {
      setData({ members: [], invitations: [], error: message(err) });
    }
  };
  useEffect(() => {
    load();
  }, []);
  const act = (work, done) =>
    run(async () => {
      await work();
      await load();
      await refreshProjects();
      if (done) toast(done);
    });
  if (!data) return <Text c="dimmed">Loading…</Text>;
  return (
    <Stack gap="sm" className="kb-settings-panel">
      <Text size="sm" c="dimmed">
        Editors change cards and files, viewers read them, owners also manage the project. The vault opens for whoever knows its passphrase: give a shared
        project a passphrase of its own.
      </Text>
      {data.error && <Alert color="red">{data.error}</Alert>}
      {data.members.map((m) => (
        <Group key={m.id} gap="sm" wrap="nowrap" className="kb-member">
          <Box className="kb-grow">
            <Text size="sm" fw={500} truncate="end">
              {m.name || m.email}
              {m.you ? ' (you)' : ''}
            </Text>
            {m.name && (
              <Text size="xs" c="dimmed" truncate="end">
                {m.email}
              </Text>
            )}
          </Box>
          <Select
            aria-label={`Role of ${m.email}`}
            data={ROLES}
            value={m.role}
            w={120}
            allowDeselect={false}
            disabled={!owner || saving}
            onChange={(next) => next && next !== m.role && act(() => api('PATCH', `${projectUrl()}/members/${m.id}`, { role: next }))}
          />
          {owner && !m.you && (
            <Button size="xs" variant="subtle" color="red" disabled={saving} onClick={() => act(() => api('DELETE', `${projectUrl()}/members/${m.id}`), `${m.email} no longer sees the project.`)}>
              Remove
            </Button>
          )}
        </Group>
      ))}
      {data.invitations.map((i) => (
        <Group key={i.id} gap="sm" wrap="nowrap" className="kb-member">
          <Text size="sm" className="kb-grow" truncate="end">
            {i.email}
          </Text>
          <Badge variant="light" color="gray">
            invited · {roleLabel(i.role)}
          </Badge>
          {owner && (
            <Button size="xs" variant="subtle" color="red" disabled={saving} onClick={() => act(() => api('DELETE', `${projectUrl()}/invitations/${i.id}`))}>
              Withdraw
            </Button>
          )}
        </Group>
      ))}
      {owner && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            act(async () => {
              const result = await api('POST', `${projectUrl()}/members`, { email, role });
              setEmail('');
              toast(result.invited ? 'Invited: they see the project once they sign up with that address.' : 'Shared.');
            });
          }}
        >
          <Group gap="xs" mt="sm" wrap="nowrap" align="flex-end" className="kb-stack-phone">
            <TextInput label="Share with" type="email" placeholder="name@example.com" value={email} onChange={(e) => setEmail(e.currentTarget.value.trim())} autoComplete="off" className="kb-grow" />
            <Select aria-label="Their role" data={ROLES} value={role} onChange={(v) => v && setRole(v)} allowDeselect={false} w={120} />
            <Button type="submit" loading={saving} disabled={!email}>
              Share
            </Button>
          </Group>
        </form>
      )}
    </Stack>
  );
}

// ---------------------------------------------------------------------------

function Copy({ value, label }) {
  return (
    <CopyButton value={value}>
      {({ copied, copy }) => (
        <Button size="compact-xs" variant={copied ? 'light' : 'default'} color={copied ? 'green' : undefined} onClick={copy}>
          {copied ? 'Copied' : label}
        </Button>
      )}
    </CopyButton>
  );
}

/**
 * The repositories whose commits and pull requests name the project's cards. With the Mem-Island
 * GitHub App (cloud/github-app.mjs), Link GitHub installs it, and the owner picks a repository its
 * installations cover; without it, each repository is linked the old way, with a webhook of its own.
 */
function GithubTab() {
  const owner = isOwner();
  const app = cloud.session?.github ?? null;
  const [repos, setRepos] = useState(null);
  const [repo, setRepo] = useState('');
  // The webhook's secret is shown once, when the repository is linked or gets a new one.
  const [shown, setShown] = useState(null);
  // Through the App: the repositories this person's installations cover, by account, and the one picked.
  const [accounts, setAccounts] = useState(null);
  const [picked, setPicked] = useState(null);
  const [saving, run] = useSaving();
  const load = async () => {
    try {
      setRepos((await api('GET', `${projectUrl()}/repos`)).repos);
    } catch (err) {
      setRepos({ error: message(err) });
    }
    if (app && owner) {
      try {
        setAccounts((await api('GET', '/api/github/repositories')).accounts);
      } catch (err) {
        setAccounts({ error: message(err) });
      }
    }
  };
  useEffect(() => {
    load();
  }, []);
  const act = (work) =>
    run(async () => {
      await work();
      await load();
    });
  const prefix = state.project.prefix;
  const throughApp = new Set(Array.isArray(repos) ? repos.filter((r) => r.via === 'app').map((r) => r.repo) : []);
  const choices = Array.isArray(accounts)
    ? accounts
        .filter((a) => a.repos.length)
        .map((a) => ({
          group: a.account,
          items: a.repos.map((r) => ({ value: `${a.installation}:${r.repo}`, label: r.repo, disabled: throughApp.has(r.repo) })),
        }))
    : [];
  return (
    <Stack gap="sm" className="kb-settings-panel">
      <Text size="sm" c="dimmed">
        A commit whose message names a card ({prefix}-12), a pull request whose title does, or either on a branch named after one ({prefix.toLowerCase()}-12-login),
        shows on that card. Nothing moves a card.{app ? '' : ' The webhook needs no GitHub token.'}
      </Text>
      {!repos && <Text c="dimmed">Loading…</Text>}
      {repos?.error && <Alert color="red">{repos.error}</Alert>}
      {Array.isArray(repos) &&
        repos.map((r) => (
          <Group key={r.id} gap="sm" wrap="nowrap" className="kb-member">
            <IconBrandGithub size={18} />
            <Text size="sm" ff="monospace" className="kb-grow" truncate="end">
              {r.repo}
            </Text>
            {app && (
              <Badge variant="light" color={r.via === 'app' ? 'primary' : 'gray'}>
                {r.via === 'app' ? 'GitHub App' : 'webhook'}
              </Badge>
            )}
            <Badge variant="light" color={r.lastDelivery ? 'green' : 'gray'}>
              {r.lastDelivery ? `delivered ${formatInstant(r.lastDelivery)}` : 'no delivery yet'}
            </Badge>
            {owner && (
              <>
                {r.via !== 'app' && (
                  <Button size="xs" variant="default" disabled={saving} onClick={() => act(async () => setShown((await api('POST', `${projectUrl()}/repos/${r.id}`)).repo))}>
                    New secret
                  </Button>
                )}
                <Button
                  size="xs"
                  variant="subtle"
                  color="red"
                  disabled={saving}
                  onClick={() =>
                    act(async () => {
                      await api('DELETE', `${projectUrl()}/repos/${r.id}`);
                      if (shown?.id === r.id) setShown(null);
                    })
                  }
                >
                  Unlink
                </Button>
              </>
            )}
          </Group>
        ))}
      {Array.isArray(repos) && !repos.length && (
        <Text size="sm" c="dimmed">
          No repository linked yet.
        </Text>
      )}
      {app && owner && Array.isArray(repos) && repos.some((r) => r.via !== 'app') && (
        <Text size="xs" c="dimmed">
          A repository with a webhook was linked the old way: pick it below to move it to the GitHub App, then delete its webhook on GitHub.
        </Text>
      )}
      {shown && (
        <Alert color="primary" variant="light" title={`Add the webhook to ${shown.repo}`}>
          <List size="sm" type="ordered" spacing={6}>
            <List.Item>On GitHub: the repository → Settings → Webhooks → Add webhook.</List.Item>
            <List.Item>
              Payload URL: <Code>{shown.hook}</Code> <Copy value={shown.hook} label="Copy" />
            </List.Item>
            <List.Item>
              Content type: <Code>application/json</Code>.
            </List.Item>
            <List.Item>
              Secret: <Code>{shown.secret}</Code> <Copy value={shown.secret} label="Copy" /> It is shown only now.
            </List.Item>
            <List.Item>Which events: “Let me select individual events”, then Pushes, Pull requests and Check suites.</List.Item>
          </List>
        </Alert>
      )}
      {app && owner && (
        <Paper withBorder radius="md" p="md" mt="sm" className="kb-github-app">
          <Stack gap="sm">
            <Group gap="sm" justify="space-between" wrap="nowrap">
              <Text size="sm" c="dimmed">
                Link GitHub opens GitHub: pick the account and the repositories Mem-Island may see, then you come back here to choose one.
              </Text>
              <Button variant="default" leftSection={<IconBrandGithub size={16} />} onClick={() => linkGithub(state.projectId)} className="kb-flex-none">
                Link GitHub
              </Button>
            </Group>
            {accounts?.error && <Alert color="red">{accounts.error}</Alert>}
            {Array.isArray(accounts) && !choices.length && (
              <Text size="sm" c="dimmed">
                {accounts.length ? 'The accounts you linked cover no repository yet: Link GitHub to choose some.' : 'No GitHub account linked yet.'}
              </Text>
            )}
            {choices.length > 0 && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const at = picked.indexOf(':');
                  act(async () => {
                    const { repo: linked } = await api('POST', `${projectUrl()}/repos`, { installation: Number(picked.slice(0, at)), repo: picked.slice(at + 1) });
                    toast(linked.replaced ? `${linked.repo} now comes through the GitHub App: delete its old webhook on GitHub.` : `${linked.repo} is linked.`);
                    setPicked(null);
                  });
                }}
              >
                <Group gap="xs" wrap="nowrap" align="flex-end">
                  <Select
                    label="Your repositories"
                    placeholder="Pick one"
                    data={choices}
                    value={picked}
                    onChange={setPicked}
                    searchable
                    nothingFoundMessage="None"
                    className="kb-grow"
                  />
                  <Button type="submit" loading={saving} disabled={!picked}>
                    OK
                  </Button>
                </Group>
              </form>
            )}
          </Stack>
        </Paper>
      )}
      {!app && owner && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            act(async () => {
              setShown((await api('POST', `${projectUrl()}/repos`, { repo })).repo);
              setRepo('');
            });
          }}
        >
          <Group gap="xs" mt="sm" wrap="nowrap" align="flex-end">
            <TextInput
              label="Link a repository"
              placeholder="owner/repository"
              value={repo}
              onChange={(e) => setRepo(e.currentTarget.value.trim())}
              autoComplete="off"
              spellCheck={false}
              className="kb-grow kb-mono-input"
            />
            <Button type="submit" loading={saving} disabled={!repo}>
              Link
            </Button>
          </Group>
        </form>
      )}
    </Stack>
  );
}

// ---------------------------------------------------------------------------

// The parts of a project its agents may read, as core/board.mjs names them (AGENT_PARTS).
const AGENT_PARTS = [
  ['tasks', 'Tasks', 'The cards: agents read them, claim them, move them and say on them what is done.'],
  ['decisions', 'Decisions', 'The ADRs: agents keep to the accepted ones and propose new ones for the owners to decide.'],
  ['reviews', 'Reviews', 'Code reviews: agents record them, finding by finding, and read the earlier ones first.'],
  ['files', 'Files', 'The project’s documents outside Memory: agents read its notes, plans and runbooks, and write them.'],
  ['memory', 'Memory', 'The documents of the folder Memory: every session reads them before it starts, and agents keep them up to date. Kept apart from Files.'],
  ['skills', 'Skills', 'The steps you keep for the project’s jobs: an agent takes one when its work fits, and proposes new ones and changes for you to accept.'],
  ['entities', 'Entities', 'The concepts the project is about, and what must hold of each: agents read them before the work, and write them as they learn what is needed.'],
];

// Related: agents ask what on the board is about a subject, and Jev judges it (cloud/related.mjs).
function RelatedSettings() {
  const p = state.project;
  const owner = isOwner();
  const saved = { ...RELATED, ...p.related };
  const [related, setRelated] = useState(saved);
  const [saving, run] = useSaving();
  const changed = related.on !== saved.on || related.threshold !== saved.threshold;
  const valid = typeof related.threshold === 'number' && related.threshold >= RELATED_THRESHOLD.min && related.threshold <= RELATED_THRESHOLD.max;
  return (
    <Stack gap="sm" className="kb-settings-panel" mt="xl">
      <Title order={5}>Related</Title>
      <Text size="sm" c="dimmed">
        An agent names a subject (“login and authentication”) and gets everything on this board about it: its decisions, cards, findings, documents and
        skills, as Jev judges them rather than by the words they share (the <Code>related</Code> tool). Their text goes to Jev’s provider to be
        weighed; the parts kept from agents above do not.
      </Text>
      <Switch
        label="Agents ask Jev what is related"
        checked={related.on}
        onChange={(e) => setRelated({ ...related, on: e.currentTarget.checked })}
        disabled={!owner}
      />
      <NumberInput
        label="How sure Jev must be"
        description="The probability an item must have of being about the subject, between 0.05 and 0.95: lower gives more, higher fewer and surer."
        value={related.threshold}
        min={RELATED_THRESHOLD.min}
        max={RELATED_THRESHOLD.max}
        step={0.05}
        decimalScale={2}
        disabled={!owner}
        onChange={(value) => setRelated({ ...related, threshold: typeof value === 'number' ? value : NaN })}
        className="kb-related-threshold"
      />
      <SaveBar changed={changed && valid} saving={saving} onSave={() => run(() => saveProject({ related }))} onReset={() => setRelated(saved)} />
    </Stack>
  );
}

// Links of the same findings (cloud/links.mjs, MI-22): as a review is recorded, Jev judges which
// of its findings are the same problem as an earlier one.
function LinksSettings() {
  const p = state.project;
  const owner = isOwner();
  const saved = { ...REVIEW_LINKS, ...p.reviewLinks };
  const [links, setLinks] = useState(saved);
  const [saving, run] = useSaving();
  const changed = links.on !== saved.on || links.threshold !== saved.threshold;
  const valid = typeof links.threshold === 'number' && links.threshold >= RELATED_THRESHOLD.min && links.threshold <= RELATED_THRESHOLD.max;
  return (
    <Stack gap="sm" className="kb-settings-panel" mt="xl">
      <Title order={5}>The same findings</Title>
      <Text size="sm" c="dimmed">
        No agent reads another review’s findings: each review is its reviewer’s own. As one is recorded, Jev judges which of its findings are the same
        problem as an earlier finding, and Reviews shows them together: found by two reviews on their own, or the same as one you rejected, beside your
        reason. A link is not a triage. The findings’ text goes to Jev’s provider to be weighed.
      </Text>
      <Switch label="Link the same findings" checked={links.on} onChange={(e) => setLinks({ ...links, on: e.currentTarget.checked })} disabled={!owner} />
      <NumberInput
        label="How sure Jev must be"
        description="The probability that two findings are one problem, between 0.05 and 0.95. A wrong link costs more than a missed one: keep it high, and lower it once the first links look right."
        value={links.threshold}
        min={RELATED_THRESHOLD.min}
        max={RELATED_THRESHOLD.max}
        step={0.05}
        decimalScale={2}
        disabled={!owner}
        onChange={(value) => setLinks({ ...links, threshold: typeof value === 'number' ? value : NaN })}
        className="kb-related-threshold"
      />
      <SaveBar changed={changed && valid} saving={saving} onSave={() => run(() => saveProject({ reviewLinks: links }))} onReset={() => setLinks(saved)} />
    </Stack>
  );
}

// The memory's assistant (cloud/assist.mjs, MI-23): each piece on its own, with its threshold.
const ASSIST_PIECES = [
  {
    piece: 'stale',
    label: 'Mark memory that may be out of date',
    text: 'When a card is moved to Done, an ADR’s status changes or a pull request that names a card is merged, Jev reads each Memory document people and agents wrote, and each entity that the card or the ADR names, and judges whether it is now out of date. The document or the entity is marked on its page, on your Dashboard and for agents. Those texts go to Jev’s provider.',
    sure: 'The probability that the document or the entity is out of date.',
  },
  {
    piece: 'meaning',
    label: 'Search by meaning',
    text: 'The search finds cards, documents, ADRs and entities by what they mean, beside the words they hold, in any language: a Greek document for an English question. Their text goes to Cloudflare Workers AI to be turned into embeddings, as it changes.',
    sure: 'How close in meaning an item must be to the question, between 0.05 and 0.95: the search shows each hit’s. Lower it if what you mean is not found, raise it if what comes is unrelated.',
  },
  {
    piece: 'checks',
    label: 'Check what agents write in the memory',
    text: 'When an agent writes a Memory document, Jev weighs it against the accepted ADRs, the other Memory documents and the entities; when it writes an entity, against the Memory documents and the other entities. A contradiction or a repeat comes to your Dashboard as advice: a fact has one home, an entity or a document. The write is never refused. Those texts go to Jev’s provider.',
    sure: 'The probability of a contradiction or a repeat.',
  },
  {
    piece: 'decisions',
    label: 'Find decisions in comments',
    text: 'When someone writes a comment on a card on the page, Jev judges whether it holds a decision later work should keep to. Your Dashboard offers to add it to a Memory document. The comment, its card and the few comments before it go to Jev’s provider.',
    sure: 'The probability that the comment holds a decision.',
  },
];

function AssistSettings() {
  const p = state.project;
  const owner = isOwner();
  const saved = Object.fromEntries(Object.entries(MEMORY_ASSIST).map(([piece, d]) => [piece, { ...d, ...p.memoryAssist?.[piece] }]));
  const [assist, setAssist] = useState(saved);
  const [saving, run] = useSaving();
  const set = (piece, change) => setAssist({ ...assist, [piece]: { ...assist[piece], ...change } });
  const changed = Object.keys(MEMORY_ASSIST).some((piece) => assist[piece].on !== saved[piece].on || assist[piece].threshold !== saved[piece].threshold);
  const valid = Object.values(assist).every((s) => typeof s.threshold === 'number' && s.threshold >= RELATED_THRESHOLD.min && s.threshold <= RELATED_THRESHOLD.max);
  return (
    <Stack gap="sm" className="kb-settings-panel" mt="xl">
      <Title order={5}>The memory’s assistant</Title>
      <Text size="sm" c="dimmed">
        Models inside Mem-Island, where no agent is there to ask or where the judgment should not be the writing agent’s own. It advises you, and never acts:
        you decide. Each piece is off until you turn it on. What this project keeps from agents is never sent, nor the vault.
      </Text>
      {ASSIST_PIECES.map(({ piece, label, text, sure }) => (
        <Stack key={piece} gap={6} className="kb-assist-piece">
          <Switch label={label} checked={assist[piece].on} onChange={(e) => set(piece, { on: e.currentTarget.checked })} disabled={!owner} />
          <Text size="xs" c="dimmed">
            {text}
          </Text>
          <NumberInput
            label="How sure it must be"
            description={sure}
            value={assist[piece].threshold}
            min={RELATED_THRESHOLD.min}
            max={RELATED_THRESHOLD.max}
            step={0.05}
            decimalScale={2}
            disabled={!owner || !assist[piece].on}
            onChange={(value) => set(piece, { threshold: typeof value === 'number' ? value : NaN })}
            className="kb-related-threshold"
          />
        </Stack>
      ))}
      <SaveBar changed={changed && valid} saving={saving} onSave={() => run(() => saveProject({ memoryAssist: assist }))} onReset={() => setAssist(saved)} />
    </Stack>
  );
}

// How a project's release notes go: a release a month or a day, and how each is named.
const SAMPLE_DAY = '2026-08-18';
const NAMES = {
  month: ['YY.MM', 'YYYY-MM', 'MM/YY', 'MMM YYYY'],
  day: ['YY.MM.DD', 'YYYY-MM-DD', 'DD/MM/YY', 'D MMM YYYY'],
};
const OWN = 'own';

function ReleaseNotesSettings() {
  const p = state.project;
  const owner = isOwner();
  const saved = { ...RELEASE_NOTES, ...p.releaseNotes };
  const [notes, setNotes] = useState(saved);
  const [saving, run] = useSaving();
  const changed = ['by', 'month', 'day'].some((k) => notes[k] !== saved[k]);
  const valid = releasePattern(notes.month, 'month') && releasePattern(notes.day, 'day');
  return (
    <Stack gap="sm" className="kb-settings-panel" mt="xl">
      <Title order={5}>Release notes</Title>
      <Text size="sm" c="dimmed">
        An agent writes them from the cards done, release by release (the prompt <Prompt name="release_notes" />). The dates alone make a release: the
        cards done in a month, or in a day.
      </Text>
      <SegmentedControl
        value={notes.by}
        disabled={!owner}
        data={[
          { value: 'month', label: 'A release a month' },
          { value: 'day', label: 'A release a day' },
        ]}
        onChange={(by) => setNotes({ ...notes, by })}
        className="kb-flex-none"
      />
      {['month', 'day'].map((by) => (
        <ReleaseName key={by} by={by} value={notes[by]} disabled={!owner} onChange={(value) => setNotes({ ...notes, [by]: value })} />
      ))}
      <SaveBar changed={changed && valid} saving={saving} onSave={() => run(() => saveProject({ releaseNotes: notes }))} onReset={() => setNotes(saved)} />
    </Stack>
  );
}

/** A release's name: one of a few, or the project's own pattern, with how it comes out. */
function ReleaseName({ by, value, disabled, onChange }) {
  const [own, setOwn] = useState(!NAMES[by].includes(value));
  const ok = releasePattern(value, by);
  return (
    <Group align="flex-start" gap="sm">
      <Select
        label={by === 'month' ? 'A month’s name' : 'A day’s name'}
        w={220}
        disabled={disabled}
        allowDeselect={false}
        data={[...NAMES[by].map((pattern) => ({ value: pattern, label: releaseName(SAMPLE_DAY, pattern) })), { value: OWN, label: 'Your own…' }]}
        value={own ? OWN : value}
        onChange={(next) => {
          if (next === OWN) setOwn(true);
          else if (next) {
            setOwn(false);
            onChange(next);
          }
        }}
      />
      {own && (
        <TextInput
          label="Its pattern"
          description="YYYY, YY, MMM (Aug), MM, M, DD, D; text in [ ] stays as it is"
          w={280}
          maxLength={40}
          disabled={disabled}
          className="kb-mono-input"
          value={value}
          onChange={(e) => onChange(e.currentTarget.value)}
          error={ok ? null : `It needs a year and a month${by === 'day' ? ', and a day' : ''}.`}
        />
      )}
      <Text size="sm" c="dimmed" mt={28}>
        {ok ? `e.g. ${releaseName(SAMPLE_DAY, value)}` : '—'}
      </Text>
    </Group>
  );
}

/** What the project's agents read through MCP; the page shows everything either way. */
function AgentsTab() {
  const p = state.project;
  const owner = isOwner();
  const saved = Object.fromEntries(AGENT_PARTS.map(([id]) => [id, agentReads(p, id)]));
  const [access, setAccess] = useState(saved);
  const [saving, run] = useSaving();
  const changed = AGENT_PARTS.some(([id]) => access[id] !== saved[id]);
  return (
    <Stack gap="md" className="kb-settings-panel">
      <Text size="sm" c="dimmed">
        What this project’s agents read and work on, through MCP. This page shows everything either way; a part kept from agents is not in their
        tools.
      </Text>
      {AGENT_PARTS.map(([id, label, about]) => (
        <Switch
          key={id}
          label={label}
          description={about}
          checked={access[id]}
          onChange={(e) => setAccess({ ...access, [id]: e.currentTarget.checked })}
          disabled={!owner}
        />
      ))}
      <Text size="xs" c="dimmed">
        An agent already at work learns of a change from its next call. Tasks changes a repository’s <Code>.memisland/AGENTS.md</Code> too (the card
        each commit names): its agents bring it up to date when they take their next card, and ask before they commit it (or run{' '}
        the prompt <Prompt name="init" args={p.id} /> there).
      </Text>
      <SaveBar changed={changed} saving={saving} onSave={() => run(() => saveProject({ agentAccess: access }))} onReset={() => setAccess(saved)} />
    </Stack>
  );
}

// ---------------------------------------------------------------------------

/** The project's deleted cards, documents and entities, kept in the database, and bringing them back. */
function DeletedTab() {
  const writable = canWrite();
  const [data, setData] = useState(null);
  const [saving, run] = useSaving();
  const load = async () => {
    try {
      setData(await api('GET', `${projectUrl()}/deleted`));
    } catch (err) {
      setData({ cards: [], documents: [], entities: [], error: message(err) });
    }
  };
  useEffect(() => {
    load();
  }, []);
  const restore = (path, done) =>
    run(async () => {
      await api('POST', `${projectUrl()}/${path}/restore`);
      await reloadProject();
      await load();
      toast(done);
    });
  if (!data) return <Text c="dimmed">Loading…</Text>;
  const entities = data.entities ?? [];
  const empty = !data.cards.length && !data.documents.length && !entities.length;
  return (
    <Stack gap="sm" className="kb-settings-panel">
      <Text size="sm" c="dimmed">
        What was deleted from the board stays in the database. Bringing a card back puts it at the end of its column; a document or an entity whose name
        was taken meanwhile comes back as “(restored)”.
      </Text>
      {data.error && <Alert color="red">{data.error}</Alert>}
      {empty && (
        <Text size="sm" c="dimmed">
          Nothing deleted.
        </Text>
      )}
      {!empty && (
        <Grid
          className="kb-deleted"
          records={[
            ...data.cards.map((c) => ({ id: `card/${c.key}`, kind: 'Card', key: c.key, name: c.title, deleted: c.deleted, path: `cards/${encodeURIComponent(c.key)}`, done: `${c.key} is back on the board.` })),
            ...data.documents.map((d) => ({ id: `document/${d.id}`, kind: 'Document', key: '', name: d.name, deleted: d.deleted, path: `documents/${d.id}`, done: `${d.name} is back in the Files.` })),
            ...entities.map((e) => ({ id: `entity/${e.id}`, kind: 'Entity', key: '', name: e.name, deleted: e.deleted, path: `entities/${e.id}`, done: `${e.name} is back among the entities.` })),
          ]}
          sort={{ columnAccessor: 'deleted', direction: 'desc' }}
          columns={[
            {
              accessor: 'kind',
              title: 'What',
              noWrap: true,
              render: (x) => (
                <Group gap={6} wrap="nowrap">
                  {x.kind === 'Card' ? <IconLayoutBoard size={15} /> : x.kind === 'Entity' ? <IconSchema size={15} /> : <IconFileText size={15} />}
                  <Text size="xs" ff={x.key ? 'monospace' : undefined}>
                    {x.key || x.kind}
                  </Text>
                </Group>
              ),
            },
            { accessor: 'name', title: 'Title or name', render: (x) => <Text size="sm">{x.name}</Text> },
            { accessor: 'deleted', title: 'Deleted', wide: true, noWrap: true, render: (x) => <Text size="xs" c="dimmed">{formatInstant(x.deleted)}</Text> },
            {
              accessor: 'actions',
              title: '',
              sortable: false,
              textAlign: 'right',
              hidden: !writable,
              render: (x) => (
                <Button size="xs" variant="default" leftSection={<IconArrowBackUp size={14} />} disabled={saving} onClick={() => restore(x.path, x.done)}>
                  Bring back
                </Button>
              ),
            },
          ]}
        />
      )}
    </Stack>
  );
}
