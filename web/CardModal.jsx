import { ActionIcon, Alert, Anchor, Autocomplete, Badge, Box, Button, Checkbox, CloseButton, Group, Modal, NumberInput, Paper, Select, Stack, Text, Textarea, TextInput, Title, Typography, UnstyledButton } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconArrowLeft, IconChecklist, IconGitCommit, IconGitMerge, IconGitPullRequest, IconGitPullRequestClosed, IconPencil, IconRobot, IconTrash } from '@tabler/icons-react';
import { Fragment, useEffect, useState } from 'react';
import { overlapsOf, repeatText } from '../core/board.mjs';
import { AdrBadge } from './adrs.jsx';
import { CardMenu, copy, InlineBody, InlineTitle, SAVE_STATUS, useCardSave } from './CardEditors.jsx';
import { CardTrail } from './CardTrail.jsx';
import { BranchName, PullBadges } from './WorkingNow.jsx';
import { cardMove, NextMove } from './NextMove.jsx';
import { CardVersions } from './CardVersions.jsx';
import { linked } from './explain.jsx';
import { dueState } from './Board.jsx';
import { askWaitingOn, waitingText } from './WaitingOn.jsx';
import { SeverityBadge } from './reviews.jsx';
import { Signature } from './signature.jsx';
import {
  api,
  canWrite,
  cardByKey,
  closeDialog,
  columns,
  formatDay,
  formatInstant,
  isOwner,
  leaveCard,
  message,
  acceptCard,
  openCard,
  patchCard,
  refreshInbox,
  setCardAside,
  showOnBoard,
  projectUrl,
  reloadProject,
  render,
  state,
  tagOf,
  toast,
} from './legacy.js';
import { markdown } from './markdown.js';
import { go } from './route.js';
import { tagColor, useBoardState } from './store.js';

const MODES = new Set(['view', 'edit', 'new']);

/**
 * A card's dialog: the card as it is, its title and text changed in place, its properties in a
 * column on its right and its checklist under its text; or the form of a new card. On a phone it
 * takes the whole screen, with Back at its top, and the ⋮ menu holds what the column does (MI-81).
 */
export function CardModal() {
  const s = useBoardState();
  // While a field is being changed (or a dialog of the menu is open), Esc is theirs.
  const [editing, setEditing] = useState(false);
  // Known at the first draw, so that a card opened by its address does not start wide on a phone.
  const phone = useMediaQuery('(max-width: 48em)', false, { getInitialValueInEffect: false });
  const d = s.dialog;
  const opened = d != null && MODES.has(d.mode);
  const card = opened && d.mode !== 'new' ? cardByKey(d.key) : null;
  // The card went away meanwhile (deleted in another window): the dialog closes.
  if (opened && d.mode !== 'new' && !card) {
    queueMicrotask(() => {
      if (state.dialog === d) {
        closeDialog();
        toast('That card was removed.');
      }
    });
  }
  const form = opened && (d.mode === 'edit' || d.mode === 'new');
  return (
    <Modal.Root opened={opened && (d.mode === 'new' || card != null)} onClose={closeDialog} size={form ? 'lg' : '56rem'} fullScreen={phone} centered lockScroll={false} closeOnEscape={!editing}>
      <Modal.Overlay />
      <Modal.Content aria-labelledby="card-title">
        {form ? <CardForm key={`${d.mode}:${d.key ?? ''}`} d={d} /> : card && <CardView key={card.key} card={card} onEditing={setEditing} phone={phone} />}
      </Modal.Content>
    </Modal.Root>
  );
}

function TagBadge({ card }) {
  const tag = tagOf(card.tag);
  if (!tag && !card.tag) return null;
  return (
    <Badge variant="light" radius="sm" color={tag ? tagColor(tag.color) : 'gray'}>
      {tag ? tag.label : card.tag}
    </Badge>
  );
}

const statusData = () => columns().map((s) => ({ value: s.id, label: s.label }));

