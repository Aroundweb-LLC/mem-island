import { ActionIcon, Badge, Box, Button, FileButton, Group, Menu, Modal, NavLink, Stack, Text, TextInput, Tooltip } from '@mantine/core';
import { IconDots, IconFileText, IconFolder, IconFolderOpen, IconPencil, IconPlus, IconTrash, IconUpload } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { MEMORY_FOLDER } from '../core/board.mjs';
import { createFolder, deleteFolder, moveDocument, renameFolder, uploadDocuments } from './documents.js';
import { IconMemory } from './icons.js';
import { canWrite, message, state, toast } from './legacy.js';

// The document being dragged in the sidebar, by id: drops read it here, not from the browser's
// dataTransfer, which some browsers keep from the page while dragging.
const dragging = { doc: null };

// Which folders are open, per browser: closed unless opened here, as they were left. (Until
// November 2026 the browser kept the closed ones instead.)
const OPEN_KEY = 'mem-island-open-folders';
function openFolders() {
  try {
    localStorage.removeItem('mem-island-closed-folders');
    return new Set(JSON.parse(localStorage.getItem(OPEN_KEY) ?? '[]'));
  } catch {
    return new Set();
  }
}
function keepOpen(set) {
  try {
    localStorage.setItem(OPEN_KEY, JSON.stringify([...set]));
  } catch {
    // Storage refused: they close again next time.
  }
}

const ACCEPT = '.md,.markdown,.txt,text/markdown,text/plain';
// What Files takes, said where a file is added (MI-50): images and the like are not documents.
export const FILES_TAKE = 'Markdown or plain text, up to 1 MB each';

/**
 * The sidebar's Files: the folders (one level), each opening onto its documents, then the
 * documents in none. A document is dragged onto a folder to go in it, or onto the others to
 * come out; each folder's ⋮ writes or uploads into it, renames it or deletes it.
 */
export function FilesList({ route, nav, onNewDocument }) {
  const [opened, setOpened] = useState(openFolders);
  const [over, setOver] = useState(null);
  const [editing, setEditing] = useState(null);
  const writable = canWrite();
  const keep = (next) => {
    setOpened(next);
    keepOpen(next);
  };
  const toggle = (id) => {
    const next = new Set(opened);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    keep(next);
  };
  // The document on the page shows in the sidebar: its folder opens, and stays so until closed.
  const shown = route.view === 'document' ? state.documents.find((d) => d.id === route.id)?.folder : null;
  useEffect(() => {
    if (shown && !opened.has(shown)) keep(new Set(opened).add(shown));
  }, [shown]);
  const drop = (folder) => (e) => {
    e.preventDefault();
    setOver(null);
    const id = dragging.doc;
    dragging.doc = null;
    if (id) moveDocument(id, folder);
  };
  const dropZone = (key, folder) =>
    writable
      ? {
          onDragOver: (e) => {
            if (!dragging.doc) return;
            e.preventDefault();
            if (over !== key) setOver(key);
          },
          onDragLeave: (e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) setOver(null);
          },
          onDrop: drop(folder),
          'data-over': over === key || undefined,
        }
      : {};
  // A name on one line, cut with … when long; the whole of it over it.
  const docLink = (d) => (
    <Tooltip key={d.id} label={d.name} position="right" openDelay={400} withinPortal>
      <NavLink
        label={d.name}
        noWrap
        leftSection={<IconFileText size={16} />}
        active={route.view === 'document' && route.id === d.id}
        onClick={() => nav('document', d.id)}
        className="kb-doc-link"
        draggable={writable}
        onDragStart={(e) => {
          dragging.doc = d.id;
          try {
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', d.name);
          } catch {
            // A browser without dataTransfer: the drop reads `dragging`.
          }
        }}
        onDragEnd={() => {
          dragging.doc = null;
          setOver(null);
        }}
      />
    </Tooltip>
  );
  const loose = state.documents.filter((d) => !d.folder);
  if (!state.documents.length && !state.folders.length) {
    return (
      <Text size="xs" c="dimmed" className="kb-docs-empty">
        {writable ? `No documents yet: write one, or upload files (${FILES_TAKE}).` : 'No documents yet.'}
      </Text>
    );
  }
  return (
    <>
      <Stack gap={1}>
        {state.folders.map((f) => {
          const docs = state.documents.filter((d) => d.folder === f.id);
          const open = opened.has(f.id);
          return (
            <Box key={f.id} className="kb-folder" {...dropZone(f.id, f.id)}>
              <NavLink
                label={
                  <Tooltip label={f.name} position="right" openDelay={400} withinPortal>
                    <span className="kb-folder-name">{f.name}</span>
                  </Tooltip>
                }
                noWrap
                // The count and the ⋮ stay as they are when it opens: no chevron here, the folder's icon says it.
                // Memory's says instead that it is the project's memory, which every agent reads first.
                disableRightSectionRotation
                leftSection={
                  f.name.toLowerCase() === MEMORY_FOLDER.toLowerCase() ? (
                    <IconMemory size={16} />
                  ) : open ? (
                    <IconFolderOpen size={16} />
                  ) : (
                    <IconFolder size={16} />
                  )
                }
                rightSection={
                  <Group gap={2} wrap="nowrap">
                    <Badge size="xs" variant="light" color="gray" radius="sm">
                      {docs.length}
                    </Badge>
                    {writable && <FolderMenu folder={f} onNewDocument={onNewDocument} onEdit={setEditing} />}
                  </Group>
                }
                opened={open}
                onClick={() => toggle(f.id)}
                className="kb-doc-link kb-folder-link"
                childrenOffset={14}
                aria-label={`Folder ${f.name}`}
              >
                {docs.length ? (
                  docs.map(docLink)
                ) : (
                  <Text size="xs" c="dimmed" className="kb-folder-empty">
                    {writable ? 'Empty: drag a document here.' : 'Empty.'}
                  </Text>
                )}
              </NavLink>
            </Box>
          );
        })}
        <Box className="kb-folder-loose" {...dropZone('loose', null)}>
          {loose.map(docLink)}
          {writable && state.folders.length > 0 && over === 'loose' && (
            <Text size="xs" c="dimmed" className="kb-folder-empty">
              Out of any folder
            </Text>
          )}
        </Box>
      </Stack>
      <FolderModal editing={editing} onClose={() => setEditing(null)} />
    </>
  );
}

