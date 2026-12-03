import { Button, Group, Modal, Select, TextInput } from '@mantine/core';
import { useEffect, useState } from 'react';
import { createDocument, opening } from './documents.js';
import { message, state } from './legacy.js';
import { go } from './route.js';

/** Asks for the name of a new document, and its folder, then opens it to be written. */
export function NewDocumentModal({ opened, folder: initialFolder = null, onClose }) {
  const [name, setName] = useState('');
  const [folder, setFolder] = useState(initialFolder);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (opened) {
      setName('');
      setFolder(initialFolder);
      setError(null);
    }
  }, [opened, initialFolder]);
  const create = async () => {
    if (!name.trim()) {
      setError('Give the document a name.');
      return;
    }
    setBusy(true);
    try {
      const doc = await createDocument(name, '', folder);
      opening.edit = doc.id;
      onClose();
      go(state.projectId, 'document', doc.id);
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal opened={opened} onClose={onClose} title="New document" size="sm" centered>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          create();
        }}
      >
        <TextInput
          label="Name"
          data-autofocus
          placeholder="Notes, Plan, Runbook…"
          description="A Markdown document of the project, up to 1 MB. Files takes Markdown and plain text alone, written here or uploaded."
          maxLength={120}
          autoComplete="off"
          value={name}
          error={error}
          onChange={(e) => {
            setError(null);
            setName(e.currentTarget.value);
          }}
        />
        {state.folders.length > 0 && (
          <Select
            mt="sm"
            label="Folder"
            data={[{ value: '', label: 'No folder' }, ...state.folders.map((f) => ({ value: f.id, label: f.name }))]}
            value={folder ?? ''}
            allowDeselect={false}
            onChange={(value) => setFolder(value || null)}
          />
        )}
        <Group justify="flex-end" mt="md" gap="xs">
          <Button variant="default" size="xs" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" size="xs" loading={busy}>
            Create
          </Button>
        </Group>
      </form>
    </Modal>
  );
}