function CardView({ card, onEditing, phone }) {
  const [versions, setVersions] = useState(false);
  // The part being changed in a dialog of its own: from the column, the checklist or the ⋮ menu.
  const [part, setPart] = useState(null);
  const showPart = (id) => {
    setPart(id);
    onEditing(Boolean(id));
  };
  const saving = useCardSave(card);
  const writable = canWrite();
  // Opened, the comments that mention the user leave their queue (MI-73).
  const mentioned = Boolean(card.mentionsYou);
  useEffect(() => {
    if (!mentioned) return;
    api('POST', `${projectUrl()}/cards/${encodeURIComponent(card.key)}/seen`, {})
      .then(async () => {
        const local = cardByKey(card.key);
        if (local) delete local.mentionsYou;
        await refreshInbox();
        render();
      })
      .catch(() => {});
  }, [card.key, mentioned]);
  // Its days, in its fingerprint's details (MI-67): its last change's time is there already, above them.
  const days = [
    ['Created', card.created && formatDay(card.created)],
    ['Started', card.started && formatDay(card.started)],
    ['Updated', !card.signed && card.updated && formatInstant(card.updated)],
    ['Done', card.done && formatDay(card.done)],
  ].filter(([, day]) => day);
  return (
    <>
      <Modal.Header className="kb-dlg-head">
        <Group gap={8} wrap="nowrap" className="kb-dlg-meta">
          {/* On a phone the card is the whole screen: Back leaves it (MI-81). */}
          {phone && (
            <ActionIcon variant="subtle" color="gray" aria-label="Back" title="Back" className="kb-flex-none" onClick={closeDialog}>
              <IconArrowLeft size={18} />
            </ActionIcon>
          )}
          {/* A click copies its key, for an agent (MI-67). */}
          <UnstyledButton className="kb-key kb-key-copy" title="Copy the key" aria-label={`${card.key}: copy the key`} onClick={() => copy(card.key, card.key, 'the key')} data-autofocus>
            {card.key}
          </UnstyledButton>
          <TagBadge card={card} />
          {/* How its title and text stand, as a document's do, and the way back beside it (MI-49). */}
          {writable && (
            <Text size="xs" c={saving.status === 'conflict' || saving.status === 'error' ? 'red' : 'dimmed'} className="kb-card-save"
              data-status={saving.status !== 'saved' ? saving.status : undefined}
              role="status"
            >
              {SAVE_STATUS[saving.status]}
            </Text>
          )}
          {!phone && (
            <Button
              variant="subtle"
              size="compact-xs"
              className="kb-flex-none"
              onClick={() => {
                setVersions(true);
                onEditing(true);
              }}
            >
              Versions
            </Button>
          )}
          <Box className="kb-spacer" />
          <Select
            aria-label="Status"
            size="xs"
            className="kb-card-column"
            data={statusData()}
            value={card.status}
            disabled={!canWrite()}
            allowDeselect={false}
            onChange={async (status) => {
              if (!status || status === card.status) return;
              // Into Waiting, whom it waits on (MI-72); it stays where it is if that is called off.
              const waitingOn = status === 'waiting' ? await askWaitingOn([card]) : undefined;
              if (waitingOn === null) return;
              await patchCard(card.key, { status, ...(waitingOn !== undefined ? { waitingOn } : {}) });
            }}
          />
          <CardMenu
            card={card}
            part={part}
            onPart={showPart}
            phone={phone}
            onVersions={() => {
              setVersions(true);
              onEditing(true);
            }}
          />
          {!phone && <CloseButton aria-label="Close" onClick={closeDialog} />}
        </Group>
      </Modal.Header>
      <Modal.Body>
        <Box className="kb-dlg-cols" data-side={!phone || undefined}>
          <Box className="kb-dlg-main">
            {saving.status === 'conflict' && (
              <Alert color="orange" variant="light" mb="sm" title="This card was changed elsewhere">
                <Text size="sm">Someone, or an agent, saved it after you opened it, so your change is not saved. Keep one of the two.</Text>
                <Group gap="xs" mt="xs">
                  <Button size="xs" variant="default" onClick={saving.loadTheirs}>
                    Load theirs
                  </Button>
                  <Button size="xs" color="orange" onClick={saving.keepMine}>
                    Keep mine
                  </Button>
                </Group>
              </Alert>
            )}
            <NextMove
              {...cardMove(card, {
                label: (id) => columns().find((c) => c.id === id)?.label ?? id,
                owner: isOwner(),
                openReview: (number) => {
                  leaveCard();
                  go(state.projectId, 'review', number);
                },
              })}
            />
            {card.status === 'proposed' && <Proposed card={card} />}
            <InlineTitle card={card} onEditing={onEditing} saving={saving} />
            {phone && card.group && (
              <Text size="sm" c="dimmed" mt={2}>
                {card.group}
              </Text>
            )}
            {phone && <CardDue card={card} mt={4} />}
            {waitingText(card) && (
              <Text size="sm" mt={6} className="kb-card-waiting">
                {waitingText(card)}
              </Text>
            )}
            {card.claim && <Claim card={card} />}
            <CardOverlaps card={card} />
            {card.workers?.length > 0 && (
              <Text size="xs" c="dimmed" mt={6}>
                Worked on by {card.workers.map((w) => `${w.harness} · ${w.model}`).join(', ')}
              </Text>
            )}
            {card.problems.length > 0 && (
              <Alert color="orange" variant="light" title="This card’s file needs attention" mt="sm">
                <ul className="kb-problems">
                  {card.problems.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
                <Text size="xs">Saving the card here rewrites it as shown. Fields the board does not know are kept.</Text>
              </Alert>
            )}
            <InlineBody card={card} onEditing={onEditing} saving={saving} />
            <CardCriteria card={card} onEdit={writable ? () => showPart('checklist') : undefined} />
            <CardScope card={card} />
            {phone && <CardBlockers card={card} />}
            {phone && <CardAdrs card={card} />}
            {phone && <CardEntities card={card} />}
            <CardReviews card={card} />
            <CardTrail card={card} />
            {card.links > 0 && <CardLinks card={card} />}
            <CardComments card={card} />
          </Box>
          {!phone && <CardSide card={card} onEdit={writable ? showPart : undefined} />}
        </Box>
        {/* In sight from the start, at the dialog's foot however long the card (MI-67). */}
        <Group gap="xs" wrap="nowrap" justify="space-between" className="kb-dlg-foot">
          <Signature
            signed={card.signed}
            label="Last change"
            more={
              days.length > 0 && (
                <dl className="kb-sig kb-sig-days">
                  {days.map(([label, day]) => (
                    <Fragment key={label}>
                      <dt>{label}</dt>
                      <dd>{day}</dd>
                    </Fragment>
                  ))}
                </dl>
              )
            }
          />
          <Button variant="subtle" size="xs" onClick={() => showOnBoard(card.key)}>
            Show on the board
          </Button>
        </Group>
        {versions && (
          <CardVersions
            card={card}
            onClose={() => {
              setVersions(false);
              onEditing(false);
            }}
          />
        )}
      </Modal.Body>
    </>
  );
}

/** When it is due, how often it repeats and the card it follows, in one line; nothing where it has none. */
function CardDue({ card, mt }) {
  if (!card.due && !card.repeat && !card.follows) return null;
  return (
    <Text size="sm" mt={mt} className="kb-card-due" data-due={dueState(card) ?? undefined}>
      {[
        card.due && `${dueState(card) === 'late' ? 'Late: was due' : 'Due'} ${formatDay(card.due)}`,
        card.repeat && `repeats ${repeatText(card.repeat)}`,
        card.follows && `follows ${card.follows}`,
      ]
        .filter(Boolean)
        .join(' · ')}
    </Text>
  );
}

/** One of the column's parts: its name, the pencil that opens its editor, and what it holds. */
function SidePart({ label, onEdit, children }) {
  return (
    <Box className="kb-side-part">
      <Group gap={4} wrap="nowrap" justify="space-between" mb={2}>
        <Text size="xs" fw={700} c="dimmed" tt="uppercase">
          {label}
        </Text>
        {onEdit && (
          <ActionIcon variant="subtle" color="gray" size="sm" aria-label={`Change: ${label}`} title="Change" onClick={onEdit}>
            <IconPencil size={14} />
          </ActionIcon>
        )}
      </Group>
      {children}
    </Box>
  );
}

const none = (words) => (
  <Text size="sm" c="dimmed">
    {words}
  </Text>
);

/**
 * The column on the right of a card's dialog (MI-81): its properties, in sight even while they
 * are empty, each changed in the dialog its pencil opens. A phone has no room for it: there the
 * card's body shows them and the ⋮ menu changes them.
 */
function CardSide({ card, onEdit }) {
  const edit = (id) => onEdit && (() => onEdit(id));
  const waits = (card.blockedBy ?? []).length > 0 || (card.blocks ?? []).length > 0;
  return (
    <Stack component="aside" gap="md" className="kb-dlg-side" aria-label="Its properties">
      <SidePart label="Tag and group" onEdit={edit('tags')}>
        {card.tag ? <TagBadge card={card} /> : none('No tag')}
        {card.group ? (
          <Text size="sm" mt={4} className="kb-card-group">
            {card.group}
          </Text>
        ) : (
          none('No group')
        )}
      </SidePart>
      <SidePart label="Due and repeat" onEdit={edit('due')}>
        {card.due || card.repeat || card.follows ? <CardDue card={card} /> : none('No due day')}
      </SidePart>
      <SidePart label="Waits on" onEdit={edit('blockers')}>
        {waits ? <CardBlockers card={card} side /> : none('No card')}
      </SidePart>
      <SidePart label="Decisions" onEdit={edit('decisions')}>
        {(card.adrs ?? []).length > 0 ? <CardAdrs card={card} side /> : none('None')}
      </SidePart>
      <SidePart label="Entities" onEdit={edit('entities')}>
        {(card.entities ?? []).length > 0 ? <CardEntities card={card} side /> : none('None')}
      </SidePart>
    </Stack>
  );
}

/** A card an agent proposed: the people's word on it, Accept or Set aside (MI-53). */
function Proposed({ card }) {
  return (
    <Alert color="violet" variant="light" mb="sm" icon={<IconRobot size={18} />} title="An agent proposed this card">
      {canWrite() ? (
        <Group gap="xs" justify="space-between">
          <Text size="xs">Accept takes it into To do; Set aside deletes it, and {linked('Settings → Deleted')} brings it back.</Text>
          <Group gap="xs">
            <Button size="xs" onClick={() => acceptCard(card.key)}>
              Accept
            </Button>
            <Button size="xs" variant="default" onClick={() => setCardAside(card.key)}>
              Set aside
            </Button>
          </Group>
        </Group>
      ) : (
        <Text size="xs">Its project’s people accept it or set it aside.</Text>
      )}
    </Alert>
  );
}

/**
 * The live cards that touch what this one touches (MI-110): while it waits to be taken or is being
 * worked on, so that the owner can put one after the other (Waits on).
 */
function CardOverlaps({ card }) {
  if (card.status === 'done' || card.status === 'proposed') return null;
  const overlaps = overlapsOf(card, state.cards);
  if (!overlaps.length) return null;
  return (
    <Alert color="orange" variant="light" mt="sm" title="Touches what a card being worked on touches" className="kb-card-overlaps">
      <Stack gap={2}>
        {overlaps.map((o) => (
          <Text key={o.key} size="xs">
            <Anchor component="button" type="button" size="xs" onClick={() => openCard(o.key)}>
              {o.key} {o.title}
            </Anchor>
            {o.holder ? ` (${o.holder}${o.branch ? `, ${o.branch}` : ''})` : ''}: {[...(o.paths ?? []), ...(o.entities ?? [])].join(', ')}
          </Text>
        ))}
      </Stack>
    </Alert>
  );
}

/** What it touches in the repository (MI-110), its paths and globs. */
function CardScope({ card }) {
  if (!card.scope?.length) return null;
  return (
    <Box mt="md" className="kb-card-scope">
      <Text size="xs" fw={700} c="dimmed" tt="uppercase" mb={4}>
        Touches
      </Text>
      <Group gap={6}>
        {card.scope.map((path) => (
          <Badge key={path} size="sm" variant="default" radius="sm" ff="monospace" tt="none">
            {path}
          </Badge>
        ))}
      </Group>
    </Box>
  );
}

/** An agent session holds the card while it works on it; anyone who may change it lets it go. */
function Claim({ card }) {
  const [busy, setBusy] = useState(false);
  const { holder, note, at, by, branch, worktree } = card.claim;
  return (
    <Alert color="violet" variant="light" mt="sm" icon={<IconRobot size={18} />} title={`An agent is on it: ${holder}`}>
      <Group gap="xs" justify="space-between" wrap="nowrap">
        <Box>
          <Text size="xs">
            {[note, by && `for ${by}`, `since ${formatInstant(at)}`].filter(Boolean).join(' · ')}. Other sessions leave the card alone until it is done or let go.
          </Text>
          {(branch || worktree || card.pull) && (
            <Group gap="xs" mt={4} wrap="wrap" className="kb-claim-where">
              <BranchName branch={branch} worktree={worktree} />
              <PullBadges pull={card.pull} />
            </Group>
          )}
        </Box>
        {canWrite() && (
          <Button
            size="compact-xs"
            variant="default"
            className="kb-flex-none"
            loading={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await api('DELETE', `${projectUrl()}/cards/${encodeURIComponent(card.key)}/claim`);
                await reloadProject();
              } catch (err) {
                toast(message(err));
              } finally {
                setBusy(false);
              }
            }}
          >
            Let it go
          </Button>
        )}
      </Group>
    </Alert>
  );
}

