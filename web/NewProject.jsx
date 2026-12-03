import { Alert, Button, FileInput, Group, List, Modal, SegmentedControl, Select, Stack, Text, Textarea, TextInput } from '@mantine/core';
import { useEffect, useState } from 'react';
import { browserLanguage, languageOptions } from './languages.js';
import { api, message, openProject, refreshProjects, toast } from './legacy.js';
import { linked } from './explain.jsx';
import { go } from './route.js';

/** A key prefix from a project's name: its words' initials, or the start of its one word. */
export function suggestPrefix(name) {
  const words = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter(Boolean);
  if (!words.length) return '';
  const prefix = words.length > 1 ? words.map((w) => w[0]).join('') : words[0].slice(0, 3);
  return /^[A-Z]/.test(prefix) ? prefix.slice(0, 6) : `P${prefix}`.slice(0, 6);
}

// Who opens the dialog from elsewhere (the empty board's button, MI-77).
const openers = new Set();
export const openNewProject = () => openers.forEach((open) => open(true));

/** Whether the dialog is open, where the page draws it: its own state, which openNewProject sets too. */
export function useNewProject() {
  const [opened, setOpened] = useState(false);
  useEffect(() => {
    openers.add(setOpened);
    return () => openers.delete(setOpened);
  }, []);
  return [opened, setOpened];
}

/**
 * A new project: its name, the prefix its cards are numbered with, a line about it, and the language
 * of its board; or one from its export (MI-41), into the workspace open.
 */
export function NewProjectModal({ opened, onClose }) {
  const [from, setFrom] = useState('new');
  useEffect(() => {
    if (opened) setFrom('new');
  }, [opened]);
  return (
    <Modal opened={opened} onClose={onClose} title="New project" centered>
      <SegmentedControl
        fullWidth
        size="xs"
        mb="sm"
        value={from}
        onChange={setFrom}
        data={[
          { value: 'new', label: 'A new one' },
          { value: 'export', label: 'From an export (.zip)' },
        ]}
      />
      {from === 'new' ? <NewProjectForm opened={opened} onClose={onClose} /> : <ImportForm onClose={onClose} />}
    </Modal>
  );
}

/**
 * A project from its export's .zip (MI-41): what it brings, its id and name proposed from the file
 * (another id when it is taken), and what does not come back. The page alone, into the workspace open.
 */
function ImportForm({ onClose }) {
  const [file, setFile] = useState(null);
  const [found, setFound] = useState(null);
  const [id, setId] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const query = (extra = {}) => `/api/projects/import?${new URLSearchParams({ ...(id ? { id } : {}), ...(name ? { name } : {}), ...extra })}`;
  const look = async (chosen) => {
    setFile(chosen);
    setFound(null);
    setError(null);
    if (!chosen) return;
    setBusy(true);
    try {
      const { import: what } = await api('POST', '/api/projects/import?check=1', chosen);
      setFound(what);
      setId(what.taken ? '' : what.id);
      setName(what.name);
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };
  const bring = async () => {
    setBusy(true);
    setError(null);
    try {
      const { import: done } = await api('POST', query(), file);
      onClose();
      await refreshProjects();
      await openProject(done.id);
      toast(`Imported ${done.name}`);
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Stack gap="sm">
      <FileInput label="The export" description={<>{linked('Settings → General')} → Export, in its own workspace or another.</>} placeholder="project.zip" accept=".zip,application/zip" value={file} onChange={look} clearable />
      {found && (
        <>
          <Text size="sm">
            {found.cards} card{found.cards === 1 ? '' : 's'}, {found.documents} document{found.documents === 1 ? '' : 's'}, {found.adrs} decision{found.adrs === 1 ? '' : 's'}, {found.reviews} review
            {found.reviews === 1 ? '' : 's'}, {found.skills} skill{found.skills === 1 ? '' : 's'}
            {found.vault ? `, and its vault with ${found.vaultFiles} file${found.vaultFiles === 1 ? '' : 's'} (it opens with its passphrase)` : ''}.
          </Text>
          <TextInput label="Name" maxLength={80} value={name} onChange={(e) => setName(e.currentTarget.value)} />
          <TextInput
            label="Its id"
            description={found.taken ? `${found.id} is taken in this workspace: give it another.` : 'In its address; its cards keep their keys.'}
            maxLength={40}
            className="kb-mono-input"
            value={id}
            onChange={(e) => setId(e.currentTarget.value.toLowerCase())}
          />
          <Alert variant="light" color="gray" title="What does not come back">
            <List size="sm">
              <List.Item>its GitHub link: link it again in {linked('Settings → GitHub')};</List.Item>
              <List.Item>Insights’ history of agents’ calls;</List.Item>
              <List.Item>the search by meaning’s index, made again where it is on;</List.Item>
              <List.Item>tokens, and cards’ open holds.</List.Item>
            </List>
          </Alert>
          {found.notes.length > 0 && (
            <Text size="xs" c="dimmed">
              {found.notes.join(' ')}
            </Text>
          )}
        </>
      )}
      {error && (
        <Text size="sm" c="red">
          {error}
        </Text>
      )}
      <Group justify="flex-end" gap="xs" mt={4}>
        <Button variant="default" onClick={onClose}>
          Cancel
        </Button>
        <Button loading={busy} disabled={!found || !id || !name.trim()} onClick={bring}>
          Import project
        </Button>
      </Group>
    </Stack>
  );
}

/** A new project, made here. */
function NewProjectForm({ opened, onClose }) {
  const [name, setName] = useState('');
  const [prefix, setPrefix] = useState('');
  const [touched, setTouched] = useState(false);
  const [description, setDescription] = useState('');
  const [language, setLanguage] = useState(browserLanguage);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (opened) {
      setName('');
      setPrefix('');
      setTouched(false);
      setDescription('');
      setLanguage(browserLanguage());
      setError(null);
    }
  }, [opened]);
  const create = async () => {
    setBusy(true);
    try {
      const { project } = await api('POST', '/api/projects', { name, prefix, description, language });
      onClose();
      await refreshProjects();
      await openProject(project.id);
      // A new project opens on its Dashboard, where its first hour's steps are (MI-46).
      go(project.id, 'dashboard');
      toast(`Created ${project.name}`);
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          create();
        }}
      >
        <Stack gap="sm">
          <TextInput
            label="Name"
            data-autofocus
            maxLength={80}
            autoComplete="off"
            value={name}
            error={error}
            onChange={(e) => {
              const next = e.currentTarget.value;
              setName(next);
              setError(null);
              if (!touched) setPrefix(suggestPrefix(next));
            }}
          />
          <TextInput
            label="Key prefix"
            description="Cards are numbered with it, as AE-12. It cannot change later."
            maxLength={6}
            autoComplete="off"
            className="kb-mono-input"
            value={prefix}
            onChange={(e) => {
              setTouched(true);
              setPrefix(e.currentTarget.value.toUpperCase());
            }}
          />
          <Textarea label="Description" description="Shown under the project’s name. Plain text." maxLength={500} autosize minRows={2} value={description} onChange={(e) => setDescription(e.currentTarget.value)} />
          <Select
            label="The board’s language"
            description="The page is in English; what agents write on this board is written in this language, whatever language each person talks to them in. Settings change it later."
            searchable
            allowDeselect={false}
            data={languageOptions(browserLanguage())}
            value={language}
            onChange={(value) => value && setLanguage(value)}
          />
          <Group justify="flex-end" gap="xs" mt={4}>
            <Button variant="default" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={busy} disabled={!name.trim() || !prefix}>
              Create project
            </Button>
          </Group>
        </Stack>
      </form>
    </>
  );
}
