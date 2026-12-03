import { ActionIcon, Alert, Box, Burger, Button, Center, Drawer, Group, Loader, UnstyledButton, useComputedColorScheme, useMantineColorScheme } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconMoon, IconNotes, IconSun } from '@tabler/icons-react';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { AccountView } from './AccountView.jsx';
import { AgentsGuide, openAgentsGuide } from './AgentsGuide.jsx';
import { AuthView } from './AuthView.jsx';
import { CardModal } from './CardModal.jsx';
import { DashboardView } from './DashboardView.jsx';
import { NewDocumentModal } from './NewDocument.jsx';
import { NewProjectModal, useNewProject } from './NewProject.jsx';
import { NewVersion, Recover } from './Recover.jsx';
import { go, useRoute } from './route.js';
import { Search, SearchButton } from './Search.jsx';
import { SettingsView } from './SettingsView.jsx';
import { Sidebar, useSidebarTab } from './Sidebar.jsx';
import { cloud, syncCard } from './legacy.js';
import { consolePart, planPart } from './parts.js';
import { PushNotice } from './PushNotice.jsx';
import { useBoardState } from './store.js';
import { revealActiveTabs } from './tabs.js';
import { TasksView } from './TasksView.jsx';
import { VaultView } from './VaultView.jsx';
import { followVersion } from './version.js';
import { WaitingOnDialog } from './WaitingOn.jsx';

// The editors (documents, decisions) are the heaviest views: they load when
// first opened.
const AgentsView = lazy(() => import('./AgentsView.jsx').then((m) => ({ default: m.AgentsView })));
const MemoryView = lazy(() => import('./MemoryView.jsx').then((m) => ({ default: m.MemoryView })));
const DocumentView = lazy(() => import('./DocumentView.jsx').then((m) => ({ default: m.DocumentView })));
const EntitiesView = lazy(() => import('./EntitiesView.jsx').then((m) => ({ default: m.EntitiesView })));
const EntityView = lazy(() => import('./EntityView.jsx').then((m) => ({ default: m.EntityView })));
const AdrsView = lazy(() => import('./AdrsView.jsx').then((m) => ({ default: m.AdrsView })));
const AdrView = lazy(() => import('./AdrsView.jsx').then((m) => ({ default: m.AdrView })));
const MapView = lazy(() => import('./MapView.jsx').then((m) => ({ default: m.MapView })));
const ReviewsView = lazy(() => import('./ReviewsView.jsx').then((m) => ({ default: m.ReviewsView })));
const ReviewView = lazy(() => import('./ReviewsView.jsx').then((m) => ({ default: m.ReviewView })));
const SkillsView = lazy(() => import('./SkillsView.jsx').then((m) => ({ default: m.SkillsView })));
const SkillView = lazy(() => import('./SkillsView.jsx').then((m) => ({ default: m.SkillView })));
const ProjectsView = lazy(() => import('./ProjectsView.jsx').then((m) => ({ default: m.ProjectsView })));
const waiting = (
  <Center py={80}>
    <Loader size="sm" />
  </Center>
);

