import { ActionIcon, Alert, Badge, Box, Button, Center, Chip, FileButton, Group, Loader, PasswordInput, Stack, Tabs, Text, Textarea, TextInput, Title, Tooltip } from '@mantine/core';
import { IconCopy, IconDownload, IconEye, IconEyeOff, IconFile, IconKey, IconLock, IconNotes, IconPlus, IconTrash, IconVariable } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import {
  addVaultFiles,
  canWrite,
  checkEnvList,
  checkPassphrase,
  clampIndex,
  cloud,
  copySecret,
  dotenv,
  downloadVaultFile,
  encryptWaitingFiles,
  ENV_MIN_PASSPHRASE,
  FILE_MAX,
  filledNotes,
  filledRows,
  formatInstant,
  formatSize,
  importDotenv,
  lockVault,
  newEnvList,
  newPassphrase,
  openVault,
  plural,
  render,
  renewVaultKeys,
  saveVault,
  sharedProject,
  showVaultProblem,
  startVault,
  state,
  toast,
  touchVault,
  unlockVault,
  vault,
} from './legacy.js';
import { useBoardState } from './store.js';

const TABS = ['vars', 'files', 'notes'];

/**
 * The project's vault, a page: locked, new, or open with its variables, files and notes, all
 * encrypted in this window before they are saved (web/legacy.js does the cryptography). Changes
 * wait for Save.
 */
export function VaultView({ tab }) {
  const board = useBoardState();
  const d = board.vault;
  useEffect(() => {
    if (!state.vault || state.vault.projectId !== state.projectId) openVault(state.projectId, TABS.includes(tab) ? tab : 'vars');
  }, [board.projectId]);
  useEffect(() => {
    if (d && TABS.includes(tab) && d.tab !== tab && !d.importing) {
      d.tab = tab;
      render();
    }
  }, [tab]);

  if (!d || d.projectId !== board.projectId || d.phase === 'loading') {
    return (
      <Center py={80}>
        <Loader size="sm" />
      </Center>
    );
  }
  const change = (patch) => {
    Object.assign(d, patch);
    render();
  };
  const open = d.phase === 'open';
  return (
    <Box
      className="kb-vault"
      // Working with the vault keeps it unlocked; files dropped on it are added to it.
      onClickCapture={touchVault}
      onInputCapture={touchVault}
      onDragOver={(e) => {
        if (!open || d.importing || d.busy || !e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }}
      onDrop={(e) => {
        if (!open || d.importing || d.busy) return;
        e.preventDefault();
        addVaultFiles(d, [...e.dataTransfer.files]);
      }}
      onKeyDown={(e) => {
        if (open && !d.importing && (e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'Enter')) {
          e.preventDefault();
          saveVault(d);
        }
      }}
    >
      <Group className="kb-intro" justify="space-between" align="flex-end" gap="sm">
        <Box>
          <Title order={1} className="kb-title">
            Vault
          </Title>
          <Text c="dimmed" size="sm" className="kb-desc">
            {board.project?.name} · encrypted in this window, the server holds only ciphertext
          </Text>
        </Box>
        {open && (
          <Group gap="xs">
            <Button size="xs" variant="default" leftSection={<IconLock size={14} />} onClick={lockVault} disabled={d.busy}>
              Lock
            </Button>
            <Button size="xs" variant="default" onClick={() => change({ phase: 'passphrase', renew: false })} disabled={d.busy}>
              Change passphrase
            </Button>
            {cloud.on && (
              <Tooltip label="Encrypt everything again with a new key, for when someone left the project">
                <Button size="xs" variant="default" leftSection={<IconKey size={14} />} onClick={() => change({ phase: 'passphrase', renew: true })} disabled={d.busy}>
                  New key
                </Button>
              </Tooltip>
            )}
            <Button size="xs" onClick={() => saveVault(d)} loading={d.busy}>
              Save
            </Button>
          </Group>
        )}
      </Group>
      {d.phase === 'locked' && <Unlock d={d} />}
      {(d.phase === 'new' || d.phase === 'passphrase') && <Passphrase d={d} />}
      {open && <OpenVault d={d} change={change} />}
    </Box>
  );
}

/**
 * The passphrase fields in a form of their own, under a hidden user name for this vault: a
 * password manager keeps the passphrase as the vault's, apart from the account's password,
 * and never puts the account's email in another field of the page.
 */
function PassphraseForm({ d, onSubmit, children }) {
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
      noValidate
    >
      <input type="text" hidden readOnly tabIndex={-1} autoComplete="username" value={`vault:${d.projectId}`} />
      {children}
    </form>
  );
}