/**
 * Its checklist, what done means for it: lines to tick, here or by an agent (marked), before it
 * goes to Done; an agent cannot move it there while one is open. Its pencil changes the lines.
 */
function CardCriteria({ card, onEdit }) {
  const criteria = card.criteria ?? [];
  if (!criteria.length) {
    // Nothing shows that a card can have one, so its body offers it (MI-81).
    return onEdit ? (
      <Button mt="md" variant="subtle" color="gray" size="compact-sm" leftSection={<IconChecklist size={15} />} className="kb-card-criteria-add" onClick={onEdit}>
        Add a checklist
      </Button>
    ) : null;
  }
  const toggle = (i, done) => patchCard(card.key, { criteria: criteria.map((c, j) => ({ text: c.text, done: j === i ? done : c.done })) });
  return (
    <Box mt="md" className="kb-card-criteria-list">
      <Group gap={4} mb={4}>
        <Text size="xs" fw={700} c="dimmed" tt="uppercase">
          Checklist · {criteria.filter((c) => c.done).length}/{criteria.length}
        </Text>
        {onEdit && (
          <ActionIcon variant="subtle" color="gray" size="sm" aria-label="Change: Checklist" title="Change" onClick={onEdit}>
            <IconPencil size={14} />
          </ActionIcon>
        )}
      </Group>
      <Stack gap={4}>
        {criteria.map((c, i) => (
          <Group key={`${i}:${c.text}`} gap={6} wrap="nowrap">
            <Checkbox size="xs" checked={c.done} disabled={!canWrite()} aria-label={c.text} onChange={(e) => toggle(i, e.currentTarget.checked)} />
            <Text size="sm" className="kb-grow" td={c.done ? 'line-through' : undefined} c={c.done ? 'dimmed' : undefined}>
              {c.text}
            </Text>
            {c.done && c.via === 'mcp' && (
              <Box className="kb-card-claim kb-flex-none" title="An agent ticked it">
                <IconRobot size={13} />
              </Box>
            )}
          </Group>
        ))}
      </Stack>
    </Box>
  );
}

