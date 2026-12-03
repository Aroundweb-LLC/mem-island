import { Box, Button, Group, Select, Stack, Text, TextInput } from '@mantine/core';
import { useEffect, useState } from 'react';
import { useBusy } from './AccountView.jsx';
import { Grid } from './grid.jsx';
import { api, cloud, formatInstant, message, toast } from './legacy.js';
import { planPart } from './parts.js';

/**
 * The workspace's settings (MI-34), its admins' alone: its name; its plan where the billing is here
 * (WorkspacePlan.jsx: the trial's days left, Personal or Team through Stripe's Checkout, billing in
 * Stripe's Customer Portal); its use against its plan's limits; its members and their roles; and the
 * invitations into it.
 */
export function WorkspaceTab() {
  const [w, setW] = useState(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('member');
  const [busy, run] = useBusy();
  const shown = (settings) => {
    setW(settings);
    setName(settings.name);
  };
  useEffect(() => {
    api('GET', '/api/workspace')
      .then((r) => shown(r.workspace))
      .catch((err) => {
        setW(false);
        if (err.message !== 'workspace_admin_only') toast(message(err));
      });
  }, []);
  if (w === false) {
    return (
      <Text c="dimmed" size="sm">
        Only the workspace’s admins see its settings{planPart() ? ', its plan and its billing' : ''}.
      </Text>
    );
  }
  if (!w) return <Text c="dimmed">Loading…</Text>;
  const change = (method, path, body, done) =>
    run(async () => {
      const r = await api(method, path, body);
      shown(r.workspace);
    }, done);
  const Plan = planPart();
  const me = cloud.session?.user?.id;
  return (
    <Stack gap="lg" className="kb-settings-panel">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          change('PATCH', '/api/workspace', { name }, 'Renamed.');
        }}
      >
        <Group gap="xs" wrap="nowrap" align="flex-end" maw={480}>
          <TextInput label="Name" maxLength={80} value={name} onChange={(e) => setName(e.currentTarget.value)} className="kb-grow" />
          <Button type="submit" variant="default" loading={busy} disabled={!name.trim() || name.trim() === w.name}>
            Rename
          </Button>
        </Group>
      </form>

      {Plan && <Plan.WorkspacePlan w={w} busy={busy} run={run} />}

      <Box>
        <Text fw={600} size="sm" mb={4}>
          Use
        </Text>
        <Text size="sm">
          {w.use.projects} project{w.use.projects === 1 ? '' : 's'}
          {w.use.limits?.projects != null ? ` of ${w.use.limits.projects}` : ''} · {w.use.people} {w.use.people === 1 ? 'person' : 'people'}
          {w.use.limits?.people != null ? ` of ${w.use.limits.people}` : ''}
          {w.use.invited ? ` · ${w.use.invited} invited` : ''}
        </Text>
      </Box>

      <Box>
        <Text fw={600} size="sm" mb={4}>
          Members
        </Text>
        <Grid
          records={w.members}
          columns={[
            {
              accessor: 'name',
              title: 'Person',
              sortBy: (m) => m.name || m.email,
              render: (m) => (
                <>
                  <Text size="sm">{m.name || m.email}</Text>
                  {m.name && (
                    <Text size="xs" c="dimmed">
                      {m.email}
                    </Text>
                  )}
                </>
              ),
            },
            {
              accessor: 'role',
              title: 'Role',
              render: (m) => (
                <Select
                  size="xs"
                  aria-label={`Role of ${m.email}`}
                  data={[
                    { value: 'admin', label: 'Admin' },
                    { value: 'member', label: 'Member' },
                  ]}
                  value={m.role}
                  onChange={(v) => v && v !== m.role && change('PATCH', `/api/workspace/members/${m.id}`, { role: v }, `${m.email}: ${v}.`)}
                  allowDeselect={false}
                  disabled={busy}
                  w={110}
                />
              ),
            },
            { accessor: 'seen', title: 'Last seen', wide: true, noWrap: true, render: (m) => <Text size="xs">{m.seen ? formatInstant(m.seen) : 'never'}</Text> },
            {
              accessor: 'actions',
              title: '',
              sortable: false,
              textAlign: 'right',
              render: (m) =>
                m.id !== me && (
                  <Button size="xs" variant="subtle" color="red" disabled={busy} onClick={() => change('DELETE', `/api/workspace/members/${m.id}`, undefined, `${m.email} is out of the workspace.`)}>
                    Remove
                  </Button>
                ),
            },
          ]}
        />
      </Box>

      <Box>
        <Text fw={600} size="sm" mb={4}>
          Invitations
        </Text>
        {w.invitations.map((i) => (
          <Group key={i.id} gap="xs" wrap="nowrap">
            <Text size="sm" className="kb-grow">
              {i.email}
              <Text span size="xs" c="dimmed">
                {' '}
                · {i.role} · invited {formatInstant(i.created)}
              </Text>
            </Text>
            <Button size="xs" variant="subtle" color="red" disabled={busy} onClick={() => change('DELETE', `/api/workspace/invitations/${i.id}`, undefined, 'Withdrawn.')}>
              Withdraw
            </Button>
          </Group>
        ))}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              const r = await api('POST', '/api/workspace/invitations', { email, role });
              shown(r.workspace);
              setEmail('');
            }, `${email} is invited, by email.`);
          }}
        >
          <Group gap="xs" mt="xs" wrap="nowrap" align="flex-end" className="kb-stack-phone">
            <TextInput aria-label="Invite to the workspace" type="email" placeholder="name@example.com" autoComplete="off" value={email} onChange={(e) => setEmail(e.currentTarget.value.trim())} className="kb-grow" />
            <Select
              aria-label="Their role"
              data={[
                { value: 'member', label: 'Member' },
                { value: 'admin', label: 'Admin' },
              ]}
              value={role}
              onChange={(v) => v && setRole(v)}
              allowDeselect={false}
              w={120}
            />
            <Button type="submit" loading={busy} disabled={!email}>
              Invite
            </Button>
          </Group>
        </form>
        <Text size="xs" c="dimmed" mt={4}>
          They get an email, and are in once they sign up or sign in with that address.
        </Text>
      </Box>
    </Stack>
  );
}