function Unlock({ d }) {
  const [pass, setPass] = useState('');
  return (
    <Box className="kb-vault-panel">
      <Text size="sm" c="dimmed" mb="sm">
        The vault is encrypted. Unlock it with the passphrase it was saved with.
      </Text>
      <PassphraseForm d={d} onSubmit={() => pass && unlockVault(d, pass)}>
        <PasswordInput
          label="Passphrase"
          description="It stays unlocked in this window until Lock, or 15 minutes after its last use."
          autoComplete="current-password"
          data-autofocus
          autoFocus
          value={pass}
          onChange={(e) => setPass(e.currentTarget.value)}
        />
        <Group mt="md">
          <Button type="submit" loading={d.busy} disabled={!pass}>
            Unlock
          </Button>
        </Group>
      </PassphraseForm>
    </Box>
  );
}

function Passphrase({ d }) {
  const isNew = d.phase === 'new';
  const shared = sharedProject(d.projectId);
  const [first, setFirst] = useState('');
  const [second, setSecond] = useState('');
  const [visible, setVisible] = useState(false);
  const go = () => {
    const problem =
      checkPassphrase(first, second) ||
      (shared && vault.passphrase && first === vault.passphrase ? 'This project is shared: give its vault a passphrase of its own, not the one of your other vaults.' : '');
    if (problem) toast(problem);
    else if (isNew) startVault(d, first);
    else if (d.renew) renewVaultKeys(d, first);
    else saveVault(d, first);
  };
  return (
    <Box className="kb-vault-panel">
      <Text size="sm" c="dimmed" mb="sm">
        {isNew
          ? 'This project has no vault yet. Its variables, files and notes are encrypted in this window with a passphrase before they are saved, so the server and its backups hold only ciphertext.'
          : d.renew
            ? 'Everything in the vault is encrypted again with a new key, under a new passphrase: someone who left the project cannot open it with what they knew. Change the secrets they saw too.'
            : 'The vault is saved as shown, with the new passphrase. Other projects keep theirs.'}
      </Text>
      <PassphraseForm d={d} onSubmit={go}>
        <Stack gap="sm">
          <PasswordInput
            label={isNew ? 'Passphrase' : 'New passphrase'}
            description={`At least ${ENV_MIN_PASSPHRASE} characters. It is not stored anywhere: without it the vault cannot be read again.`}
            autoComplete="new-password"
            autoFocus
            visible={visible}
            onVisibilityChange={setVisible}
            value={first}
            onChange={(e) => setFirst(e.currentTarget.value)}
          />
          <PasswordInput label="Again" autoComplete="new-password" visible={visible} onVisibilityChange={setVisible} value={second} onChange={(e) => setSecond(e.currentTarget.value)} />
        </Stack>
        {shared && !d.renew && (
          <Text size="xs" c="dimmed" mt="sm">
            This project is shared: its vault needs a passphrase of its own, which you give to its members over a safe channel (Signal, in person), not by email or chat.
          </Text>
        )}
        <Group mt="md" gap="xs">
          <Button type="submit" loading={d.busy}>
            {isNew ? 'Continue' : d.renew ? 'Encrypt again and save' : 'Save with new passphrase'}
          </Button>
          {!isNew && (
            <Button
              variant="default"
              disabled={d.busy}
              onClick={() => {
                Object.assign(d, { phase: 'open', renew: false });
                render();
              }}
            >
              Back
            </Button>
          )}
          {shared && (
            <Button
              variant="subtle"
              onClick={() => {
                const made = newPassphrase();
                setFirst(made);
                setSecond(made);
                setVisible(true);
                copySecret(made, 'Made a passphrase and copied it. Give it to the members over a safe channel.');
              }}
            >
              Make one
            </Button>
          )}
        </Group>
      </PassphraseForm>
    </Box>
  );
}

