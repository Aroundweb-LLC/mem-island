// A project's skills (its skills until ADR-9, MI-114): the steps its owner keeps for a job that
// comes back (a review, a release, adding a technology), which an agent takes when its work fits the
// skill's description, or when someone asks for it. Everyone who sees the project reads them; only
// its owners write them, here (app.skills_guard), and turn one off, which agents then do not see.
// Agents, and the project's editors, propose new skills and versions (app.skill_proposals), which
// its owners accept or reject under Proposed, each with what it changes. A skill carries documents
// of the project's Files, and may start from a template: Mem-Island's (core/skills.mjs) or one
// the user saved from another project (app.skill_templates).
import {
  Badge,
  Box,
  Button,
  Center,
  Alert,
  Code,
  CopyButton,
  Group,
  Loader,
  Modal,
  MultiSelect,
  Paper,
  Select,
  Stack,
  Switch,
  Tabs,
  Text,
  Textarea,
  TextInput,
  Title,
  Typography,
  UnstyledButton,
} from '@mantine/core';
import { IconCheck, IconCopy, IconDownload, IconFileText, IconHistory, IconInbox, IconPlus, IconTemplate, IconTrash, IconUpload, IconX } from '@tabler/icons-react';
import { parseSkillMd } from '../core/skillmd.mjs';
import { useEffect, useState } from 'react';
import { IconSkill } from './icons.js';
import { api, canWrite, downloadSkill, formatInstant, isOwner, message, projectUrl, reloadProject, state, toast } from './legacy.js';
import { markdown } from './markdown.js';
import { Diff } from './MemoryChanges.jsx';
import { go } from './route.js';
import { Signature } from './signature.jsx';
import { useBoardState } from './store.js';
import { PageTitle } from './explain.jsx';
import { Prompt } from './prompt.jsx';

// The jobs of Mem-Island's a skill may extend (SKILL_JOBS in core/board.mjs).
const JOBS = [
  { value: '', label: 'None: taken for its own work' },
  { value: 'review', label: 'Review (review, review_card)' },
  { value: 'card', label: 'Working on a card (next_card, work_on)' },
  { value: 'wrap_up', label: 'Wrapping up a card (wrap_up)' },
  { value: 'release_notes', label: 'Release notes (release_notes)' },
];
const jobLabel = (job) => JOBS.find((j) => j.value === job)?.label.split(' (')[0] ?? job;
/** A skill's prompt: its project's id and its name (in Claude Code the slash command of that name). */
const promptOf = (projectId, name) => `${projectId}-${name}`;
const skillUrl = (projectId, id) => `${projectUrl(projectId)}/skills${id ? `/${encodeURIComponent(id)}` : ''}`;
const proposalsUrl = (projectId) => `${projectUrl(projectId)}/skill-proposals`;
const NAME = /^[a-z0-9][a-z0-9-]{0,39}$/;
const TEMPLATES = '/api/skill-templates';
// A template in the New skill dialog: Mem-Island's by name, the user's own by id.
const templateKey = (t, own) => (own ? `mine:${t.id}` : `builtin:${t.name}`);
const BLANK = { from: '', name: '', description: '', extends: '', body: '', files: [], enabled: true };

/** The project's live documents a skill may carry, by id: each with its folder and name. */
function documentsOf(s) {
  const folders = new Map((s.folders ?? []).map((f) => [f.id, f.name]));
  return new Map(
    (s.documents ?? []).map((d) => {
      const folder = d.folder ? (folders.get(d.folder) ?? '') : '';
      return [d.id, { id: d.id, label: folder ? `${folder}/${d.name}` : d.name }];
    }),
  );
}

/**
 * The documents a skill carries, each a link to it; one no longer there says so, and so does one
 * changed since its owner accepted it (MI-165), which agents still get as it was then.
 */
function SkillFiles({ projectId, files, docs, changed = [] }) {
  if (!files?.length) return null;
  return (
    <Group gap={6} mt="xs">
      <Text size="xs" c="dimmed">
        Carries
      </Text>
      {files.map((id) =>
        docs.has(id) ? (
          <Button
            key={id}
            size="compact-xs"
            variant="light"
            color={changed.includes(id) ? 'yellow' : 'gray'}
            leftSection={<IconFileText size={12} />}
            onClick={() => go(projectId, 'document', id)}
            title={changed.includes(id) ? 'Changed since you accepted it: agents get it as it was then' : undefined}
          >
            {docs.get(id).label}
            {changed.includes(id) ? ' · changed' : ''}
          </Button>
        ) : (
          <Badge key={id} size="sm" variant="outline" color="gray" radius="sm">
            A document no longer here
          </Badge>
        ),
      )}
    </Group>
  );
}

/** A skill's or a template's job, as a badge. */
function JobBadge({ job, prefix = '' }) {
  if (!job) return null;
  return (
    <Badge size="sm" variant="light" color="violet" radius="sm" className="kb-flex-none">
      {prefix}
      {jobLabel(job)}
    </Badge>
  );
}