/** The cards it waits on, done first (an agent does not take it until they are), and those that wait on it. */
function CardBlockers({ card, side }) {
  const blockedBy = card.blockedBy ?? [];
  const blocks = card.blocks ?? [];
  if (!blockedBy.length && !blocks.length) return null;
  const label = (status) => columns().find((c) => c.id === status)?.label ?? status;
  return (
    <Box mt={side ? undefined : 'md'} className="kb-card-blockers">
      {blockedBy.length > 0 && (
        <>
          {!side && (
            <Text size="xs" fw={700} c="dimmed" tt="uppercase" mb={4}>
              Waits on
            </Text>
          )}
          <Stack gap={4}>
            {blockedBy.map((b) => (
              <Group key={b.key} gap={8} wrap="nowrap">
                <Anchor component="button" type="button" size="sm" className="kb-flex-none" onClick={() => openCard(b.key)}>
                  {b.key}
                </Anchor>
                <Text size="sm" truncate="end" className="kb-grow">
                  {b.title}
                </Text>
                <Badge size="xs" variant="light" radius="sm" color={b.status === 'done' ? 'green' : 'orange'} className="kb-flex-none">
                  {label(b.status)}
                </Badge>
              </Group>
            ))}
          </Stack>
        </>
      )}
      {blocks.length > 0 && (
        <Text size="xs" c="dimmed" mt={side && !blockedBy.length ? undefined : 'xs'}>
          Waiting on it:{' '}
          {blocks.map((key, i) => (
            <Fragment key={key}>
              {i > 0 && ', '}
              <Anchor component="button" type="button" size="xs" onClick={() => openCard(key)}>
                {key}
              </Anchor>
            </Fragment>
          ))}
        </Text>
      )}
    </Box>
  );
}

