import { Alert, Badge, Box, Button, Code, ColorSwatch, CopyButton, Group, MultiSelect, Select, SimpleGrid, Stack, Tabs, Text, TextInput, Title, UnstyledButton } from '@mantine/core';
import { IconBell, IconBuildingCommunity, IconKey, IconUser } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { THEMES } from '../core/board.mjs';
import { openAgentsGuide } from './AgentsGuide.jsx';
import { Grid } from './grid.jsx';
import { api, cloud, formatInstant, mcpUrl, message, newWorkspace, setTheme, signOut, state, switchWorkspace, toast } from './legacy.js';
import { NotifyTab } from './NotifyTab.jsx';
import { go } from './route.js';
import { useBoardState } from './store.js';
import { WorkspaceTab } from './WorkspaceTab.jsx';

/**
 * The account, a page of tabs: who is signed in, the notifications and the tokens, and for a
 * workspace's admin its settings (MI-34). The operator's are the console's (ConsoleView.jsx).
 */
export function AccountView({ tab }) {
  useBoardState();
  const tabs = [
    ['account', 'Account', IconUser],
    ['notifications', 'Notifications', IconBell],
    ['tokens', 'Tokens', IconKey],
    ...(cloud.session?.tenant?.role === 'admin' ? [['workspace', 'Workspace', IconBuildingCommunity]] : []),
  ];
  // Stripe sends the admin back to #/account/workspace?billing=done.
  const wanted = String(tab ?? '').split('?')[0];
  const current = tabs.some(([id]) => id === wanted) ? wanted : 'account';
  return (
    <Box className="kb-settings">
      <Box className="kb-intro">
        <Title order={1} className="kb-title">
          Account
        </Title>
        <Text c="dimmed" size="sm" className="kb-desc">
          {state.account}
        </Text>
      </Box>
      <Tabs value={current} onChange={(next) => go(state.projectId ?? '', 'account', next)} keepMounted={false}>
        <Tabs.List>
          {tabs.map(([id, label, Icon]) => (
            <Tabs.Tab key={id} value={id} leftSection={<Icon size={15} />}>
              {label}
            </Tabs.Tab>
          ))}
        </Tabs.List>
        <Tabs.Panel value="account" pt="lg">
          <AccountTab />
        </Tabs.Panel>
        <Tabs.Panel value="notifications" pt="lg">
          <NotifyTab />
        </Tabs.Panel>
        <Tabs.Panel value="tokens" pt="lg">
          <TokensTab />
        </Tabs.Panel>
        <Tabs.Panel value="workspace" pt="lg">
          <WorkspaceTab />
        </Tabs.Panel>
      </Tabs>
    </Box>
  );
}

export function useBusy() {
  const [busy, setBusy] = useState(false);
  const run = async (work, done) => {
    setBusy(true);
    try {
      await work();
      if (done) toast(done);
    } catch (err) {
      toast(message(err));
    } finally {
      setBusy(false);
    }
  };
  return [busy, run];
}