function OpenVault({ d, change }) {
  const board = useBoardState();
  const waiting = board.projectId === d.projectId ? board.files : [];
  const counts = { vars: d.lists.reduce((n, l) => n + filledRows(l), 0), files: d.files.length, notes: filledNotes(d) };
  return (
    <>
      {waiting.length > 0 && (
        <Alert color="orange" variant="light" mb="md" title={`${plural(waiting.length, 'file')} ${waiting.length === 1 ? 'waits' : 'wait'} in the vault’s inbox`}>
          <Text size="sm">{waiting.map((f) => f.name).join(', ')}. Sent sealed to this vault’s key: moving them in opens them here and keeps them in the vault.</Text>
          <Button size="xs" mt="xs" color="orange" loading={d.busy} onClick={() => encryptWaitingFiles(d)}>
            Move them into the vault
          </Button>
        </Alert>
      )}
      {!canWrite() && (
        <Alert color="gray" variant="light" mb="md">
          You can read this vault, not change it.
        </Alert>
      )}
      <Tabs
        value={d.tab}
        onChange={(next) => {
          change({ tab: next, importing: false, confirmDelete: false });
          history.replaceState(null, '', `#${encodeURIComponent(d.projectId)}/vault${next === 'vars' ? '' : `/${next}`}`);
        }}
        keepMounted={false}
      >
        <Tabs.List>
          <Tabs.Tab value="vars" leftSection={<IconVariable size={15} />} rightSection={<Badge size="xs" variant="light" color="gray">{counts.vars}</Badge>}>
            Variables
          </Tabs.Tab>
          <Tabs.Tab value="files" leftSection={<IconFile size={15} />} rightSection={<Badge size="xs" variant="light" color="gray">{counts.files}</Badge>}>
            Files
          </Tabs.Tab>
          <Tabs.Tab value="notes" leftSection={<IconNotes size={15} />} rightSection={<Badge size="xs" variant="light" color="gray">{counts.notes}</Badge>}>
            Notes
          </Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="vars" pt="lg">
          {d.importing ? <ImportDotenv d={d} change={change} /> : <Variables d={d} change={change} />}
        </Tabs.Panel>
        <Tabs.Panel value="files" pt="lg">
          <Files d={d} />
        </Tabs.Panel>
        <Tabs.Panel value="notes" pt="lg">
          <Notes d={d} change={change} />
        </Tabs.Panel>
      </Tabs>
    </>
  );
}

/** Chips to switch between a tab's items (lists or notes), and one to start another. */
function ItemChips({ items, current, label, count, onSelect, onAdd, addLabel, busy, aria }) {
  return (
    <Group gap={6} role="group" aria-label={aria} mb="sm">
      {items.map((item, i) => (
        <Chip key={i} size="xs" checked={i === current} onChange={() => onSelect(i)} variant="light">
          {label(item)}
          {count && <span className="kb-chip-count">{count(item)}</span>}
        </Chip>
      ))}
      <Button size="compact-xs" variant="subtle" leftSection={<IconPlus size={12} />} onClick={onAdd} disabled={busy}>
        {addLabel}
      </Button>
    </Group>
  );
}

const secret = { autoComplete: 'off', autoCapitalize: 'off', spellCheck: false };

/** A field of the vault as shown changes: drawn again, saved by Save. */
const edit = (item, key, value) => {
  item[key] = value;
  render();
};