/** The decisions (ADRs) the card carries out (its editor links one more). */
function CardAdrs({ card, side }) {
  const adrs = card.adrs ?? [];
  if (!adrs.length) return null;
  const open = (number) => {
    leaveCard();
    go(state.projectId, 'adr', number);
  };
  return (
    <Box mt={side ? undefined : 'md'} className="kb-card-adrs">
      {!side && (
        <Text size="xs" fw={700} c="dimmed" tt="uppercase" mb={4}>
          Decisions it carries out
        </Text>
      )}
      <Stack gap={4}>
        {adrs.map((a) => (
          <Group key={a.number} gap={8} wrap="nowrap">
            <Anchor component="button" type="button" size="sm" className="kb-flex-none" onClick={() => open(a.number)}>
              {a.key}
            </Anchor>
            <Text size="sm" truncate="end" className="kb-grow">
              {a.title}
            </Text>
            <AdrBadge adr={{ status: a.status }} size="xs" />
          </Group>
        ))}
      </Stack>
    </Box>
  );
}

/**
 * The entities the card is about (MI-87), the project's concepts: each opens its page (its editor
 * names them), with the fields of it the card carries out under it (MI-89).
 */
function CardEntities({ card, side }) {
  const entities = card.entities ?? [];
  if (!entities.length) return null;
  const carried = (id) => (card.carriesOut ?? []).find((x) => x.entity === id)?.fields ?? [];
  const open = (id) => {
    leaveCard();
    go(state.projectId, 'entity', id);
  };
  return (
    <Box mt={side ? undefined : 'md'} className="kb-card-entities">
      {!side && (
        <Text size="xs" fw={700} c="dimmed" tt="uppercase" mb={4}>
          Entities it is about
        </Text>
      )}
      <Stack gap={4}>
        {entities.map((e) => (
          <Box key={e.id}>
            <Group gap={8} wrap="nowrap">
              <Anchor component="button" type="button" size="sm" truncate="end" title={e.line || undefined} onClick={() => open(e.id)}>
                {e.name}
              </Anchor>
              {e.kind && (
                <Text size="xs" c="dimmed" className="kb-flex-none">
                  {e.kind}
                </Text>
              )}
            </Group>
            {carried(e.id).length > 0 && (
              <Text size="xs" c="dimmed" className="kb-card-fields">
                Carries out: {carried(e.id).map((f) => f.name).join(', ')}
              </Text>
            )}
          </Box>
        ))}
      </Stack>
    </Box>
  );
}