/** A folder's ⋮: a new document or files into it, its name, deleting it; Memory keeps both. */
function FolderMenu({ folder, onNewDocument, onEdit }) {
  const memory = folder.name.toLowerCase() === MEMORY_FOLDER.toLowerCase();
  return (
    <Menu position="bottom-end" withinPortal shadow="md" width={200}>
      <Menu.Target>
        <ActionIcon size="sm" variant="subtle" color="gray" aria-label={`Folder ${folder.name}: more`} onClick={(e) => e.stopPropagation()}>
          <IconDots size={14} />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown onClick={(e) => e.stopPropagation()}>
        <Menu.Item leftSection={<IconPlus size={14} />} onClick={() => onNewDocument(folder.id)}>
          New document here
        </Menu.Item>
        <FileButton onChange={(files) => files?.length && uploadDocuments(files, folder.id)} accept={ACCEPT} multiple>
          {(props) => (
            <Menu.Item {...props} leftSection={<IconUpload size={14} />} closeMenuOnClick={false}>
              Upload here
              <Text size="xs" c="dimmed">
                {FILES_TAKE}
              </Text>
            </Menu.Item>
          )}
        </FileButton>
        {memory ? (
          <>
            <Menu.Divider />
            <Text size="xs" c="dimmed" className="kb-folder-kept">
              The project’s memory, which agents read first: it keeps its name and stays.
            </Text>
          </>
        ) : (
          <>
            <Menu.Item leftSection={<IconPencil size={14} />} onClick={() => onEdit({ mode: 'rename', folder })}>
              Rename
            </Menu.Item>
            <Menu.Divider />
            <Menu.Item color="red" leftSection={<IconTrash size={14} />} onClick={() => onEdit({ mode: 'delete', folder })}>
              Delete folder
            </Menu.Item>
          </>
        )}
      </Menu.Dropdown>
    </Menu>
  );
}

/** The New folder button of the Files' head. */
export function NewFolderButton() {
  const [editing, setEditing] = useState(null);
  return (
    <>
      <ActionIcon size="sm" variant="subtle" color="gray" aria-label="New folder" title="New folder" onClick={() => setEditing({ mode: 'new' })}>
        <IconFolder size={14} />
      </ActionIcon>
      <FolderModal editing={editing} onClose={() => setEditing(null)} />
    </>
  );
}

/** A folder made, renamed or deleted: { mode: new | rename | delete, folder }. */
function FolderModal({ editing, onClose }) {
  const [name, setName] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setName(editing?.folder?.name ?? '');
    setError(null);
    setBusy(false);
  }, [editing]);
  if (!editing) return null;
  const { mode, folder } = editing;
  const count = folder ? state.documents.filter((d) => d.folder === folder.id).length : 0;
  const run = async (work) => {
    setBusy(true);
    try {
      await work();
      onClose();
    } catch (err) {
      setError(message(err));
      setBusy(false);
    }
  };
  if (mode === 'delete') {
    return (
      <Modal opened onClose={onClose} title={`Delete ${folder.name}`} size="sm" centered>
        <Text size="sm">
          {count
            ? `Its ${count === 1 ? 'document goes' : `${count} documents go`} out of it, to the Files in no folder; none is deleted.`
            : 'It is empty.'}
        </Text>
        {error && (
          <Text size="xs" c="red" mt="xs">
            {error}
          </Text>
        )}
        <Group justify="flex-end" mt="md" gap="xs">
          <Button variant="default" size="xs" onClick={onClose} disabled={busy}>
            Keep it
          </Button>
          <Button
            color="red"
            size="xs"
            loading={busy}
            onClick={() =>
              run(async () => {
                await deleteFolder(folder.id);
                toast(`${folder.name} deleted`);
              })
            }
          >
            Delete folder
          </Button>
        </Group>
      </Modal>
    );
  }
  return (
    <Modal opened onClose={onClose} title={mode === 'new' ? 'New folder' : `Rename ${folder.name}`} size="sm" centered>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) {
            setError('Give the folder a name.');
            return;
          }
          run(() => (mode === 'new' ? createFolder(name) : renameFolder(folder.id, name)));
        }}
      >
        <TextInput
          label="Name"
          data-autofocus
          placeholder="Reports, Notes, Runbooks…"
          description="One level: a folder holds documents, not other folders."
          maxLength={80}
          autoComplete="off"
          value={name}
          error={error}
          onChange={(e) => {
            setError(null);
            setName(e.currentTarget.value);
          }}
        />
        <Group justify="flex-end" mt="md" gap="xs">
          <Button variant="default" size="xs" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" size="xs" loading={busy}>
            {mode === 'new' ? 'Make it' : 'Rename'}
          </Button>
        </Group>
      </form>
    </Modal>
  );
}
