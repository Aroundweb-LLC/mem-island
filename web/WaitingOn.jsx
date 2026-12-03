// Whom a card in Waiting waits on (ADR-4, MI-72): one member of the project, or nobody. A move
// into Waiting asks it, on the board and in the card's dialog, where the project has more than one
// member; the card's ⋮ menu changes it; the board and the dialog say "Waiting on <name>". The
// Dashboard's queue and the notifications then go to that member alone.
import { Button, Group, Modal, Select, Stack, Text } from '@mantine/core';
import { useEffect, useState } from 'react';
import { api, message, projectUrl, sharedProject, state } from './legacy.js';

// The dialog's openers (one dialog, mounted once by the App), and the answer it waits to give.
const openers = new Set();

// Nobody in particular: every member who may write hears of it. The select's value for it, and
// the answer it gives.
const NOBODY = 'nobody';

/**
 * Asks whom the cards wait on: the member's id, '' for nobody, or null when the move is called
 * off. A project of one member is not asked, unless `always`: undefined, nobody in particular.
 */
export function askWaitingOn(cards, { always = false } = {}) {
  if ((!always && !sharedProject(state.projectId)) || !openers.size) return Promise.resolve(undefined);
  return new Promise((resolve) => {
    for (const open of openers) open({ cards, resolve });
  });
}

/** Whom a card waits on, as the board and the dialog say it; nothing out of Waiting. */
export const waitingText = (card) => (card.status === 'waiting' && card.waitingOn ? `Waiting on ${card.waitingOn.name}` : '');

/** The dialog that asks, mounted once. */
export function WaitingOnDialog() {
  const [ask, setAsk] = useState(null);
  const [members, setMembers] = useState(null);
  const [who, setWho] = useState(NOBODY);
  useEffect(() => {
    openers.add(setAsk);
    return () => openers.delete(setAsk);
  }, []);
  useEffect(() => {
    if (!ask) return;
    let gone = false;
    const current = ask.cards.length === 1 ? (ask.cards[0].waitingOn?.id ?? NOBODY) : NOBODY;
    setWho(current);
    setMembers(null);
    api('GET', `${projectUrl()}/members`)
      .then((d) => !gone && setMembers(d.members))
      .catch((err) => !gone && setMembers({ error: message(err) }));
    return () => {
      gone = true;
    };
  }, [ask]);
  const answer = (value) => {
    ask?.resolve(value === NOBODY ? '' : value);
    setAsk(null);
  };
  const data = Array.isArray(members)
    ? [
        { value: NOBODY, label: 'Nobody in particular: every member who may write' },
        ...members.map((m) => ({ value: m.id, label: `${m.name || m.email}${m.you ? ' (you)' : ''}` })),
      ]
    : [];
  const moving = ask?.cards.some((c) => c.status !== 'waiting');
  const title = ask ? (ask.cards.length === 1 ? `${ask.cards[0].key}: whom does it wait on?` : `${ask.cards.length} cards: whom do they wait on?`) : '';
  return (
    <Modal opened={Boolean(ask)} onClose={() => answer(null)} title={title} centered size="md" zIndex={330}>
      <Stack gap="sm">
        <Text size="sm" c="dimmed">
          Only that member is told of it, on their Dashboard and in their notifications. With nobody named, every member who may write is.
        </Text>
        {members?.error ? (
          <Text size="sm" c="red">
            {members.error}
          </Text>
        ) : (
          <Select
            label="Waiting on"
            data={data}
            value={who}
            onChange={(v) => setWho(v ?? NOBODY)}
            allowDeselect={false}
            disabled={!Array.isArray(members)}
            placeholder={Array.isArray(members) ? undefined : 'Loading the members…'}
            comboboxProps={{ zIndex: 340 }}
            data-autofocus
          />
        )}
        <Group justify="flex-end" gap="xs">
          <Button variant="default" onClick={() => answer(null)}>
            Cancel
          </Button>
          <Button onClick={() => answer(who)} disabled={!Array.isArray(members)}>
            {moving ? 'Move to Waiting' : 'Save'}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
