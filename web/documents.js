// The project's documents (Files): what the sidebar and the document's page do with them.
import { api, message, projectUrl, reloadProject, state, toast } from './legacy.js';
import { go } from './route.js';

export const DOCUMENT_MAX = 1_000_000;

// A document just made opens to be written in, not read.
export const opening = { edit: null };

export const documentUrl = (projectId, id) => `${projectUrl(projectId)}/documents${id ? `/${encodeURIComponent(id)}` : ''}`;

/** A new document, in a folder (its id) or in none. */
export async function createDocument(name, body, folder = null) {
  const { document } = await api('POST', documentUrl(state.projectId), { name, body: body ?? '', folder });
  await reloadProject();
  return document;
}

/** Moves a document to a folder, or out of any (null); answers whether it moved. */
export async function moveDocument(id, folder) {
  const doc = state.documents.find((d) => d.id === id);
  if (!doc || (doc.folder ?? null) === folder) return false;
  try {
    await api('PATCH', documentUrl(state.projectId, id), { folder });
    await reloadProject();
    return true;
  } catch (err) {
    toast(err.message === 'document_exists' ? `That folder has a document called ${doc.name} already.` : message(err));
    return false;
  }
}

const folderUrl = (id) => `${projectUrl(state.projectId)}/folders${id ? `/${encodeURIComponent(id)}` : ''}`;

export async function createFolder(name) {
  const { folder } = await api('POST', folderUrl(), { name });
  await reloadProject();
  return folder;
}

export async function renameFolder(id, name) {
  await api('PATCH', folderUrl(id), { name });
  await reloadProject();
}

/** Deletes a folder: its documents go out of it, to the Files in none. */
export async function deleteFolder(id) {
  const result = await api('DELETE', folderUrl(id));
  await reloadProject();
  return result;
}

/** Markdown files from the computer, each a document named after its file (Plan.md is Plan), in `folder` or none. */
export async function uploadDocuments(files, folder = null) {
  const projectId = state.projectId;
  let last = null;
  for (const file of files) {
    if (file.size > DOCUMENT_MAX) {
      toast(`${file.name} is larger than 1 MB.`);
      continue;
    }
    const body = await file.text();
    const base = file.name.replace(/\.(md|markdown|txt)$/i, '');
    // A name already taken gets a number: Plan (2).
    for (let n = 1; n <= 20; n += 1) {
      try {
        last = (await api('POST', documentUrl(projectId), { name: n === 1 ? base : `${base} (${n})`, body, folder })).document;
        break;
      } catch (err) {
        if (err.message !== 'document_exists') {
          toast(`${file.name}: ${message(err)}`);
          break;
        }
      }
    }
  }
  await reloadProject();
  if (last && state.projectId === projectId) go(projectId, 'document', last.id);
}