function Variables({ d, change }) {
  const list = d.lists[d.current];
  const filled = filledRows(list);
  const listLabel = (l) => l.name.trim() || 'New list';
  const removeList = () => {
    d.lists.splice(d.current, 1);
    if (!d.lists.length) d.lists.push(newEnvList());
    change({ current: clampIndex(d.current, d.lists), confirmDelete: false });
    toast('List removed. Save to keep the change.');
  };
  const copyAll = () => {
    const { vars, problem, focus } = checkEnvList(list);
    if (problem) showVaultProblem(d, { tab: 'vars', current: d.current }, problem, focus);
    else copySecret(dotenv(vars), `Copied ${plural(vars.length, 'variable')} as .env`);
  };
  return (
    <Stack gap="sm" className="kb-vault-panel">
      <ItemChips
        items={d.lists}
        current={d.current}
        label={listLabel}
        count={filledRows}
        aria="Lists"
        busy={d.busy}
        addLabel="New list"
        onSelect={(i) => change({ current: i, confirmDelete: false })}
        onAdd={() => {
          d.lists.push(newEnvList());
          change({ current: d.lists.length - 1, confirmDelete: false });
          setTimeout(() => document.getElementById('env-list-name')?.focus(), 0);
        }}
      />
      <TextInput
        id="env-list-name"
        label="List name"
        placeholder="Production, Staging, Stripe test…"
        maxLength={80}
        autoComplete="off"
        value={list.name}
        onChange={(e) => edit(list, 'name', e.currentTarget.value)}
      />
      <Stack gap={6}>
        {list.rows.map((row, i) => {
          const n = i + 1;
          const name = row.name.trim() || `variable ${n}`;
          return (
            <Group key={i} gap={6} wrap="nowrap" align="flex-start" className="kb-env-row">
              <TextInput
                {...secret}
                aria-label={`Variable ${n} name`}
                data-env-row={i}
                placeholder="NAME"
                maxLength={200}
                className="kb-env-name kb-mono-input"
                value={row.name}
                onChange={(e) => edit(row, 'name', e.currentTarget.value)}
              />
              {row.shown ? (
                <Textarea
                  {...secret}
                  aria-label={`Variable ${n} value`}
                  placeholder="value"
                  autosize
                  minRows={1}
                  maxRows={8}
                  className="kb-grow kb-mono-input"
                  value={row.value}
                  onChange={(e) => edit(row, 'value', e.currentTarget.value)}
                />
              ) : (
                <TextInput aria-label={`Variable ${n} value, hidden`} readOnly className="kb-grow kb-env-mask" value={row.value ? '••••••••••••' : 'empty'} onClick={() => edit(row, 'shown', true)} />
              )}
              <Tooltip label={row.shown ? 'Hide' : 'Show'}>
                <ActionIcon variant="default" size={36} aria-label={row.shown ? `Hide ${name}` : `Show ${name}`} aria-pressed={row.shown} onClick={() => edit(row, 'shown', !row.shown)}>
                  {row.shown ? <IconEyeOff size={16} /> : <IconEye size={16} />}
                </ActionIcon>
              </Tooltip>
              <Tooltip label="Copy the value">
                <ActionIcon variant="default" size={36} aria-label={`Copy ${name}`} onClick={() => copySecret(row.value, `Copied the value of ${name}`)}>
                  <IconCopy size={16} />
                </ActionIcon>
              </Tooltip>
              <ActionIcon variant="subtle" color="gray" size={36} aria-label={`Remove ${name}`} onClick={() => (list.rows.splice(i, 1), render())}>
                <IconTrash size={16} />
              </ActionIcon>
            </Group>
          );
        })}
      </Stack>
      {d.confirmDelete ? (
        <Group gap="xs">
          <Text size="sm">
            Remove {list.name.trim() || 'this list'} and its {plural(filled, 'variable')}?
          </Text>
          <Button size="xs" variant="default" onClick={() => change({ confirmDelete: false })}>
            Keep
          </Button>
          <Button size="xs" color="red" onClick={removeList}>
            Remove
          </Button>
        </Group>
      ) : (
        <Group gap="xs">
          <Button
            size="xs"
            variant="default"
            leftSection={<IconPlus size={14} />}
            onClick={() => {
              list.rows.push({ name: '', value: '', shown: true });
              render();
              setTimeout(() => document.querySelector(`[data-env-row="${list.rows.length - 1}"]`)?.focus(), 0);
            }}
          >
            Add variable
          </Button>
          <Button size="xs" variant="default" onClick={() => change({ importing: true })}>
            Paste .env
          </Button>
          <Button size="xs" variant="default" onClick={copyAll}>
            Copy as .env
          </Button>
          <Box className="kb-spacer" />
          <Button size="xs" variant="subtle" color="red" onClick={() => (filled ? change({ confirmDelete: true }) : removeList())}>
            Remove list
          </Button>
        </Group>
      )}
      <Text size="xs" c="dimmed">
        Save keeps the changes. Ctrl+S saves.
      </Text>
    </Stack>
  );
}

function ImportDotenv({ d, change }) {
  const [text, setText] = useState('');
  const list = d.lists[d.current];
  return (
    <Stack gap="sm" className="kb-vault-panel">
      <Textarea
        {...secret}
        label={`Paste a .env file into ${list.name.trim() || 'the new list'}`}
        description="NAME=value lines; export, quotes and # comments are understood. A name already in the list takes the new value."
        placeholder="NAME=value"
        autosize
        minRows={8}
        autoFocus
        className="kb-mono-input"
        value={text}
        onChange={(e) => setText(e.currentTarget.value)}
      />
      <Group gap="xs">
        <Button size="xs" onClick={() => importDotenv(d, text)}>
          Add to list
        </Button>
        <Button size="xs" variant="default" onClick={() => change({ importing: false })}>
          Back
        </Button>
      </Group>
    </Stack>
  );
}