/**
 * The code reviews that looked at the card (a reviewed card goes to Done once their findings
 * are triaged), and the findings it was made for.
 */
function CardReviews({ card }) {
  const reviews = card.reviews ?? [];
  const findings = card.findings ?? [];
  if (!reviews.length && !findings.length) return null;
  const open = (number) => {
    leaveCard();
    go(state.projectId, 'review', number);
  };
  return (
    <Box mt="md" className="kb-card-reviews">
      <Text size="xs" fw={700} c="dimmed" tt="uppercase" mb={4}>
        Code reviews
      </Text>
      <Stack gap={4}>
        {reviews.map((r) => (
          <Group key={r.number} gap={8} wrap="nowrap">
            <Anchor component="button" type="button" size="sm" className="kb-flex-none" onClick={() => open(r.number)}>
              {r.key}
            </Anchor>
            <Text size="sm" truncate="end" className="kb-grow">
              {r.title}
            </Text>
            {r.untriaged > 0 ? (
              <Badge size="xs" variant="light" color="yellow" radius="sm" className="kb-flex-none">
                {r.untriaged} to triage
              </Badge>
            ) : (
              <Text size="xs" c="dimmed" className="kb-flex-none">
                triaged
              </Text>
            )}
          </Group>
        ))}
        {findings.map((f) => (
          <Group key={f.ref} gap={8} wrap="nowrap">
            <Text size="sm" c="dimmed" className="kb-flex-none">
              Made for
            </Text>
            <Anchor component="button" type="button" size="sm" className="kb-flex-none" onClick={() => open(f.review)}>
              {f.ref}
            </Anchor>
            <SeverityBadge severity={f.severity} size="xs" />
            <Text size="sm" truncate="end" className="kb-grow">
              {f.title}
            </Text>
          </Group>
        ))}
      </Stack>
    </Box>
  );
}

/** The card's thread: the owner, the members and their agents, oldest first. */
function CardComments({ card }) {
  const [comments, setComments] = useState(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const url = `${projectUrl()}/cards/${encodeURIComponent(card.key)}/comments`;
  const load = () =>
    api('GET', url)
      .then(({ comments: found }) => setComments(found))
      .catch(() => setComments([]));
  useEffect(() => {
    load();
  }, [card.key, card.comments]);
  const send = async () => {
    if (!text.trim() || sending) return;
    setSending(true);
    try {
      await api('POST', url, { body: text });
      setText('');
      await load();
    } catch (err) {
      toast(message(err));
    } finally {
      setSending(false);
    }
  };
  const remove = async (id) => {
    try {
      await api('DELETE', `${url}/${id}`);
      await load();
    } catch (err) {
      toast(message(err));
    }
  };
  return (
    <Box mt="lg" className="kb-comments">
      <Text size="xs" fw={700} c="dimmed" tt="uppercase" mb={6}>
        Comments{comments?.length ? ` · ${comments.length}` : ''}
      </Text>
      <Stack gap="xs">
        {comments?.map((c) => (
          <Paper key={c.id} withBorder p="xs" radius="md" className="kb-comment" data-agent={c.agent || undefined}>
            <Group gap={6} mb={2} wrap="nowrap">
              <Text size="xs" fw={600} truncate="end">
                {c.author}
              </Text>
              {c.agent && (
                <Badge size="xs" variant="light" color="violet" leftSection={<IconRobot size={10} />}>
                  agent
                </Badge>
              )}
              <Signature signed={c.signed} label="Comment">
                <Text size="xs" c="dimmed">
                  {formatInstant(c.at)}
                </Text>
              </Signature>
              <Box className="kb-spacer" />
              {c.you && (
                <ActionIcon size="sm" variant="subtle" color="gray" aria-label="Delete the comment" onClick={() => remove(c.id)}>
                  <IconTrash size={14} />
                </ActionIcon>
              )}
            </Group>
            {/* markdown() escapes the text first and allows only a small, safe subset. */}
            <Typography className="kb-comment-body">
              <div dangerouslySetInnerHTML={{ __html: markdown(c.body, { headingOffset: 3 }) }} />
            </Typography>
          </Paper>
        ))}
        {comments && !comments.length && (
          <Text size="sm" c="dimmed">
            No comments yet. Questions to and from the agent, and notes on the work, go here.
          </Text>
        )}
      </Stack>
      {canWrite() && (
        <Box mt="sm">
          <Textarea
            aria-label="New comment"
            placeholder="Write a comment: Markdown, Ctrl+Enter sends"
            autosize
            minRows={2}
            maxRows={10}
            value={text}
            onChange={(e) => setText(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                send();
              }
            }}
          />
          <Group justify="flex-end" mt={6}>
            <Button size="xs" onClick={send} loading={sending} disabled={!text.trim()}>
              Comment
            </Button>
          </Group>
        </Box>
      )}
    </Box>
  );
}

