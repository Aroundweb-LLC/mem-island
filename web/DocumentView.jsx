import { ActionIcon, Alert, Box, Button, Center, Group, Loader, Menu, Modal, SegmentedControl, Select, Text, TextInput, Typography } from '@mantine/core';
import { IconDots, IconDownload, IconHistory, IconTrash } from '@tabler/icons-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { documentUrl, moveDocument, opening } from './documents.js';
import { DocumentVersions } from './DocumentVersions.jsx';
import { RichEditor } from './RichEditor.jsx';
import { useStickyHead } from './sticky.js';
import { isChunkError, markNewVersion } from './version.js';
import { markdown } from './markdown.js';
import { api, canWrite, formatInstant, message, reloadProject, state, toast } from './legacy.js';
import { go } from './route.js';
import { Signature } from './signature.jsx';
import { SummaryControl, SummaryNote } from './summaries.jsx';
import { useBoardState } from './store.js';
import { linked } from './explain.jsx';

// ---------------------------------------------------------------------------

const STATUS = { loading: '', saved: 'Saved', dirty: 'Not saved yet', saving: 'Saving…', conflict: 'Changed elsewhere', error: 'Not saved' };

/** A document: read as it shows, or written in Markdown; what is written is saved as it is. */
export function DocumentView({ id }) {
  const board = useBoardState();
  const meta = board.documents.find((d) => d.id === id) ?? null;
  const writable = canWrite();
  // A document of Memory is memory already: it is not summarized into it.
  const inMemory = board.folders.some((f) => f.id === meta?.folder && f.name.toLowerCase() === 'memory');
  // The document as last read or saved, and the text being written.
  const [doc, setDoc] = useState(null);
  const [text, setText] = useState('');
  // View: as it reads; Edit: written as it shows (RichEditor). It is Markdown underneath, and
  // saved as such; a new document opens to be written.
  const [mode, setMode] = useState('view');
  const [focusEnd, setFocusEnd] = useState(false);
  const [status, setStatus] = useState('loading');
  const [missing, setMissing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [versions, setVersions] = useState(false);
  const docRef = useRef(null);
  const textRef = useRef('');
  const saving = useRef(null);
  // Its head bar stays in sight as the page scrolls (MI-69).
  const head = useStickyHead();
  docRef.current = doc;
  textRef.current = text;

  const read = useCallback(async (projectId) => {
    const { document } = await api('GET', documentUrl(projectId, id));
    return { ...document, projectId };
  }, [id]);

  useEffect(() => {
    let gone = false;
    setStatus('loading');
    setMissing(false);
    setDoc(null);
    read(state.projectId)
      .then((document) => {
        if (gone) return;
        setDoc(document);
        setText(document.body);
        setFocusEnd(opening.edit === id);
        setMode(opening.edit === id ? 'edit' : 'view');
        opening.edit = null;
        setStatus('saved');
      })
      .catch((err) => {
        if (gone) return;
        if (err.message === 'document_not_found') setMissing(true);
        else toast(message(err));
        setStatus('error');
      });
    return () => {
      gone = true;
    };
  }, [id, board.projectId]);

  /** Saves what is written, against the version it was written on (force: whatever it is now). */
  const save = useCallback(async ({ force = false } = {}) => {
    const current = docRef.current;
    if (!current || saving.current) return saving.current;
    const body = textRef.current;
    if (body === current.body) return;
    setStatus('saving');
    saving.current = api('PATCH', documentUrl(current.projectId, current.id), force ? { body } : { body, base: current.updated })
      .then(({ document }) => {
        const saved = { ...document, projectId: current.projectId };
        docRef.current = saved;
        setDoc(saved);
        setStatus(textRef.current === saved.body ? 'saved' : 'dirty');
      })
      .catch((err) => {
        setStatus(err.message === 'document_changed' ? 'conflict' : 'error');
        if (err.message !== 'document_changed') toast(message(err));
      })
      .finally(() => {
        saving.current = null;
      });
    return saving.current;
  }, []);

  // Saved a moment after the writing stops.
  useEffect(() => {
    if (!doc || status === 'conflict' || status === 'loading') return undefined;
    if (text === doc.body) {
      if (status === 'dirty') setStatus('saved');
      return undefined;
    }
    if (status !== 'saving') setStatus('dirty');
    const timer = setTimeout(save, 1200);
    return () => clearTimeout(timer);
  }, [text, doc]);

  // Leaving the document, or the page, saves what waits.
  useEffect(() => () => {
    if (docRef.current && textRef.current !== docRef.current.body) save();
  }, [id]);
  useEffect(() => {
    const warn = (e) => {
      if (docRef.current && textRef.current !== docRef.current.body) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  // Changed in another window or by an agent while nothing here waits: read again.
  useEffect(() => {
    if (!meta || !doc || status !== 'saved' || meta.updated === doc.updated) return;
    read(doc.projectId).then((document) => {
      if (docRef.current && textRef.current === docRef.current.body) {
        setDoc(document);
        setText(document.body);
      }
    });
  }, [meta?.updated]);

  if (missing) {
    return (
      <Center py={80}>
        <Text c="dimmed">That document is no longer here.</Text>
      </Center>
    );
  }
  if (!doc) {
    return (
      <Center py={80}>
        <Loader size="sm" />
      </Center>
    );
  }

  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${doc.name}.md`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const downloadAsPdf = async () => {
    try {
      const { downloadPdf } = await import('./pdf.js');
      await downloadPdf(doc.name, text);
    } catch (err) {
      // Its chunk gone after a deploy: the banner says a newer version is out (MI-161).
      if (isChunkError(err)) markNewVersion();
      toast(`The PDF could not be made: ${err.message}`);
    }
  };

  const remove = async () => {
    try {
      await api('DELETE', documentUrl(doc.projectId, doc.id));
      docRef.current = null;
      setDeleting(false);
      toast(`${doc.name} deleted.`);
      await reloadProject();
      go(doc.projectId);
    } catch (err) {
      toast(message(err));
    }
  };

  return (
    <Box className="kb-doc">
      <Group ref={head} className="kb-doc-head" gap="sm" align="center">
        <DocumentName doc={doc} writable={writable} onRenamed={(saved) => setDoc((d) => ({ ...d, name: saved.name, updated: saved.updated, signed: saved.signed }))} />
        {writable && board.folders.length > 0 && (
          <Select
            size="xs"
            w={170}
            aria-label="Folder"
            className="kb-doc-folder"
            data={[{ value: '', label: 'No folder' }, ...board.folders.map((f) => ({ value: f.id, label: f.name }))]}
            value={doc.folder ?? ''}
            allowDeselect={false}
            onChange={async (value) => {
              const folder = value || null;
              if (await moveDocument(doc.id, folder)) setDoc((d) => ({ ...d, folder }));
            }}
          />
        )}
        <Text size="xs" c={status === 'conflict' || status === 'error' ? 'red' : 'dimmed'} className="kb-doc-status">
          {writable ? STATUS[status] : 'Read only'}
        </Text>
        {writable && (
          <SegmentedControl
            size="xs"
            value={mode}
            onChange={setMode}
            data={[
              { value: 'view', label: 'View' },
              { value: 'edit', label: 'Edit' },
            ]}
          />
        )}
        {!inMemory && <SummaryControl kind="document" id={doc.id} updated={doc.updated} />}
        <Menu position="bottom-end" withinPortal>
          <Menu.Target>
            <ActionIcon variant="subtle" color="gray" aria-label="More">
              <IconDots size={18} />
            </ActionIcon>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Item leftSection={<IconDownload size={14} />} onClick={download}>
              Download {doc.name}.md
            </Menu.Item>
            <Menu.Item leftSection={<IconDownload size={14} />} onClick={downloadAsPdf}>
              Download {doc.name}.pdf
            </Menu.Item>
            <Menu.Item leftSection={<IconHistory size={14} />} onClick={() => setVersions(true)}>
              Versions
            </Menu.Item>
            {writable && (
              <Menu.Item color="red" leftSection={<IconTrash size={14} />} onClick={() => setDeleting(true)}>
                Delete
              </Menu.Item>
            )}
          </Menu.Dropdown>
        </Menu>
      </Group>
      <DocumentDescription doc={doc} writable={writable} onSaved={(saved) => setDoc((d) => ({ ...d, description: saved.description, updated: saved.updated, signed: saved.signed }))} />
      <Group gap={4} wrap="nowrap" align="flex-start" className="kb-doc-meta">
        <Signature signed={doc.signed} label="Last change" />
        <Text size="xs" c="dimmed">
          Updated {formatInstant(doc.updated)}
          {writable && mode === 'edit' && ' · saved as you write, rewritten only where you change it · Ctrl+S saves at once'}
        </Text>
      </Group>
      {doc.summaryOf && <SummaryNote doc={doc} />}

      {status === 'conflict' && (
        <Alert color="orange" variant="light" mt="sm" title="This document was changed elsewhere">
          <Text size="sm">Someone, or an agent, saved it after you opened it. Keep one of the two versions.</Text>
          <Group gap="xs" mt="xs">
            <Button
              size="xs"
              variant="default"
              onClick={async () => {
                const document = await read(doc.projectId);
                setDoc(document);
                setText(document.body);
                setStatus('saved');
              }}
            >
              Load theirs
            </Button>
            <Button size="xs" color="orange" onClick={() => save({ force: true })}>
              Keep mine
            </Button>
          </Group>
        </Alert>
      )}

      {writable && mode === 'edit' ? (
        <Box mt="sm" className="kb-doc-editor">
          <RichEditor value={text} onChange={setText} onSave={save} autofocus={focusEnd} />
        </Box>
      ) : (
        <Box className="kb-doc-body" mt="md">
          {text.trim() ? (
            // markdown() escapes the text first and allows only a small, safe subset.
            <Typography>
              <div dangerouslySetInnerHTML={{ __html: markdown(text) }} />
            </Typography>
          ) : (
            <Text c="dimmed" size="sm">
              Nothing written yet.
            </Text>
          )}
        </Box>
      )}

      <Modal opened={deleting} onClose={() => setDeleting(false)} title={`Delete ${doc.name}?`} size="sm" centered>
        <Text size="sm">It leaves the project's files. {linked('Settings → Deleted')} brings it back.</Text>
        <Group justify="flex-end" mt="md" gap="xs">
          <Button variant="default" size="xs" onClick={() => setDeleting(false)}>
            Keep
          </Button>
          <Button color="red" size="xs" onClick={remove} data-autofocus>
            Delete
          </Button>
        </Group>
      </Modal>
      {versions && (
        <DocumentVersions
          projectId={doc.projectId}
          doc={doc}
          onClose={() => setVersions(false)}
          onRestored={(document) => {
            setDoc({ ...document, projectId: doc.projectId });
            setText(document.body);
            setMode('view');
            setStatus('saved');
          }}
        />
      )}
    </Box>
  );
}

/** What the document holds, in a line: the index of documents gives it beside the name (MI-151). */
function DocumentDescription({ doc, writable, onSaved }) {
  const [text, setText] = useState(doc.description ?? '');
  useEffect(() => setText(doc.description ?? ''), [doc.description]);
  if (!writable) {
    return doc.description ? (
      <Text size="sm" c="dimmed">
        {doc.description}
      </Text>
    ) : null;
  }
  const save = async () => {
    const next = text.trim();
    if (next === (doc.description ?? '')) {
      setText(doc.description ?? '');
      return;
    }
    try {
      const { document } = await api('PATCH', documentUrl(doc.projectId, doc.id), { description: next });
      onSaved(document);
      await reloadProject();
    } catch (err) {
      toast(message(err));
      setText(doc.description ?? '');
    }
  };
  return (
    <TextInput
      variant="unstyled"
      aria-label="Description"
      placeholder="What it holds, in one line"
      size="sm"
      value={text}
      maxLength={200}
      onChange={(e) => setText(e.currentTarget.value)}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          setText(doc.description ?? '');
          requestAnimationFrame(() => e.currentTarget?.blur());
        }
      }}
    />
  );
}

/** The document's name, changed where it shows. */
function DocumentName({ doc, writable, onRenamed }) {
  const [name, setName] = useState(doc.name);
  useEffect(() => setName(doc.name), [doc.name]);
  if (!writable) {
    return (
      <Text component="h1" className="kb-doc-name">
        {doc.name}
      </Text>
    );
  }
  const rename = async () => {
    const next = name.trim();
    if (!next || next === doc.name) {
      setName(doc.name);
      return;
    }
    try {
      const { document } = await api('PATCH', documentUrl(doc.projectId, doc.id), { name: next });
      onRenamed(document);
      await reloadProject();
    } catch (err) {
      toast(message(err));
      setName(doc.name);
    }
  };
  return (
    <TextInput
      variant="unstyled"
      aria-label="Document name"
      className="kb-doc-name"
      value={name}
      maxLength={120}
      onChange={(e) => setName(e.currentTarget.value)}
      onBlur={rename}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          setName(doc.name);
          requestAnimationFrame(() => e.currentTarget?.blur());
        }
      }}
    />
  );
}