export function App() {
  const state = useBoardState();
  const address = useRoute();
  // A card's address shows the card over the view it was opened from, or over the tasks (MI-45).
  const beneath = useRef({ view: 'tasks' });
  if (address.view !== 'card') beneath.current = address;
  const route = address.view === 'card' ? beneath.current : address;
  const phone = useMediaQuery('(max-width: 48em)');
  const [menu, setMenu] = useState(false);
  const [tab, setTab] = useSidebarTab(route);
  const [newDocument, setNewDocument] = useState(false);
  const [newProject, setNewProject] = useNewProject();
  const p = state.project;
  const signedIn = !state.signedOut && !state.loading;
  useEffect(() => {
    document.title = p ? `${p.name} · Mem-Island` : 'Mem-Island';
  }, [p?.name]);
  // Whether a newer version is out (MI-161): the banner says so before a page fails to load.
  useEffect(() => followVersion(), []);
  // The card's dialog follows its address: opened by it, closed by another (MI-45).
  const hash = location.hash;
  useEffect(() => {
    syncCard();
  }, [hash]);
  // Another page opens at its top (MI-140): the scroll is the page's, and the next one would
  // otherwise open where the last was left. A tab of the same page, and a card's dialog over it,
  // keep the place.
  const page = `${state.projectId ?? ''}/${route.view}/${route.id ?? route.number ?? ''}`;
  const shown = useRef(page);
  useEffect(() => {
    if (shown.current === page) return;
    shown.current = page;
    window.scrollTo(0, 0);
  }, [page]);
  // On a phone a page's tabs scroll sideways (MI-137): its active one is brought into view, again
  // a moment later for the pages whose tabs come with their data.
  useEffect(() => {
    if (!phone) return undefined;
    const reveal = () => revealActiveTabs();
    const frame = requestAnimationFrame(reveal);
    const later = setTimeout(reveal, 400);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(later);
    };
  }, [hash, phone]);

  const sidebar = (
    <Sidebar
      route={route}
      tab={tab}
      onTab={setTab}
      onNavigate={() => setMenu(false)}
      onNewDocument={(folder) => {
        setMenu(false);
        setNewDocument({ folder: folder ?? null });
      }}
      onNewProject={() => {
        setMenu(false);
        setNewProject(true);
      }}
      tools={
        // On a phone the bar keeps search and the menu alone (MI-108): the agents' guide and the
        // colour scheme are here, at the foot of the menu's drawer.
        phone && (
          <Group className="kb-sidebar-tools" gap="xs" wrap="nowrap" justify="space-between">
            <Button
              variant="subtle"
              color="gray"
              size="sm"
              leftSection={<IconNotes size={17} />}
              onClick={() => {
                setMenu(false);
                openAgentsGuide();
              }}
            >
              Connect an agent
            </Button>
            <ColorScheme />
          </Group>
        )
      }
    />
  );
  let view = <TasksView />;
  if (route.view === 'schedule' && p) view = <TasksView tab="calendar" />;
  else if (route.view === 'document' && p) view = <DocumentView key={route.id} id={route.id} />;
  else if (route.view === 'entities' && p) view = <EntitiesView key={p.id} tab={route.tab} />;
  else if (route.view === 'entity' && p) view = <EntityView key={route.id} id={route.id} />;
  else if (route.view === 'adrs' && p) view = <AdrsView />;
  else if (route.view === 'adr' && p) view = <AdrView key={route.number} number={route.number} />;
  // The Map is a wide screen's (MI-177): a phone shows Decisions at its address.
  else if (route.view === 'map' && p) view = phone ? <AdrsView /> : <MapView key={p.id} />;
  else if (route.view === 'reviews' && p) view = <ReviewsView tab={route.tab} />;
  else if (route.view === 'review' && p) view = <ReviewView key={route.number} number={route.number} />;
  else if (route.view === 'skills' && p) view = <SkillsView tab={route.tab} />;
  else if (route.view === 'skill' && p) view = <SkillView key={route.id} id={route.id} />;
  else if (route.view === 'settings' && p) view = <SettingsView tab={route.tab} />;
  else if (route.view === 'vault' && p) view = <VaultView tab={route.tab} />;
  else if (route.view === 'account') view = <AccountView tab={route.tab} />;
  else if (route.view === 'console' && consolePart()) {
    const { ConsoleView } = consolePart();
    view = <ConsoleView tab={route.tab} />;
  }
  else if (route.view === 'dashboard' && p) view = <DashboardView tab={route.tab} />;
  else if (route.view === 'memory' && p) view = <MemoryView key={p.id} tab={route.tab} />;
  else if (route.view === 'agents') view = <AgentsView />;
  // Every project (MI-80); without one, the empty board says so, with its New project.
  else if (route.view === 'projects' && state.projects.length) view = <ProjectsView />;

  const lockup = (
    <>
      <img className="kb-brand-light" src="/mem-island.svg" alt="Mem-Island" width="129" height="19" />
      <img className="kb-brand-dark" src="/mem-island-dark.svg" alt="Mem-Island" width="129" height="19" />
    </>
  );
  return (
    <Box className="kb-shell" data-bare={!signedIn || undefined}>
      <Box component="header" className="kb-header">
        <Group gap="sm" wrap="nowrap" className="kb-header-inner">
          {/* The brand's lockup, the mark and the name drawn in Nunito, for the light scheme or the dark:
              signed in, the way to every project (MI-80). */}
          {signedIn ? (
            <UnstyledButton
              className="kb-brand"
              aria-label={phone && p ? `${p.name}: your projects` : 'Your projects'}
              title="Your projects"
              onClick={() => {
                setMenu(false);
                go(state.projectId, 'projects');
              }}
            >
              {phone && p ? (
                // On a phone the bar names the open project, the mark beside it (MI-107): the sidebar that
                // names it is in the drawer there. A tap opens every project, to change it.
                <span className="kb-brand-project">
                  <img src="/favicon.svg" alt="" width="20" height="20" className="kb-flex-none" />
                  <span className="kb-brand-name">{p.name}</span>
                </span>
              ) : (
                lockup
              )}
            </UnstyledButton>
          ) : (
            <Box className="kb-brand">{lockup}</Box>
          )}
          <Box className="kb-spacer" />
          {/* On a phone, search and the menu alone (MI-108): the rest is in the menu's drawer. */}
          <Group gap={6} wrap="nowrap">
            {signedIn && p && <SearchButton />}
            {signedIn && <AgentsGuide trigger={!phone} />}
            {!(signedIn && phone) && <ColorScheme />}
            {signedIn && phone && <Burger size="sm" opened={menu} onClick={() => setMenu((o) => !o)} aria-label="Menu" />}
          </Group>
        </Group>
      </Box>
      {signedIn && !phone && (
        <Box component="nav" className="kb-sidebar" aria-label="Project">
          {sidebar}
        </Box>
      )}
      {signedIn && phone && (
        <Drawer opened={menu} onClose={() => setMenu(false)} size={300} padding={0} withCloseButton={false} title={null}>
          <Box className="kb-sidebar kb-sidebar-drawer">{sidebar}</Box>
        </Drawer>
      )}
      <Box component="main" className="kb-main">
        <NewVersion />
        {signedIn && <Announcement />}
        {signedIn && <PushNotice />}
        {signedIn && planPart() && <WorkspaceStateOf part={planPart()} />}
        {state.signedOut ? <AuthView /> : state.loading && !p ? waiting : (
          // A page that fails to draw, a chunk gone after a deploy among them, says so (MI-161).
          <Recover resetKey={page}>
            <Suspense fallback={waiting}>{view}</Suspense>
          </Recover>
        )}
      </Box>
      {signedIn && p && <Search />}
      <Recover compact resetKey={hash}>
        <CardModal />
      </Recover>
      <WaitingOnDialog />
      <NewDocumentModal opened={Boolean(newDocument)} folder={newDocument?.folder ?? null} onClose={() => setNewDocument(false)} />
      <NewProjectModal opened={newProject} onClose={() => setNewProject(false)} />
    </Box>
  );
}