function Files({ d }) {
  return (
    <Stack gap="sm" className="kb-vault-panel">
      {d.files.length ? (
        <Stack gap={4}>
          {d.files.map((file) => (
            <Group key={file.id} gap="sm" wrap="nowrap" className="kb-member">
              <IconFile size={16} />
              <Button variant="subtle" size="compact-sm" className="kb-grow kb-file-name" title={`Download ${file.name}, decrypted`} onClick={() => downloadVaultFile(d, file)} rightSection={<IconDownload size={14} />}>
                {file.name}
              </Button>
              {file.pending ? (
                <Badge variant="light" color="orange">
                  not saved
                </Badge>
              ) : (
                <Text size="xs" c="dimmed">
                  {formatInstant(file.added)}
                </Text>
              )}
              <Text size="xs" c="dimmed" w={70} ta="right">
                {formatSize(file.size)}
              </Text>
              <ActionIcon
                variant="subtle"
                color="gray"
                aria-label={`Remove ${file.name}`}
                onClick={() => {
                  d.files = d.files.filter((f) => f !== file);
                  render();
                  if (!file.pending) toast(`${file.name} removed. Save to keep the change.`);
                }}
              >
                <IconTrash size={16} />
              </ActionIcon>
            </Group>
          ))}
        </Stack>
      ) : (
        <Text size="sm" c="dimmed">
          No files yet. Attach some, or drop them on this page.
        </Text>
      )}
      <Group gap="xs">
        <FileButton multiple onChange={(files) => files?.length && addVaultFiles(d, files)}>
          {(props) => (
            <Button {...props} size="xs" variant="default" leftSection={<IconPlus size={14} />} disabled={d.busy}>
              Attach files
            </Button>
          )}
        </FileButton>
      </Group>
      <Text size="xs" c="dimmed">
        Up to {formatSize(FILE_MAX)} each, each encrypted on its own. Save keeps the files added or removed. Clicking one downloads it, decrypted.
      </Text>
    </Stack>
  );
}

function Notes({ d, change }) {
  const note = d.notes[d.currentNote];
  const noteLabel = (n) => n.title.trim() || 'New note';
  const removeNote = () => {
    d.notes.splice(d.currentNote, 1);
    change({ currentNote: clampIndex(d.currentNote, d.notes), confirmDelete: false });
    toast('Note removed. Save to keep the change.');
  };
  return (
    <Stack gap="sm" className="kb-vault-panel">
      <ItemChips
        items={d.notes}
        current={d.currentNote}
        label={noteLabel}
        aria="Notes"
        busy={d.busy}
        addLabel="New note"
        onSelect={(i) => change({ currentNote: i, confirmDelete: false })}
        onAdd={() => {
          d.notes.push({ title: '', body: '' });
          change({ currentNote: d.notes.length - 1, confirmDelete: false });
          setTimeout(() => document.getElementById('vault-note-title')?.focus(), 0);
        }}
      />
      {!note ? (
        <Text size="sm" c="dimmed">
          No notes yet. Start one with New note.
        </Text>
      ) : (
        <>
          <TextInput {...secret} id="vault-note-title" label="Title" maxLength={200} placeholder="Title" value={note.title} onChange={(e) => edit(note, 'title', e.currentTarget.value)} />
          <Textarea
            {...secret}
            id="vault-note-body"
            label="Text"
            description="Plain text, kept as written. Ctrl+S saves."
            autosize
            minRows={10}
            className="kb-mono-input"
            value={note.body}
            onChange={(e) => edit(note, 'body', e.currentTarget.value)}
          />
          {d.confirmDelete ? (
            <Group gap="xs">
              <Text size="sm">Remove {note.title.trim() || 'this note'}?</Text>
              <Button size="xs" variant="default" onClick={() => change({ confirmDelete: false })}>
                Keep
              </Button>
              <Button size="xs" color="red" onClick={removeNote}>
                Remove
              </Button>
            </Group>
          ) : (
            <Group gap="xs">
              <Button size="xs" variant="default" leftSection={<IconCopy size={14} />} onClick={() => copySecret(note.body, `Copied the text of ${note.title.trim() || 'the note'}`)}>
                Copy text
              </Button>
              <Box className="kb-spacer" />
              <Button size="xs" variant="subtle" color="red" onClick={() => (note.body.trim() ? change({ confirmDelete: true }) : removeNote())}>
                Remove note
              </Button>
            </Group>
          )}
        </>
      )}
    </Stack>
  );
}