/** A badge for a skill its owner turned off. */
function OffBadge() {
  return (
    <Badge size="sm" variant="light" color="gray" radius="sm" className="kb-flex-none">
      Off
    </Badge>
  );
}

/** The project's skills, by name, those proposed for its owners, and the templates they start from; an owner adds one. */
export function SkillsView({ tab = 'project' }) {
  const s = useBoardState();
  const p = s.project;
  const [adding, setAdding] = useState(null);
  const [busy, setBusy] = useState(false);
  const [templates, setTemplates] = useState(null);
  const [proposals, setProposals] = useState(null);
  const loadTemplates = async () => {
    try {
      setTemplates(await api('GET', TEMPLATES));
    } catch (err) {
      toast(message(err));
    }
  };
  // Those waiting, always, for the tab's count; with `all`, the decided ones too.
  const loadProposals = async (all = false) => {
    try {
      const { proposals: found } = await api('GET', `${proposalsUrl(state.projectId)}${all ? '?status=all' : ''}`);
      setProposals({ items: found, all });
    } catch (err) {
      toast(message(err));
    }
  };
  useEffect(() => {
    if (tab === 'templates') loadTemplates();
  }, [tab]);
  useEffect(() => {
    setProposals(null);
    if (s.projectId) loadProposals();
  }, [s.projectId, s.skills]);
  if (!p) return null;
  const owner = isOwner();
  const docs = documentsOf(s);
  const waiting = proposals ? proposals.items.filter((x) => x.status === 'proposed').length : 0;

  // From a template, the skill starts off: its owner reads it, makes it the project's, then turns it on.
  const startFrom = (template, own = false) =>
    setAdding(
      template
        ? { from: templateKey(template, own), name: template.name, description: template.description, extends: template.extends, body: template.body, files: [], enabled: false }
        : BLANK,
    );
  const openAdding = () => {
    startFrom(null);
    if (!templates) loadTemplates();
  };
  const pick = (key) => {
    const own = templates?.mine.find((t) => templateKey(t, true) === key);
    const ours = templates?.builtin.find((t) => templateKey(t, false) === key);
    startFrom(own ?? ours ?? null, Boolean(own));
  };
  // A SKILL.md of the Agent Skills format (MI-115): read here, into a new skill its owner checks before it is made.
  const importSkillMd = async (event) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    const read = parseSkillMd(await file.text());
    if (!read) return toast('That is no SKILL.md: it has no frontmatter with its name and description.');
    setAdding({ from: '', name: read.name, description: read.description, extends: '', body: read.body, files: [], enabled: true, imported: read });
  };
  const create = async () => {
    setBusy(true);
    try {
      const { from: _from, imported: _imported, ...fields } = adding;
      const { skill } = await api('POST', skillUrl(p.id), fields);
      setAdding(null);
      await reloadProject();
      go(p.id, 'skill', skill.id);
    } catch (err) {
      toast(message(err));
    } finally {
      setBusy(false);
    }
  };
  const from = templates
    ? [
        { value: '', label: 'A blank skill' },
        { group: 'Mem-Island’s templates', items: templates.builtin.map((t) => ({ value: templateKey(t, false), label: t.name })) },
        ...(templates.mine.length ? [{ group: 'Your templates', items: templates.mine.map((t) => ({ value: templateKey(t, true), label: t.name })) }] : []),
      ]
    : [{ value: '', label: 'A blank skill' }];

  return (
    <Box className="kb-adrs">
      <Box className="kb-intro">
        <Group justify="space-between" align="flex-start" wrap="nowrap">
          <PageTitle
            explain={
              <>
                {p.name}: the steps {owner ? 'you keep' : 'its owners keep'} for the jobs that come back, such as a review, a release or adding a
                technology. Every agent sees each skill’s description, and takes the skill (<Code>get_skill</Code>, or{' '}
                the prompt <Prompt name={promptOf(p.id, '<name>')} />) when its work fits it, or when someone asks for it. One that extends a job of Mem-Island’s, such as
                a review, goes with that job’s steps. Only the project’s owners write them, and turn off one that agents should not see yet; agents propose
                new skills and changes, which wait under Proposed for the owners to accept.
              </>
            }
          >
            Skills
          </PageTitle>
          {owner && (
            <Group gap="xs" wrap="nowrap" className="kb-flex-none">
              <Button size="xs" variant="default" leftSection={<IconUpload size={14} />} onClick={() => document.getElementById('kb-skill-md')?.click()}>
                Import SKILL.md
              </Button>
              <input id="kb-skill-md" type="file" accept=".md,text/markdown" hidden onChange={importSkillMd} />
              <Button size="xs" leftSection={<IconPlus size={14} />} onClick={openAdding}>
                New skill
              </Button>
            </Group>
          )}
        </Group>
      </Box>
      <Tabs value={tab} onChange={(next) => go(p.id, 'skills', next === 'project' ? null : next)} keepMounted={false} mt="sm">
        <Tabs.List>
          <Tabs.Tab value="project" leftSection={<IconSkill size={15} />}>
            This project
          </Tabs.Tab>
          <Tabs.Tab
            value="proposals"
            leftSection={<IconInbox size={15} />}
            rightSection={
              waiting ? (
                <Badge size="xs" variant="filled" circle>
                  {waiting}
                </Badge>
              ) : null
            }
          >
            Proposed
          </Tabs.Tab>
          <Tabs.Tab value="templates" leftSection={<IconTemplate size={15} />}>
            Templates
          </Tabs.Tab>
        </Tabs.List>
      </Tabs>
      {tab === 'templates' ? (
        <TemplatesTab templates={templates} owner={owner} projectName={p.name} onUse={startFrom} onChange={loadTemplates} />
      ) : tab === 'proposals' ? (
        <ProposalsTab proposals={proposals} owner={owner} docs={docs} onChange={loadProposals} />
      ) : s.skills.length ? (
        <Stack gap={6} mt="sm">
          {s.skills.map((b) => (
            <UnstyledButton key={b.id} className="kb-adr-row" onClick={() => go(p.id, 'skill', b.id)}>
              <Group gap="sm" wrap="nowrap">
                <Box className="kb-grow">
                  <Text size="sm" fw={600} className="kb-mono">
                    {b.name}
                  </Text>
                  <Text size="xs" c="dimmed" truncate="end">
                    {[b.description, `changed ${formatInstant(b.updated)}`].filter(Boolean).join(' · ')}
                  </Text>
                </Box>
                {b.enabled === false && <OffBadge />}
                <JobBadge job={b.extends} />
              </Group>
            </UnstyledButton>
          ))}
        </Stack>
      ) : (
        <Text c="dimmed" size="sm" mt="md">
          No skills yet.
          {owner ? ' New skill writes the first, blank or from a template: for example, how this project’s code is reviewed.' : ' The project’s owners write them.'}{' '}
          Agents propose them too, under Proposed. An agent takes one when its work fits the skill’s description, or when you ask it to.
        </Text>
      )}

      <Modal opened={adding !== null} onClose={() => setAdding(null)} title="New skill" centered>
        {adding?.imported ? (
          <Alert color="blue" variant="light" mb="sm" title="From a SKILL.md">
            Its name, its description and its steps come in; its scripts and other files do not
            {adding.imported.dropped.length ? `, nor ${adding.imported.dropped.join(', ')}` : ''}.
            {adding.imported.references.length ? ` It named ${adding.imported.references.length} document(s) beside it: choose the project’s own below.` : ''}{' '}
            Read the steps before you make it: they are what agents will follow.
          </Alert>
        ) : (
          <Select
            label="Start from"
            description="A template’s steps are copied: the skill is then this project’s own."
            data={from}
            value={adding?.from ?? ''}
            onChange={(v) => pick(v ?? '')}
            allowDeselect={false}
            mb="sm"
          />
        )}
        <SkillFields value={adding ?? {}} onChange={setAdding} docs={docs} />
        {adding?.imported && (
          <Textarea
            label="Steps"
            mt="sm"
            autosize
            minRows={6}
            maxRows={16}
            className="kb-skill-body"
            value={adding.body}
            onChange={(e) => {
              const body = e.currentTarget.value;
              setAdding((was) => ({ ...was, body }));
            }}
          />
        )}
        <Switch
          mt="md"
          label="On for agents"
          description={adding?.enabled ? 'Agents can take it once it is made.' : 'Off: agents do not see it until you turn it on.'}
          checked={Boolean(adding?.enabled)}
          onChange={(e) => {
            const enabled = e.currentTarget.checked;
            setAdding((was) => ({ ...was, enabled }));
          }}
        />
        <Group justify="flex-end" mt="md" gap="xs">
          <Button variant="default" size="xs" onClick={() => setAdding(null)}>
            Cancel
          </Button>
          <Button size="xs" disabled={busy || !NAME.test(adding?.name ?? '') || (adding?.description ?? '').length > 200} onClick={create}>
            Create it
          </Button>
        </Group>
      </Modal>
    </Box>
  );
}