const PULL_ICONS = { open: IconGitPullRequest, merged: IconGitMerge, closed: IconGitPullRequestClosed };
const PULL_COLORS = { open: 'green', merged: 'violet', closed: 'red' };

/** The commits and pull requests on GitHub that name the card, the latest first. */
function CardLinks({ card }) {
  const [links, setLinks] = useState(null);
  useEffect(() => {
    let gone = false;
    api('GET', `${projectUrl()}/cards/${encodeURIComponent(card.key)}/links`)
      .then(({ links: found }) => !gone && setLinks(found))
      .catch(() => !gone && setLinks([]));
    return () => {
      gone = true;
    };
  }, [card.key, card.links]);
  if (!links?.length) return null;
  return (
    <Box mt="md" className="kb-links">
      <Text size="xs" fw={700} c="dimmed" tt="uppercase" mb={4}>
        On GitHub
      </Text>
      <Stack gap={4}>
        {links.map((l) => {
          const pull = l.kind === 'pull';
          const Icon = pull ? (PULL_ICONS[l.state] ?? IconGitPullRequest) : IconGitCommit;
          return (
            <Group key={`${l.repo}:${l.kind}:${l.ref}`} gap={8} wrap="nowrap" className="kb-link">
              <Icon size={15} color={pull ? `var(--mantine-color-${PULL_COLORS[l.state] ?? 'gray'}-6)` : undefined} />
              <a href={l.url} target="_blank" rel="noopener noreferrer" className="kb-link-ref">
                {pull ? `#${l.ref}` : l.ref.slice(0, 7)}
              </a>
              <Text size="sm" truncate="end" className="kb-link-title" title={l.title}>
                {l.title}
              </Text>
              {pull && (l.draft || l.checks) && l.state === 'open' && (
                <Text size="xs" c={l.checks === 'failing' ? 'red' : 'dimmed'} className="kb-flex-none">
                  {[l.draft && 'draft', l.checks && `checks ${l.checks}`].filter(Boolean).join(' · ')}
                </Text>
              )}
              <Text size="xs" c="dimmed" className="kb-link-meta">
                {[l.author, formatInstant(l.at)].filter(Boolean).join(' · ')}
              </Text>
            </Group>
          );
        })}
      </Stack>
    </Box>
  );
}

