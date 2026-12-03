import { ActionIcon, Avatar, Badge, Box, Divider, FileButton, Group, Indicator, NavLink, ScrollArea, Select, Stack, Tabs, Text, Tooltip, UnstyledButton } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconBuildingCommunity, IconChartDots3, IconFiles, IconLayoutBoard, IconLayoutDashboard, IconMenu2, IconPlus, IconSchema, IconSettings, IconUpload } from '@tabler/icons-react';
import { useId, useState } from 'react';
import { uploadDocuments } from './documents.js';
import { FilesList, NewFolderButton, FILES_TAKE } from './Folders.jsx';
import { inboxCount } from './DashboardView.jsx';
import { IconAgentSession, IconDecision, IconMemory, IconSkill, IconReviewFinding, IconVault } from './icons.js';
import { canWrite, cloud, openProject } from './legacy.js';
import { consolePart } from './parts.js';
import { go } from './route.js';
import { useBoardState } from './store.js';

function projectLabel(p) {
  const open = Object.entries(p.counts).reduce((n, [status, count]) => (status === 'done' ? n : n + count), 0);
  return `${p.name} (${open})${p.problems ? ' · needs attention' : ''}`;
}

const initials = (name) =>
  (name ?? '')
    .split(/[\s@._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('') || '?';

/**
 * Which of the sidebar's tabs shows (MI-94): Menu on a fresh load, Files at a document's address,
 * however it was opened (the tree, the search, a link, the Memory page); any other page leaves the
 * tab where the user put it. The App keeps it, not the sidebar: a phone's drawer draws the sidebar
 * anew each time it opens. Nothing of it is kept in the browser.
 */
export function useSidebarTab(route) {
  const doc = route.view === 'document' ? route.id : null;
  const [tab, setTab] = useState(doc ? 'files' : 'menu');
  const [seen, setSeen] = useState(doc);
  if (doc !== seen) {
    setSeen(doc);
    if (doc) setTab('files');
  }
  return [tab, setTab];
}

/** A group of the menu's pages under its heading. */
function NavGroup({ title, children }) {
  const id = useId();
  return (
    <Box role="group" aria-labelledby={id} className="kb-nav-group">
      <Text id={id} size="xs" fw={700} c="dimmed" tt="uppercase" className="kb-nav-title">
        {title}
      </Text>
      <Stack gap={2} className="kb-nav">
        {children}
      </Stack>
    </Box>
  );
}

/**
 * The sidebar: the project and New project, then two tabs (MI-94). Menu: the Dashboard (how work moves
 * through the project, and what waits on the user; its count is of every project) and the Agents at work
 * in them, then the project's pages in two groups, Knowledge (what an agent knows: its Memory, its
 * Entities, the concepts it is about, its Decisions, and on a wide screen the Map of both, its icon in
 * the Map's own colour, MI-177) and Work (what it does with it: Tasks, the board
 * and its calendar, Skills and Code reviews). Files: the documents' tree, with the whole height; while
 * it shows, the Menu tab carries the Dashboard's count. At the foot the account, the project's settings
 * and its vault. `tab` and `onTab` are `useSidebarTab`'s; `onNavigate` closes it on a phone.
 *
 * A badge says one of two things, never a third (the owner, MI-104): what waits on the user there, in
 * the primary colour (the Dashboard, Code reviews), or how many the set holds, in grey
 * (Tasks). What changed since the user looked is neither: the Dashboard and a page's Changes say it.
 * Not every page that has something waiting shows it: Decisions does not (the owner, MI-106); the
 * Dashboard's queue holds all of it.
 */
export function Sidebar({ route, tab = 'menu', onTab = () => {}, onNavigate = () => {}, onNewDocument, onNewProject, tools = null }) {
  const state = useBoardState();
  const id = state.projectId;
  // The Map is a wide screen's (MI-177): a phone has none, and its address shows Decisions there.
  const phone = useMediaQuery('(max-width: 48em)', false, { getInitialValueInEffect: false });
  const nav = (view, docId) => {
    go(id, view, docId);
    onNavigate();
  };
  const open = state.cards.filter((c) => c.status !== 'done').length;
  // Review findings waiting for the owner's triage.
  const untriaged = state.reviews.reduce((n, r) => n + r.counts.untriaged, 0);
  // Files waiting unencrypted for the vault are pointed out until they are in it.
  const waiting = state.files.length;
  const inbox = inboxCount(state.inbox);
  const documents = state.documents.length;

  // Dashboard and Agents are of every project: they show with no project too.
  const home = (
    <Stack gap={2} className="kb-nav kb-nav-home">
      <NavLink
        label="Dashboard"
        leftSection={<IconLayoutDashboard size={18} />}
        rightSection={
          inbox > 0 && (
            <Tooltip label={`${inbox} waiting on you, in every project`}>
              <Badge size="xs" variant="light" color="primary" radius="sm">
                {inbox}
              </Badge>
            </Tooltip>
          )
        }
        active={route.view === 'dashboard'}
        onClick={() => nav('dashboard')}
      />
      <NavLink label="Agents" leftSection={<IconAgentSession size={18} />} active={route.view === 'agents'} onClick={() => nav('agents')} />
    </Stack>
  );

  return (
    <Stack className="kb-sidebar-inner" gap={0}>
      <Group className="kb-sidebar-project" gap={6} wrap="nowrap">
        {state.projects.length > 0 ? (
          <Select
            aria-label="Project"
            size="sm"
            className="kb-project"
            data={state.projects.map((p) => ({ value: p.id, label: projectLabel(p) }))}
            value={id}
            onChange={(next) => {
              if (next && next !== id) {
                openProject(next);
                onNavigate();
              }
            }}
            allowDeselect={false}
            checkIconPosition="right"
          />
        ) : (
          <Text size="sm" c="dimmed" className="kb-project">
            No projects yet
          </Text>
        )}
        <Tooltip label="New project">
          <ActionIcon variant="default" size={36} aria-label="New project" onClick={onNewProject}>
            <IconPlus size={18} />
          </ActionIcon>
        </Tooltip>
      </Group>
      {state.project ? (
        <Tabs value={tab} onChange={onTab} keepMounted={false} className="kb-side-tabs">
          <Tabs.List grow aria-label="Sidebar">
            <Tabs.Tab
              value="menu"
              leftSection={<IconMenu2 size={15} />}
              // What waits on the user stays in sight while the menu does not.
              rightSection={
                tab === 'files' &&
                inbox > 0 && (
                  <Badge size="xs" variant="light" color="primary" radius="sm" title={`${inbox} waiting on you, in every project`}>
                    {inbox}
                  </Badge>
                )
              }
            >
              Menu
            </Tabs.Tab>
            <Tabs.Tab value="files" leftSection={<IconFiles size={15} />}>
              Files
            </Tabs.Tab>
          </Tabs.List>
          <Tabs.Panel value="menu" className="kb-side-panel">
            <ScrollArea className="kb-menu" type="auto">
              {home}
              <NavGroup title="Knowledge">
                <NavLink label="Memory" leftSection={<IconMemory size={18} />} active={route.view === 'memory'} onClick={() => nav('memory')} />
                <NavLink
                  label="Entities"
                  leftSection={<IconSchema size={18} />}
                  active={route.view === 'entities' || route.view === 'entity'}
                  onClick={() => nav('entities')}
                />
                <NavLink
                  label="Decisions"
                  leftSection={<IconDecision size={18} />}
                  active={route.view === 'adrs' || route.view === 'adr' || (phone && route.view === 'map')}
                  onClick={() => nav('adrs')}
                />
                {!phone && (
                  <NavLink
                    label="Map"
                    className="kb-nav-map"
                    leftSection={<IconChartDots3 size={18} className="kb-map-icon" />}
                    active={route.view === 'map'}
                    onClick={() => nav('map')}
                  />
                )}
              </NavGroup>
              <NavGroup title="Work">
                <NavLink
                  label="Tasks"
                  leftSection={<IconLayoutBoard size={18} />}
                  rightSection={
                    open > 0 && (
                      <Badge size="xs" variant="light" color="gray" radius="sm">
                        {open}
                      </Badge>
                    )
                  }
                  active={route.view === 'tasks' || route.view === 'schedule'}
                  onClick={() => nav('tasks')}
                />
                <NavLink
                  label="Skills"
                  leftSection={<IconSkill size={18} />}
                  active={route.view === 'skills' || route.view === 'skill'}
                  onClick={() => nav('skills')}
                />
                <NavLink
                  label="Code reviews"
                  leftSection={<IconReviewFinding size={18} />}
                  rightSection={
                    untriaged > 0 && (
                      <Tooltip label={`${untriaged} finding${untriaged === 1 ? '' : 's'} to triage`}>
                        <Badge size="xs" variant="light" color="primary" radius="sm">
                          {untriaged}
                        </Badge>
                      </Tooltip>
                    )
                  }
                  active={route.view === 'reviews' || route.view === 'review'}
                  onClick={() => nav('reviews')}
                />
              </NavGroup>
            </ScrollArea>
          </Tabs.Panel>
          <Tabs.Panel value="files" className="kb-side-panel">
            <Group className="kb-files-bar" justify="space-between" wrap="nowrap">
              <Text size="xs" c="dimmed" truncate="end">
                {/* With none, the tree says so itself. */}
                {documents === 0 ? '' : documents === 1 ? '1 document' : `${documents} documents`}
              </Text>
              {canWrite() && (
                <Group gap={2} wrap="nowrap">
                  <Tooltip label="New document">
                    <ActionIcon size="sm" variant="subtle" color="gray" aria-label="New document" onClick={() => onNewDocument(null)}>
                      <IconPlus size={14} />
                    </ActionIcon>
                  </Tooltip>
                  <NewFolderButton />
                  <FileButton onChange={(files) => files?.length && uploadDocuments(files)} accept=".md,.markdown,.txt,text/markdown,text/plain" multiple>
                    {(props) => (
                      <Tooltip label={`Upload files: ${FILES_TAKE}`}>
                        <ActionIcon {...props} size="sm" variant="subtle" color="gray" aria-label="Upload Markdown files">
                          <IconUpload size={14} />
                        </ActionIcon>
                      </Tooltip>
                    )}
                  </FileButton>
                </Group>
              )}
            </Group>
            <ScrollArea className="kb-docs" type="auto" offsetScrollbars>
              <FilesList route={route} nav={nav} onNewDocument={onNewDocument} />
            </ScrollArea>
          </Tabs.Panel>
        </Tabs>
      ) : (
        <>
          {home}
          <Box className="kb-spacer" />
        </>
      )}
      {tools && (
        <>
          <Divider />
          {tools}
        </>
      )}
      <Divider />
      <Group className="kb-sidebar-foot" gap={4} wrap="nowrap">
        <UnstyledButton className="kb-user" onClick={() => nav('account')} aria-label="Account" data-active={route.view === 'account' || undefined}>
          <Group gap={8} wrap="nowrap">
            <Avatar size={28} radius="xl" color="primary" variant="light">
              {initials(state.account)}
            </Avatar>
            <Text size="sm" truncate="end" className="kb-user-name">
              {state.account}
            </Text>
          </Group>
        </UnstyledButton>
        {cloud.session?.user?.isAdmin && consolePart() && (
          <Tooltip label="Console">
            <ActionIcon
              variant={route.view === 'console' ? 'light' : 'subtle'}
              color={route.view === 'console' ? 'primary' : 'gray'}
              size="lg"
              aria-label="Console"
              onClick={() => nav('console')}
            >
              <IconBuildingCommunity size={19} />
            </ActionIcon>
          </Tooltip>
        )}
        {id && (
          <>
            <Tooltip label="Project settings">
              <ActionIcon
                variant={route.view === 'settings' ? 'light' : 'subtle'}
                color={route.view === 'settings' ? 'primary' : 'gray'}
                size="lg"
                aria-label="Project settings"
                onClick={() => nav('settings')}
              >
                <IconSettings size={19} />
              </ActionIcon>
            </Tooltip>
            <Tooltip label={waiting ? `Vault · ${waiting} waiting` : 'Vault'}>
              <Indicator disabled={!waiting} color="primary" size={8} offset={6}>
                <ActionIcon
                  variant={route.view === 'vault' ? 'light' : 'subtle'}
                  color={waiting || route.view === 'vault' ? 'primary' : 'gray'}
                  size="lg"
                  aria-label={waiting ? `Vault, ${waiting} files waiting` : 'Vault'}
                  onClick={() => nav('vault')}
                >
                  <IconVault size={19} />
                </ActionIcon>
              </Indicator>
            </Tooltip>
          </>
        )}
      </Group>
    </Stack>
  );
}