/**
 * What was proposed of the project's skills (ADR-9): each new skill or version with who proposed
 * it, why, and what it changes against the skill as it is now; its owners accept or reject it.
 */
function ProposalsTab({ proposals, owner, docs, onChange }) {
  const s = useBoardState();
  const [shown, setShown] = useState(null);
  const [current, setCurrent] = useState(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  if (!proposals) {
    return (
      <Center py={60}>
        <Loader size="sm" />
      </Center>
    );
  }
  const open = async (x) => {
    setShown(x);
    setReason('');
    setCurrent(null);
    if (!x.skill) return;
    try {
      const { skill } = await api('GET', skillUrl(state.projectId, x.skill.id));
      setCurrent(skill);
    } catch (err) {
      if (err.message === 'skill_not_found') setCurrent({ gone: true });
      else toast(message(err));
    }
  };
  const decide = async (accept, anyway = false) => {
    setBusy(true);
    try {
      const { proposal } = await api('POST', `${proposalsUrl(state.projectId)}/${shown.id}/decision`, accept ? { accept, anyway } : { accept, reason });
      toast(accept ? `${proposal.name} is accepted: agents take it now.` : `${proposal.name} is rejected.`);
      setShown(null);
      await reloadProject();
      await onChange(proposals.all);
    } catch (err) {
      toast(message(err));
    } finally {
      setBusy(false);
    }
  };
  const label = (x) => (x.skill ? (x.name === x.skill.name ? `A version of ${x.skill.name}` : `A version of ${x.skill.name}, renamed ${x.name}`) : 'A new skill');
  const STATUS = { proposed: ['Waiting', 'blue'], accepted: ['Accepted', 'green'], rejected: ['Rejected', 'gray'] };
  const filesOf = (ids) => ids.map((id) => docs.get(id)?.label ?? 'a document no longer here').join(', ') || 'none';
  const changes = (x, was) => {
    if (!was || was.gone) return [];
    const out = [];
    if (x.name !== was.name) out.push(['Name', was.name, x.name]);
    if (x.description !== was.description) out.push(['When to take it', was.description || '(none)', x.description || '(none)']);
    if (x.extends !== was.extends) out.push(['Extends', was.extends ? jobLabel(was.extends) : 'none', x.extends ? jobLabel(x.extends) : 'none']);
    if (x.files.join() !== (was.files ?? []).join()) out.push(['Documents', filesOf(was.files ?? []), filesOf(x.files)]);
    return out;
  };
  const by = (x) => (x.signed?.agent ? 'by an agent' : `by ${x.signed?.name || x.signed?.email || 'someone'}`);
  const items = proposals.items;
  return (
    <Box mt="md">
      <Text size="sm" c="dimmed">
        New skills and versions that agents{canWrite() ? ' and the project’s editors' : ''} proposed. A version is whole: accepted, it becomes the skill,
        as {owner ? 'your' : 'its owner’s'} own change; until then no agent gets it.
      </Text>
      {items.length ? (
        <Stack gap={6} mt="sm">
          {items.map((x) => (
            <UnstyledButton key={x.id} className="kb-adr-row" onClick={() => open(x)}>
              <Group gap="sm" wrap="nowrap">
                <Box className="kb-grow">
                  <Text size="sm" fw={600} className="kb-mono">
                    {x.name}
                  </Text>
                  <Text size="xs" c="dimmed" truncate="end">
                    {[label(x), `${by(x)} ${formatInstant(x.created)}`, x.note].filter(Boolean).join(' · ')}
                  </Text>
                </Box>
                {x.behind && x.status === 'proposed' && (
                  <Badge size="sm" variant="light" color="orange" radius="sm" className="kb-flex-none">
                    Skill changed since
                  </Badge>
                )}
                <Badge size="sm" variant="light" color={STATUS[x.status][1]} radius="sm" className="kb-flex-none">
                  {STATUS[x.status][0]}
                </Badge>
              </Group>
            </UnstyledButton>
          ))}
        </Stack>
      ) : (
        <Text c="dimmed" size="sm" mt="md">
          Nothing {proposals.all ? 'was ever proposed' : 'waits'}. An agent proposes a skill with <Code>create_skill</Code>, and a change with{' '}
          <Code>update_skill</Code>.
        </Text>
      )}
      <Button size="compact-xs" variant="subtle" color="gray" mt="sm" onClick={() => onChange(!proposals.all)}>
        {proposals.all ? 'Only those waiting' : 'The decided ones too'}
      </Button>

      <Modal opened={shown !== null} onClose={() => setShown(null)} title={shown ? `${label(shown)}: ${shown.name}` : ''} size="xl">
        {shown && (
          <Stack gap="sm">
            <Group gap="xs">
              <Signature signed={shown.signed} label="Proposed" />
              <Badge size="sm" variant="light" color={STATUS[shown.status][1]} radius="sm">
                {STATUS[shown.status][0]}
              </Badge>
              {shown.decidedSigned && <Signature signed={shown.decidedSigned} label={shown.status === 'accepted' ? 'Accepted' : 'Rejected'} />}
            </Group>
            {shown.note && (
              <Paper withBorder p="sm">
                <Text size="xs" c="dimmed">
                  Why, as the proposal says
                </Text>
                <Text size="sm">{shown.note}</Text>
              </Paper>
            )}
            {shown.reason && (
              <Text size="sm">
                <Text span fw={600}>
                  Why it was rejected:
                </Text>{' '}
                {shown.reason}
              </Text>
            )}
            {shown.behind && shown.status === 'proposed' && (
              <Text size="sm" c="orange">
                The skill changed since this was proposed: what follows is against the skill as it is now, so accepting it may undo a later change.
              </Text>
            )}
            {!shown.skill || current?.gone ? (
              <>
                {current?.gone && (
                  <Text size="sm" c="dimmed">
                    The skill it changes is no longer here.
                  </Text>
                )}
                {shown.description && <Text size="sm">When to take it: {shown.description}</Text>}
                <JobBadge job={shown.extends} prefix="Extends: " />
                <SkillFiles projectId={s.projectId} files={shown.files} docs={docs} />
                <Typography className="kb-doc-body kb-skill-steps">
                  {/* markdown() escapes the text first and allows only a small, safe subset. */}
                  <div dangerouslySetInnerHTML={{ __html: markdown(shown.body || '_No steps._', { headingOffset: 1 }) }} />
                </Typography>
              </>
            ) : current ? (
              <>
                {changes(shown, current).map(([field, was, became]) => (
                  <Text key={field} size="sm">
                    <Text span fw={600}>
                      {field}:
                    </Text>{' '}
                    <Text span td="line-through" c="dimmed">
                      {was}
                    </Text>{' '}
                    → {became}
                  </Text>
                ))}
                {shown.body === current.body ? (
                  <Text size="sm" c="dimmed">
                    The steps stay as they are.
                  </Text>
                ) : (
                  <Diff was={current.body} became={shown.body} />
                )}
              </>
            ) : (
              <Loader size="xs" />
            )}
            {owner && shown.status === 'proposed' && (
              <Paper withBorder p="sm">
                <Textarea
                  label="Why you reject it (optional)"
                  description="The agent that proposed it reads it."
                  autosize
                  minRows={2}
                  value={reason}
                  onChange={(e) => setReason(e.currentTarget.value)}
                />
                <Group justify="flex-end" mt="sm" gap="xs">
                  <Button size="xs" variant="default" leftSection={<IconX size={14} />} disabled={busy} onClick={() => decide(false)}>
                    Reject
                  </Button>
                  <Button size="xs" leftSection={<IconCheck size={14} />} disabled={busy || (shown.skill && !current)} onClick={() => decide(true, shown.behind)}>
                    {shown.behind ? 'Accept it all the same' : 'Accept'}
                  </Button>
                </Group>
              </Paper>
            )}
          </Stack>
        )}
      </Modal>
    </Box>
  );
}

/** Mem-Island's templates and the user's own: a project's owner starts a skill from one. */
function TemplatesTab({ templates, owner, projectName, onUse, onChange }) {
  const [shown, setShown] = useState(null);
  const [deleting, setDeleting] = useState(false);
  if (!templates) {
    return (
      <Center py={60}>
        <Loader size="sm" />
      </Center>
    );
  }
  const remove = async () => {
    try {
      await api('DELETE', `${TEMPLATES}/${shown.template.id}`);
      toast(`Your template ${shown.template.name} is deleted.`);
      setDeleting(false);
      setShown(null);
      await onChange();
    } catch (err) {
      toast(message(err));
    }
  };
  const list = (items, own) => (
    <Stack gap={6} mt={6}>
      {items.map((t) => (
        <UnstyledButton key={templateKey(t, own)} className="kb-adr-row" onClick={() => setShown({ template: t, own })}>
          <Group gap="sm" wrap="nowrap">
            <Box className="kb-grow">
              <Text size="sm" fw={600} className="kb-mono">
                {t.name}
              </Text>
              {t.description && (
                <Text size="xs" c="dimmed" truncate="end">
                  {t.description}
                </Text>
              )}
            </Box>
            <JobBadge job={t.extends} />
          </Group>
        </UnstyledButton>
      ))}
    </Stack>
  );
  const t = shown?.template;
  return (
    <Box mt="md">
      <Text size="sm" c="dimmed">
        A skill may start from one of these: its steps are copied, and the copy is the project’s own, off until its owner turns it on. A change to a
        template leaves the copies as they are.
      </Text>
      <Text size="sm" fw={600} mt="md">
        Mem-Island’s
      </Text>
      {list(templates.builtin, false)}
      <Text size="sm" fw={600} mt="lg">
        Yours
      </Text>
      {templates.mine.length ? (
        list(templates.mine, true)
      ) : (
        <Text size="sm" c="dimmed" mt={4}>
          None yet. Save as template, on a skill of any project, keeps one here for your other projects.
        </Text>
      )}

      <Modal opened={shown !== null} onClose={() => setShown(null)} title={t?.name ?? ''} size="lg">
        {t && (
          <>
            {t.description && (
              <Text size="sm" c="dimmed">
                {t.description}
              </Text>
            )}
            <Group gap="xs" mt="xs">
              <JobBadge job={t.extends} prefix="Extends: " />
              <Badge size="sm" variant="light" color="gray" radius="sm">
                {shown.own ? 'Your template' : 'Mem-Island’s template'}
              </Badge>
            </Group>
            <Typography className="kb-doc-body kb-skill-steps" mt="md">
              {/* markdown() escapes the text first and allows only a small, safe subset. */}
              <div dangerouslySetInnerHTML={{ __html: markdown(t.body || '_No steps._', { headingOffset: 1 }) }} />
            </Typography>
            <Group justify="flex-end" mt="md" gap="xs">
              {shown.own &&
                (deleting ? (
                  <>
                    <Text size="sm">Delete your template? The skills made from it stay.</Text>
                    <Button variant="default" size="xs" onClick={() => setDeleting(false)}>
                      Keep it
                    </Button>
                    <Button size="xs" color="red" onClick={remove}>
                      Delete
                    </Button>
                  </>
                ) : (
                  <Button size="xs" variant="subtle" color="red" leftSection={<IconTrash size={14} />} onClick={() => setDeleting(true)}>
                    Delete
                  </Button>
                ))}
              {owner && !deleting && (
                <Button
                  size="xs"
                  leftSection={<IconPlus size={14} />}
                  onClick={() => {
                    onUse(t, shown.own);
                    setShown(null);
                  }}
                >
                  Add to {projectName}
                </Button>
              )}
            </Group>
          </>
        )}
      </Modal>
    </Box>
  );
}

/** A skill's name, when to take it, the job it extends, and the documents it carries. */
function SkillFields({ value, onChange, docs }) {
  const set = (field) => (v) => onChange({ ...value, [field]: v });
  const choices = [...(docs?.values() ?? [])].map((d) => ({ value: d.id, label: d.label })).sort((a, b) => a.label.localeCompare(b.label));
  return (
    <Stack gap="sm">
      <TextInput
        label="Name"
        description="Lower case letters, digits and dashes: it is also its prompt’s name."
        data-autofocus
        value={value.name ?? ''}
        onChange={(e) => set('name')(e.currentTarget.value.toLowerCase())}
        error={value.name && !NAME.test(value.name) ? 'Up to 40 lower case letters, digits and dashes, starting with a letter or digit.' : null}
      />
      <TextInput
        label="When to take it"
        description="One line: the work an agent takes it for. Every agent sees it, and takes the skill when its work fits."
        value={value.description ?? ''}
        onChange={(e) => set('description')(e.currentTarget.value)}
        error={(value.description ?? '').length > 200 ? `Up to 200 characters: this is ${(value.description ?? '').length}.` : null}
      />
      <Select
        label="Extends"
        description="A job of Mem-Island’s it goes with, if any: its steps win where they differ."
        data={JOBS}
        value={value.extends ?? ''}
        onChange={(v) => set('extends')(v ?? '')}
        allowDeselect={false}
      />
      {docs && (
        <MultiSelect
          label="Documents it carries"
          description="Of the project’s Files: an agent reads them when the steps need them. Up to 20."
          data={choices}
          value={value.files ?? []}
          onChange={set('files')}
          maxValues={20}
          searchable
          clearable
          nothingFoundMessage="No such document"
        />
      )}
    </Stack>
  );
}

/** One skill: its steps and documents, read by everyone, written by an owner; and its versions. */
export function SkillView({ id }) {
  const s = useBoardState();
  const p = s.project;
  const meta = s.skills.find((b) => b.id === id) ?? null;
  const [skill, setSkill] = useState(null);
  const [missing, setMissing] = useState(false);
  const [editing, setEditing] = useState(null);
  const [versions, setVersions] = useState(null);
  const [shown, setShown] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [replacing, setReplacing] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      const { skill: found } = await api('GET', skillUrl(state.projectId, id));
      setSkill(found);
      setMissing(false);
    } catch (err) {
      if (err.message === 'skill_not_found') setMissing(true);
      else toast(message(err));
    }
  };
  useEffect(() => {
    setSkill(null);
    setVersions(null);
    load();
  }, [id, s.projectId]);
  // Changed elsewhere (another window): read it again, unless it is being edited here.
  useEffect(() => {
    if (skill && !editing && meta && meta.updated !== skill.updated) load();
  }, [meta]);

  if (missing) {
    return (
      <Center py={80}>
        <Text c="dimmed">That skill is no longer here.</Text>
      </Center>
    );
  }
  if (!skill || !p) {
    return (
      <Center py={80}>
        <Loader size="sm" />
      </Center>
    );
  }
  const owner = isOwner();
  const ask = `Take the skill ${skill.name}`;

  const save = async () => {
    setBusy(true);
    try {
      const { skill: saved } = await api('PATCH', skillUrl(p.id, skill.id), { ...editing, base: skill.updated });
      setSkill(saved);
      setEditing(null);
      setVersions(null);
      await reloadProject();
      toast('Skill saved.');
    } catch (err) {
      toast(err.message === 'skill_changed' ? 'It changed meanwhile: read it again before you save.' : message(err));
    } finally {
      setBusy(false);
    }
  };
  // Its documents as they are now become the skill's (MI-165): a change of nothing else, by its owner.
  const acceptFiles = async () => {
    setBusy(true);
    try {
      const { skill: saved } = await api('PATCH', skillUrl(p.id, skill.id), { base: skill.updated });
      setSkill(saved);
      setVersions(null);
      await reloadProject();
      toast('Its documents are accepted as they are now.');
    } catch (err) {
      toast(err.message === 'skill_changed' ? 'It changed meanwhile: read it again.' : message(err));
    } finally {
      setBusy(false);
    }
  };
  // On, agents see it and take it when their work fits; off, it stays here for its owners alone.
  const turn = async (enabled) => {
    setBusy(true);
    try {
      const { skill: saved } = await api('PATCH', skillUrl(p.id, skill.id), { enabled, base: skill.updated });
      setSkill(saved);
      setVersions(null);
      await reloadProject();
      toast(enabled ? `${saved.name} is on: agents can take it.` : `${saved.name} is off: agents no longer see it.`);
    } catch (err) {
      toast(message(err));
    } finally {
      setBusy(false);
    }
  };
  // A copy of it among the user's templates, for their other projects; one of the same name is replaced on their word.
  const template = { name: skill.name, description: skill.description, extends: skill.extends, body: skill.body };
  const saveTemplate = async () => {
    try {
      await api('POST', TEMPLATES, template);
      toast(`${skill.name} is saved among your templates.`);
    } catch (err) {
      if (err.message !== 'template_name_taken') return toast(message(err));
      try {
        const { mine } = await api('GET', TEMPLATES);
        setReplacing(mine.find((t) => t.name === skill.name) ?? null);
      } catch (again) {
        toast(message(again));
      }
    }
  };
  const replaceTemplate = async () => {
    try {
      await api('PATCH', `${TEMPLATES}/${replacing.id}`, template);
      setReplacing(null);
      toast(`Your template ${skill.name} is replaced.`);
    } catch (err) {
      toast(message(err));
    }
  };
  const remove = async () => {
    try {
      await api('DELETE', skillUrl(p.id, skill.id));
      setDeleting(false);
      toast(`${skill.name} deleted.`);
      await reloadProject();
      go(p.id, 'skills');
    } catch (err) {
      toast(message(err));
    }
  };
  const history = async () => {
    try {
      const { versions: found } = await api('GET', `${skillUrl(p.id, skill.id)}/history`);
      setVersions(found);
    } catch (err) {
      toast(message(err));
    }
  };

  return (
    <Box className="kb-adr">
      <Group gap="xs" mb={4}>
        <Button size="compact-xs" variant="subtle" color="gray" onClick={() => go(p.id, 'skills')}>
          ← Skills
        </Button>
      </Group>
      <Group justify="space-between" align="flex-start" wrap="nowrap">
        <Box className="kb-grow">
          <Title order={1} className="kb-title kb-mono">
            {skill.name}
          </Title>
          {skill.description && (
            <Text c="dimmed" size="sm">
              {skill.description}
            </Text>
          )}
        </Box>
        <Group gap="xs" wrap="nowrap" className="kb-flex-none">
          <Signature signed={skill.signed} label="Last change" />
          {!editing && (
            <Button size="xs" variant="subtle" color="gray" leftSection={<IconTemplate size={14} />} onClick={saveTemplate}>
              Save as template
            </Button>
          )}
          {!editing && (
            <Button size="xs" variant="subtle" color="gray" leftSection={<IconDownload size={14} />} onClick={() => downloadSkill(p.id, skill).catch((err) => toast(message(err)))}>
              SKILL.md
            </Button>
          )}
          {owner && !editing && (
            <>
              <Button
                size="xs"
                variant="default"
                onClick={() => setEditing({ name: skill.name, description: skill.description, extends: skill.extends, body: skill.body, files: skill.files ?? [] })}
              >
                Edit
              </Button>
              <Button size="xs" variant="subtle" color="red" leftSection={<IconTrash size={14} />} onClick={() => setDeleting(true)}>
                Delete
              </Button>
            </>
          )}
        </Group>
      </Group>
      <Group gap="xs" mt="xs">
        {owner ? (
          <Switch
            size="sm"
            label={skill.enabled ? 'On for agents' : 'Off: agents do not see it'}
            checked={skill.enabled}
            disabled={busy || Boolean(editing)}
            onChange={(e) => turn(e.currentTarget.checked)}
          />
        ) : (
          !skill.enabled && <OffBadge />
        )}
        <JobBadge job={skill.extends} prefix="Extends: " />
        <Prompt name={promptOf(p.id, skill.name)} />
        <CopyButton value={ask}>
          {({ copied, copy }) => (
            <Button size="compact-xs" variant="subtle" color={copied ? 'green' : 'gray'} leftSection={<IconCopy size={12} />} onClick={copy} title={`“${ask}”, for any agent`}>
              {copied ? 'Copied' : 'Copy the request'}
            </Button>
          )}
        </CopyButton>
      </Group>
      {!editing && <SkillFiles projectId={p.id} files={skill.files} docs={documentsOf(s)} changed={skill.changedFiles ?? []} />}
      {!editing && skill.changedFiles?.length > 0 && (
        <Alert mt="sm" color="yellow" title={skill.changedFiles.length === 1 ? 'A document it carries changed' : `${skill.changedFiles.length} documents it carries changed`}>
          <Text size="sm">
            Agents get each as it was when {owner ? 'you' : 'its owner'} last saved the skill: a change by anyone who writes Files is not the skill’s until {owner ? 'you accept' : 'its owner accepts'} it.
            {owner ? ' Read them, then accept them as they are now. Saving the skill, or turning it on or off, accepts them too.' : ''}
          </Text>
          {owner && (
            <Button size="xs" mt="xs" variant="default" loading={busy} onClick={acceptFiles}>
              Accept them as they are now
            </Button>
          )}
        </Alert>
      )}

      {editing ? (
        <Paper withBorder p="md" mt="md">
          <SkillFields value={editing} onChange={setEditing} docs={documentsOf(s)} />
          <Textarea
            label="Steps"
            description="In Markdown: what the agent reads before it starts, what it does, what it must not do, and what it reports."
            mt="sm"
            autosize
            minRows={14}
            className="kb-skill-body"
            value={editing.body}
            onChange={(e) => {
              const body = e.currentTarget.value;
              setEditing((was) => ({ ...was, body }));
            }}
          />
          <Group justify="flex-end" mt="md" gap="xs">
            <Button variant="default" size="xs" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button size="xs" disabled={busy || !NAME.test(editing.name ?? '')} onClick={save}>
              Save
            </Button>
          </Group>
        </Paper>
      ) : skill.body ? (
        <Typography className="kb-doc-body kb-skill-steps" mt="md">
          {/* markdown() escapes the text first and allows only a small, safe subset. */}
          <div dangerouslySetInnerHTML={{ __html: markdown(skill.body, { headingOffset: 1 }) }} />
        </Typography>
      ) : (
        <Text c="dimmed" size="sm" mt="md">
          No steps yet.{owner ? ' Edit writes them.' : ''}
        </Text>
      )}

      <Box mt="xl">
        {versions === null ? (
          <Button size="compact-xs" variant="subtle" color="gray" leftSection={<IconHistory size={13} />} onClick={history}>
            Versions
          </Button>
        ) : (
          <Stack gap={4}>
            <Text size="sm" fw={600}>
              Versions
            </Text>
            {versions.map((v) => (
              <UnstyledButton key={v.id} className="kb-adr-row" onClick={() => setShown(v)}>
                <Text size="xs">
                  {formatInstant(v.at)}
                  <Text span c="dimmed" size="xs">
                    {` · ${v.by || 'someone'}${v.deleted ? ' · deleted' : v.enabled === false ? ' · off' : ''} · ${v.name}`}
                  </Text>
                </Text>
              </UnstyledButton>
            ))}
          </Stack>
        )}
      </Box>

      <Modal opened={shown !== null} onClose={() => setShown(null)} title={shown ? `${shown.name}, ${formatInstant(shown.at)}` : ''} size="lg">
        {shown && (
          <Typography className="kb-doc-body">
            <div dangerouslySetInnerHTML={{ __html: markdown(shown.body || '_No steps._', { headingOffset: 1 }) }} />
          </Typography>
        )}
      </Modal>
      <Modal opened={replacing !== null} onClose={() => setReplacing(null)} title={`Replace your template ${skill.name}?`} centered>
        <Text size="sm">Your template of that name takes this skill’s steps. The skills made from it stay as they are.</Text>
        <Group justify="flex-end" mt="md" gap="xs">
          <Button variant="default" size="xs" onClick={() => setReplacing(null)}>
            Cancel
          </Button>
          <Button size="xs" onClick={replaceTemplate}>
            Replace it
          </Button>
        </Group>
      </Modal>
      <Modal opened={deleting} onClose={() => setDeleting(false)} title={`Delete ${skill.name}?`} centered>
        <Text size="sm">Agents can no longer take it. Its versions are kept.</Text>
        <Group justify="flex-end" mt="md" gap="xs">
          <Button variant="default" size="xs" onClick={() => setDeleting(false)}>
            Cancel
          </Button>
          <Button size="xs" color="red" onClick={remove}>
            Delete
          </Button>
        </Group>
      </Modal>
    </Box>
  );
}