/**
 * The operator's announcement to everyone (MI-43), above every page until it is taken down; closed,
 * it stays closed in this browser until another one comes.
 */
function Announcement() {
  const [closedHere, setClosedHere] = useState(null);
  const a = cloud.session?.announcement;
  if (!a) return null;
  const key = `mem-island-announcement:${a.at}`;
  let closed = closedHere === key;
  try {
    closed ||= localStorage.getItem(key) === 'closed';
  } catch {
    // No storage: closed for as long as the page is open.
  }
  if (closed) return null;
  return (
    <Alert
      className="kb-announcement"
      color={a.level === 'warning' ? 'orange' : 'teal'}
      variant="light"
      withCloseButton
      closeButtonLabel="Close the announcement"
      onClose={() => {
        try {
          localStorage.setItem(key, 'closed');
        } catch {
          // No storage: closed for as long as the page is open.
        }
        setClosedHere(key);
      }}
    >
      {a.text}
    </Alert>
  );
}

/** The workspace's state (WorkspacePlan.jsx), where the plans are here. */
function WorkspaceStateOf({ part }) {
  const { WorkspaceState } = part;
  return <WorkspaceState />;
}

/**
 * Dark or light, one click switching between them. Until the first click the page follows the
 * system (defaultColorScheme "auto"); from then on this browser keeps the choice.
 */
function ColorScheme() {
  const { setColorScheme } = useMantineColorScheme();
  const shown = useComputedColorScheme('light');
  const next = shown === 'dark' ? 'light' : 'dark';
  return (
    <ActionIcon variant="default" size="lg" aria-label={`Switch to ${next}`} title={`Switch to ${next}`} onClick={() => setColorScheme(next)}>
      {shown === 'dark' ? <IconSun size={18} /> : <IconMoon size={18} />}
    </ActionIcon>
  );
}