function Copy({ value, label = 'Copy' }) {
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

// The page's colours an account may choose (THEMES): each its palette and its ground.
const THEME_LOOKS = {
  ocean: { label: 'Ocean', swatches: ['var(--mantine-color-blue-6)', 'var(--mantine-color-blue-2)', 'var(--mantine-color-gray-0)'] },
  forest: { label: 'Forest', swatches: ['var(--mantine-color-teal-6)', 'var(--mantine-color-teal-2)', '#f1f7f4'] },
  grape: { label: 'Grape', swatches: ['var(--mantine-color-violet-6)', 'var(--mantine-color-violet-2)', '#f6f4fb'] },
  sunset: { label: 'Sunset', swatches: ['var(--mantine-color-orange-6)', 'var(--mantine-color-orange-2)', '#fbf6f1'] },
  contrast: { label: 'Contrast', swatches: ['#000', '#4dabf7', '#fff'] },
};

/** Account → Theme: the page's colours, kept with the account; light or dark stays the bar's. */
function ThemePicker() {
  // The theme the page is in (legacy.js applyTheme sets it), as the session brought it or as just chosen.
  const chosen = document.documentElement.getAttribute('data-kb-theme') || THEMES[0];
  return (
    <Box>
      <Text size="sm" fw={500}>
        Theme
      </Text>
      <Text size="sm" c="dimmed" mb={8}>
        The page’s colours, on every device you sign in on. Light or dark is the switch at the top right.
      </Text>
      <SimpleGrid cols={5} spacing="xs" className="kb-themes">
        {THEMES.map((id) => {
          const look = THEME_LOOKS[id];
          return (
            <UnstyledButton key={id} className="kb-theme" data-active={chosen === id || undefined} aria-pressed={chosen === id} onClick={() => chosen !== id && setTheme(id)}>
              <Group gap={4} mb={6} wrap="nowrap">
                {look.swatches.map((color, i) => (
                  <ColorSwatch key={color} color={color} size={18} withShadow={i === look.swatches.length - 1} />
                ))}
              </Group>
              <Text size="sm" fw={chosen === id ? 600 : 400}>
                {look.label}
              </Text>
            </UnstyledButton>
          );
        })}
      </SimpleGrid>
    </Box>
  );
}

// A workspace's plan as the page names it (ADR-3, MI-28).
export const PLAN_NAMES = { personal: 'Personal', team: 'Team', comp: 'Comp' };

/**
 * How a workspace stands (MI-31): its plan, and its trial's days or that it is read only. Nothing
 * where the billing is not here (ADR-27, MI-144): no plans, nothing to say.
 */
export function workspaceState(t) {
  if (cloud.session?.parts?.billing === false) return '';
  if (t.status === 'read_only') return 'read only';
  if (t.status === 'trialing' && t.trialEnds) {
    const days = Math.max(0, Math.ceil((Date.parse(t.trialEnds) - Date.now()) / 86_400_000));
    return `trial, ${days === 1 ? '1 day' : `${days} days`} left`;
  }
  return PLAN_NAMES[t.plan] ?? t.plan ?? '';
}

/** The workspace the page works in, the others the person is in, and a new one of their own (MI-31). */
function WorkspaceBox() {
  const tenants = cloud.session?.tenants ?? [];
  const current = cloud.session?.tenant;
  const [name, setName] = useState('');
  const [busy, run] = useBusy();
  if (!current) return null;
  return (
    <Box>
      <Text size="sm" fw={500}>
        Workspace
      </Text>
      <Text size="sm" c="dimmed" mb={6}>
        {[current.name, workspaceState(current)].filter(Boolean).join(' · ')}
      </Text>
      {tenants.length > 1 && (
        <Select
          aria-label="Work in"
          data={tenants.map((t) => ({ value: t.slug, label: [t.name, workspaceState(t)].filter(Boolean).join(' · ') }))}
          value={current.slug}
          onChange={(slug) => slug && slug !== current.slug && switchWorkspace(slug)}
          allowDeselect={false}
          mb="xs"
          maw={420}
        />
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          run(() => newWorkspace(name.trim()));
        }}
      >
        <Group gap="xs" wrap="nowrap" maw={420} className="kb-stack-phone">
          <TextInput aria-label="New workspace" placeholder="A new workspace of your own" maxLength={80} autoComplete="off" value={name} onChange={(e) => setName(e.currentTarget.value)} className="kb-grow" />
          <Button type="submit" variant="default" loading={busy} disabled={!name.trim()}>
            New workspace
          </Button>
        </Group>
      </form>
    </Box>
  );
}

function AccountTab() {
  const user = cloud.session?.user ?? {};
  const tenant = cloud.session?.tenant;
  const mcp = mcpUrl();
  return (
    <Stack gap="md" className="kb-settings-panel">
      <Box>
        <Text size="sm" fw={500}>
          Signed in as
        </Text>
        <Text size="sm">
          {user.name ? `${user.name} · ` : ''}
          {user.email}
          {tenant && (
            <Text span c="dimmed">
              {' '}
              · {tenant.name}
              {user.isAdmin ? ' · admin' : ''}
            </Text>
          )}
        </Text>
      </Box>
      <WorkspaceBox />
      <Box>
        <Text size="sm" fw={500}>
          Agents
        </Text>
        <Text size="sm" c="dimmed" mb={6}>
          Any agent that speaks MCP reaches the board at its server, once on each computer: Claude Code signs in as you in the browser, the others with
          a token.
        </Text>
        <Group gap="xs" wrap="nowrap">
          <Code className="kb-grow kb-code-line">{mcp}</Code>
          <Copy value={mcp} />
        </Group>
        <Button variant="default" size="xs" mt="xs" onClick={openAgentsGuide}>
          Connect an agent
        </Button>
      </Box>
      <ThemePicker />
      <Box>
        <Button color="red" variant="light" onClick={signOut}>
          Sign out
        </Button>
      </Box>
    </Stack>
  );
}

const EXPIRES = [
  { value: 'never', label: 'Never expires' },
  { value: '30', label: 'For 30 days' },
  { value: '90', label: 'For 90 days' },
  { value: '365', label: 'For a year' },
];

/** What a token reaches. */
const tokenWhere = (t) => (t.projects ? (t.projects.length ? t.projects.map((p) => p.name).join(', ') : 'no project now') : 'every project');
/** Until when a token works. */
const tokenUntil = (t) => (!t.expires ? 'never expires' : new Date(t.expires) < new Date() ? 'expired' : `until ${formatInstant(t.expires)}`);

function TokensTab() {
  const [tokens, setTokens] = useState(null);
  const [name, setName] = useState('');
  const [scope, setScope] = useState('write');
  // A new token reaches every project of the workspace, those made later too, unless narrowed (MI-176).
  const [projects, setProjects] = useState([]);
  const [expires, setExpires] = useState('never');
  // A token stays in the workspace it was made in (MI-30): the list names it where there are several.
  const workspace = cloud.session?.tenant?.name ?? '';
  const several = (cloud.session?.tenants?.length ?? 0) > 1 || new Set((tokens ?? []).map((t) => t.workspace?.slug ?? '')).size > 1;
  const [made, setMade] = useState(null);
  const [busy, run] = useBusy();
  const load = async () => {
    try {
      setTokens((await api('GET', '/api/tokens')).tokens);
    } catch (err) {
      setTokens([]);
      toast(message(err));
    }
  };
  useEffect(() => {
    load();
  }, []);
  return (
    <Stack gap="sm" className="kb-settings-panel">
      <Text size="sm" c="dimmed">
        For the command line (bin/env, bin/vault-put) and agents that sign in with a token. A token acts as you in the workspace you make it in
        {workspace ? ` (${workspace})` : ''}, in every project of yours there, those made later too, unless you give it some. It makes no other token,
        and a read-only one changes nothing.
      </Text>
      {tokens === null && <Text c="dimmed">Loading…</Text>}
      {tokens?.length > 0 && (
        <Grid
          className="kb-tokens"
          records={tokens}
          columns={[
            {
              accessor: 'name',
              title: 'Token',
              render: (t) => (
                <Group gap={6} wrap="nowrap">
                  <IconKey size={15} className="kb-flex-none" />
                  <Text size="sm">{t.name}</Text>
                </Group>
              ),
            },
            ...(several ? [{ accessor: 'workspace', title: 'Workspace', sortBy: (t) => t.workspace?.name ?? '', render: (t) => <Text size="xs">{t.workspace?.name ?? ''}</Text> }] : []),
            { accessor: 'projects', title: 'Projects', sortBy: tokenWhere, render: (t) => <Text size="xs">{tokenWhere(t)}</Text> },
            {
              accessor: 'scope',
              title: 'May',
              noWrap: true,
              render: (t) => (
                <Badge variant="light" color={t.scope === 'read' ? 'gray' : 'blue'}>
                  {t.scope === 'read' ? 'read only' : 'read and change'}
                </Badge>
              ),
            },
            { accessor: 'expires', title: 'Works', wide: true, noWrap: true, sortBy: (t) => t.expires ?? '9999', render: (t) => <Text size="xs">{tokenUntil(t)}</Text> },
            {
              accessor: 'lastUsed',
              title: 'Last used',
              wide: true,
              noWrap: true,
              render: (t) => (
                <Text size="xs" c="dimmed">
                  {t.lastUsed ? formatInstant(t.lastUsed) : 'not used yet'}
                </Text>
              ),
            },
            {
              accessor: 'actions',
              title: '',
              sortable: false,
              textAlign: 'right',
              render: (t) => (
                <Button
                  size="xs"
                  variant="subtle"
                  color="red"
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      await api('DELETE', `/api/tokens/${t.id}`);
                      await load();
                    }, `${t.name} no longer works.`)
                  }
                >
                  Revoke
                </Button>
              ),
            },
          ]}
        />
      )}
      {tokens && !tokens.length && (
        <Text size="sm" c="dimmed">
          No tokens yet.
        </Text>
      )}
      {made && (
        <Alert color="primary" variant="light" title={`${made.name}: copy it now, it is shown only this once`}>
          <Group gap="xs" wrap="nowrap">
            <Code className="kb-grow kb-code-line">{made.token}</Code>
            <Copy value={made.token} />
          </Group>
        </Alert>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) {
            toast('Give the token a name.');
            return;
          }
          run(async () => {
            const body = { name: name.trim(), scope, projects: projects.length ? projects : null, days: expires === 'never' ? null : Number(expires) };
            setMade((await api('POST', '/api/tokens', body)).token);
            setName('');
            await load();
          });
        }}
      >
        <Group gap="xs" mt="sm" wrap="nowrap" align="flex-end" className="kb-stack-phone">
          <TextInput label="New token" placeholder="laptop, CI…" maxLength={80} autoComplete="off" value={name} onChange={(e) => setName(e.currentTarget.value)} className="kb-grow" />
          <Select
            aria-label="What the token may do"
            data={[
              { value: 'write', label: 'Read and change' },
              { value: 'read', label: 'Read only' },
            ]}
            value={scope}
            onChange={(v) => v && setScope(v)}
            allowDeselect={false}
            w={170}
          />
        </Group>
        <Group gap="xs" mt="xs" align="flex-end">
          <MultiSelect
            label="Projects"
            description={`Empty: every project of ${workspace || 'this workspace'}, those made later too. Pick some to narrow it.`}
            placeholder={projects.length ? '' : 'Every project'}
            data={state.projects.map((p) => ({ value: p.id, label: p.name }))}
            value={projects}
            onChange={setProjects}
            clearable
            miw={220}
            className="kb-grow"
          />
          <Select aria-label="How long it works" data={EXPIRES} value={expires} onChange={(v) => v && setExpires(v)} allowDeselect={false} w={170} />
          <Button type="submit" loading={busy}>
            Make token
          </Button>
        </Group>
      </form>
    </Stack>
  );
}
