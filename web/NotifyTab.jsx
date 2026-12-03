import { Alert, Badge, Button, Group, Paper, SegmentedControl, Select, Stack, Switch, Text, Title } from '@mantine/core';
import { useEffect, useState } from 'react';
import { api, formatInstant, message, toast } from './legacy.js';
import { canPush, PUSH_CHANGED, rememberedDevice, standing, turnOff, turnOn } from './push.js';

const HOURS = Array.from({ length: 24 }, (_, h) => ({ value: String(h), label: `${String(h).padStart(2, '0')}:00` }));

/** Account → Notifications: when and how what newly waits on the user (the Dashboard's) reaches them. */
export function NotifyTab() {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  // Where this device stands (push.js: here, denied, off, renew, ask, quiet or none).
  const [state, setState] = useState(null);
  const load = async () => {
    try {
      const next = await api('GET', '/api/notify');
      setData(next);
      setState(await standing(next));
    } catch (err) {
      setData({ error: message(err) });
    }
  };
  useEffect(() => {
    load();
    // The notice above the page, or a renewal, changed this device's push: look again.
    window.addEventListener(PUSH_CHANGED, load);
    return () => window.removeEventListener(PUSH_CHANGED, load);
  }, []);
  const here = state === 'here' ? rememberedDevice() : null;
  const act = async (work, done) => {
    setBusy(true);
    try {
      await work();
      if (done) toast(done);
      await load();
    } catch (err) {
      toast(err.message?.includes?.(' ') ? err.message : message(err));
    } finally {
      setBusy(false);
    }
  };
  if (!data) return null;
  if (data.error) return <Alert color="red">{data.error}</Alert>;
  const { settings } = data;
  const save = (change) =>
    act(() => api('PUT', '/api/notify', { ...change, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }), 'Saved');

  const turnOnHere = () => act(() => turnOn(data.push.publicKey), 'This device gets them now');
  const turnOffHere = () => act(() => turnOff(here), 'This device no longer gets them');
  const test = () => act(() => api('POST', '/api/notify/test'), 'Sent: it shows in a moment');

  return (
    <Stack gap="lg" className="kb-settings-panel">
      <Text size="sm" c="dimmed">
        What newly waits on you, as each project’s Dashboard shows it: an agent’s question, a card in Waiting, a decision or a review waiting for you, a
        card due soon. Your own changes on the page are not news.
      </Text>

      <Stack gap={6}>
        <Title order={5}>When</Title>
        <SegmentedControl
          value={settings.cadence}
          disabled={busy}
          data={[
            { value: 'soon', label: 'Within minutes' },
            { value: 'daily', label: 'Once a day' },
            { value: 'off', label: 'Never' },
          ]}
          onChange={(cadence) => save({ cadence })}
          className="kb-flex-none"
        />
        {settings.cadence !== 'off' && (
          <Text size="xs" c="dimmed">
            {settings.cadence === 'daily'
              ? 'Web push and email alike: once a day, at the hour below, with everything new since the day before.'
              : 'Web push and email alike: a few minutes after something new waits on you.'}
          </Text>
        )}
        {settings.cadence === 'daily' && (
          <Group gap="xs">
            <Text size="sm">At</Text>
            <Select size="xs" w={100} data={HOURS} value={String(settings.dailyHour)} allowDeselect={false} onChange={(h) => h && save({ dailyHour: Number(h) })} />
            <Text size="xs" c="dimmed">
              {settings.timeZone}
            </Text>
          </Group>
        )}
      </Stack>

      <Stack gap={6}>
        <Title order={5}>On your devices</Title>
        {!data.push ? (
          <Alert color="orange" variant="light" title="Web push is not set up on this board">
            No device gets notifications from it until the board’s operator sets web push up (its VAPID keys).{' '}
            {data.email ? 'Email still goes, if you turn it on below.' : ''}
          </Alert>
        ) : !canPush() ? (
          <Text size="sm" c="dimmed">
            This browser cannot get notifications from the board. On an iPhone or iPad, add the board to the Home Screen (Share → Add to Home Screen) and
            open it from there.
          </Text>
        ) : state === 'denied' ? (
          <Text size="sm" c="dimmed">
            This browser blocks notifications from the board: allow them in its settings for this site, then open the board again.
          </Text>
        ) : here ? (
          <Group gap="xs">
            <Text size="sm">This device gets them.</Text>
            <Button size="xs" variant="default" disabled={busy} onClick={test}>
              Send a test
            </Button>
            <Button size="xs" variant="subtle" color="red" disabled={busy} onClick={turnOffHere}>
              Turn off here
            </Button>
          </Group>
        ) : state === 'renew' ? (
          <Text size="sm" c="dimmed">
            Connecting this device again…
          </Text>
        ) : (
          <Group gap="xs">
            <Button size="xs" disabled={busy} onClick={turnOnHere}>
              Turn on for this device
            </Button>
            {state === 'off' && (
              <Text size="xs" c="dimmed">
                Turned off here: the board leaves it off until you turn it on.
              </Text>
            )}
          </Group>
        )}
        {data.push && (
          <Switch label="Web push" description="To every device below" checked={settings.push} disabled={busy} onChange={(e) => save({ push: e.currentTarget.checked })} />
        )}
        {data.devices.length > 0 && (
          <Stack gap={4}>
            <Text size="xs" c="dimmed">
              A device keeps getting them while it allows them: it connects again on its own when it opens the board. To stop one, Turn off here on it.
            </Text>
            {data.devices.map((d) => (
              <Paper key={d.id} withBorder p="xs" radius="sm">
                <Group gap="sm" wrap="nowrap">
                  <Text size="sm" className="kb-grow">
                    {d.label || 'A device'}
                    {d.id === here ? ' · this one' : ''}
                  </Text>
                  {d.stale && (
                    <Badge color="orange" variant="light" title="News went out since, and none of it reached this device">
                      Not reached for days
                    </Badge>
                  )}
                  <Text size="xs" c="dimmed">
                    {d.lastSent ? `Last ${formatInstant(d.lastSent)}` : `Added ${formatInstant(d.created)}`}
                  </Text>
                  {d.stale && (
                    <Button size="compact-xs" variant="default" disabled={busy} onClick={test}>
                      Send a test
                    </Button>
                  )}
                  <Button
                    size="compact-xs"
                    variant="subtle"
                    color="red"
                    disabled={busy}
                    aria-label={`Remove ${d.label || 'the device'}`}
                    onClick={() => (d.id === here ? turnOffHere() : act(() => api('DELETE', `/api/notify/subscriptions/${d.id}`), 'Removed'))}
                  >
                    Remove
                  </Button>
                </Group>
              </Paper>
            ))}
          </Stack>
        )}
      </Stack>

      <Stack gap={6}>
        <Title order={5}>By email</Title>
        {data.email ? (
          <Switch
            label={`Also by email, to ${data.email.to}`}
            description="Optional. Cloudflare sends it, from the board’s own address."
            checked={settings.email}
            disabled={busy}
            onChange={(e) => save({ email: e.currentTarget.checked })}
          />
        ) : (
          <Text size="sm" c="dimmed">
            Email is not set up on this board yet: web push alone, until it is.
          </Text>
        )}
      </Stack>
    </Stack>
  );
}
