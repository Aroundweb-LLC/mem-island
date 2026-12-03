import { Alert, Button, Group, Text } from '@mantine/core';
import { useEffect, useState } from 'react';
import { api, toast } from './legacy.js';
import { canPush, notNow, PUSH_CHANGED, renew, standing, turnOn } from './push.js';

/**
 * Web push that stays on (MI-136), above every page once signed in: a device that allowed the
 * board's notifications but lost its subscription subscribes again on its own, and a device never
 * asked is asked once, quietly. Nothing where push is not set up on the board or the browser
 * cannot get it (Account → Notifications says why), nor where its user turned it off.
 */
export function PushNotice() {
  const [publicKey, setPublicKey] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    const look = async () => {
      if (!canPush() || document.visibilityState === 'hidden') return;
      let data;
      try {
        data = await api('GET', '/api/notify');
      } catch {
        return;
      }
      const state = await standing(data);
      if (!live) return;
      setPublicKey(state === 'ask' ? data.push.publicKey : null);
      if (state === 'renew') renew(data.push.publicKey).catch(() => {});
    };
    look();
    window.addEventListener(PUSH_CHANGED, look);
    document.addEventListener('visibilitychange', look);
    return () => {
      live = false;
      window.removeEventListener(PUSH_CHANGED, look);
      document.removeEventListener('visibilitychange', look);
    };
  }, []);
  if (!publicKey) return null;
  const yes = async () => {
    setBusy(true);
    try {
      await turnOn(publicKey);
      toast('This device gets them now');
    } catch (err) {
      toast(err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Alert className="kb-announcement kb-push-notice" color="teal" variant="light" aria-label="Notifications on this device">
      <Group gap="sm" justify="space-between">
        <Text size="sm">Get notifications on this device? What waits on you, from every project, as Account → Notifications sets it.</Text>
        <Group gap="xs">
          <Button size="xs" disabled={busy} onClick={yes}>
            Yes
          </Button>
          <Button size="xs" variant="subtle" disabled={busy} onClick={notNow}>
            Not now
          </Button>
        </Group>
      </Group>
    </Alert>
  );
}