function CardForm({ d }) {
  const isNew = d.mode === 'new';
  const [values, setValues] = useState(() => ({
    title: d.draft.title,
    tag: d.draft.tag,
    status: d.draft.status,
    group: d.draft.group,
    due: d.draft.due ?? '',
    repeat: d.draft.repeat ?? null,
    criteria: (d.draft.criteria ?? []).map((c) => c.text).join('\n'),
    scope: (d.draft.scope ?? []).join('\n'),
    body: d.draft.body,
  }));
  const [saving, setSaving] = useState(false);
  const [titleError, setTitleError] = useState(null);
  const set = (field) => (value) => setValues((v) => ({ ...v, [field]: value ?? '' }));
  const groups = [...new Set(state.cards.map((c) => c.group).filter(Boolean))].sort();

  const save = async () => {
    if (saving) return;
    if (!values.title.trim()) {
      setTitleError('Give the card a title (up to 300 characters).');
      return;
    }
    setSaving(true);
    try {
      // One criterion a line; a line kept keeps its tick.
      const before = cardByKey(d.key)?.criteria ?? [];
      const criteria = values.criteria
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .map((text) => ({ text, done: before.some((c) => c.text === text && c.done) }));
      // One path or glob a line (MI-110).
      const scope = [...new Set(values.scope.split('\n').map((line) => line.trim()).filter(Boolean))];
      const fields = { ...values, criteria, scope };
      if (isNew) {
        const { card } = await api('POST', `${projectUrl()}/cards`, fields);
        if (!cardByKey(card.key)) state.cards.push(card);
        // The new card at its address, over the view it was made from.
        openCard(card.key);
        toast(`Created ${card.key}`);
      } else {
        const original = cardByKey(d.key);
        const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
        const kept = (list) => (list ?? []).map((c) => ({ text: c.text, done: c.done }));
        const patch = Object.fromEntries(Object.entries(fields).filter(([k, v]) => !(k === 'criteria' ? same(kept(original?.criteria), v) : same(original?.[k], v))));
        if (Object.keys(patch).length) {
          const { card } = await api('PATCH', `${projectUrl()}/cards/${encodeURIComponent(d.key)}`, { ...patch, base: original?.updated });
          Object.assign(cardByKey(d.key) ?? {}, card);
        }
        state.dialog = { mode: 'view', key: d.key };
      }
      render();
    } catch (err) {
      toast(message(err));
      setSaving(false);
      if (err.message === 'card_changed') {
        await reloadProject();
        state.dialog = { mode: 'view', key: d.key };
        render();
      }
    }
  };
  const cancel = () => {
    if (isNew) closeDialog();
    else {
      state.dialog = { mode: 'view', key: d.key };
      render();
    }
  };

  return (
    <>
      <Modal.Header className="kb-dlg-head">
        <Group gap={8} wrap="nowrap" className="kb-dlg-meta">
          <Text className="kb-key">{isNew ? 'New card' : d.key}</Text>
          <Box className="kb-spacer" />
          <CloseButton aria-label="Close" onClick={closeDialog} />
        </Group>
      </Modal.Header>
      <Modal.Body>
        <Title order={2} id="card-title" className="kb-sr">
          {isNew ? 'New card' : `Edit ${d.key}`}
        </Title>
        <Stack gap="sm">
          <TextInput
            label="Title"
            data-autofocus
            maxLength={300}
            autoComplete="off"
            value={values.title}
            error={titleError}
            onChange={(e) => {
              setTitleError(null);
              set('title')(e.currentTarget.value);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                save();
              }
            }}
          />
          <Group grow align="flex-start" className="kb-form-row">
            <Select
              label="Tag"
              placeholder="No tag"
              clearable
              data={(state.project?.tags ?? []).map((t) => ({ value: t.id, label: t.label }))}
              value={values.tag || null}
              onChange={set('tag')}
            />
            <Select label="Status" data={statusData()} value={values.status} allowDeselect={false} onChange={(v) => v && set('status')(v)} />
            <Autocomplete label="Group" maxLength={120} autoComplete="off" data={groups} value={values.group} onChange={set('group')} />
          </Group>
          <Group grow align="flex-start" className="kb-form-row">
            <TextInput label="Due" type="date" value={values.due} onChange={(e) => set('due')(e.currentTarget.value)} />
            <Select
              label="Repeats"
              description="Done, it makes the next card"
              data={[
                { value: '', label: 'Never' },
                { value: 'day', label: 'Every … days' },
                { value: 'week', label: 'Every … weeks' },
                { value: 'month', label: 'Every … months' },
              ]}
              value={values.repeat?.unit ?? ''}
              allowDeselect={false}
              onChange={(unit) => setValues((v) => ({ ...v, repeat: unit ? { every: v.repeat?.every ?? 1, unit } : null }))}
            />
            <NumberInput
              label="Every"
              min={1}
              max={365}
              allowDecimal={false}
              disabled={!values.repeat}
              value={values.repeat?.every ?? 1}
              onChange={(every) => setValues((v) => (v.repeat ? { ...v, repeat: { ...v.repeat, every: Math.min(365, Math.max(1, Number(every) || 1)) } } : v))}
            />
          </Group>
          <Textarea
            label="Checklist"
            description="Optional. One line each: what has to be true for it to be done. An agent ticks them, and finishes it once all are ticked."
            autosize
            minRows={2}
            maxRows={8}
            value={values.criteria}
            onChange={(e) => set('criteria')(e.currentTarget.value)}
          />
          <Textarea
            label="Touches"
            description="Optional. One path or glob of the repository a line (web/Sidebar.jsx, cloud/migrations/**): a session that takes a card touching the same is warned."
            autosize
            minRows={1}
            maxRows={8}
            ff="monospace"
            value={values.scope}
            onChange={(e) => set('scope')(e.currentTarget.value)}
          />
          <Textarea
            label="Details"
            description="Markdown: lists, - [ ] boxes, `code`, **bold**, [links](https://…). Ctrl+Enter saves."
            autosize
            minRows={10}
            maxRows={22}
            className="kb-details"
            value={values.body}
            onChange={(e) => set('body')(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                save();
              }
            }}
          />
        </Stack>
        <Group gap="xs" mt="lg" justify="flex-end">
          <Button variant="default" size="xs" onClick={cancel}>
            Cancel
          </Button>
          <Button size="xs" onClick={save} loading={saving}>
            {isNew ? 'Create card' : 'Save'}
          </Button>
        </Group>
      </Modal.Body>
    </>
  );
}
