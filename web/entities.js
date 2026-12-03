// Where the API keeps a project's entities (ADR-7): the concepts it is about, each with its fields
// and its links, and what changed in them.
const project = (projectId) => `/api/projects/${encodeURIComponent(projectId)}`;

export const entitiesUrl = (projectId) => `${project(projectId)}/entities`;
export const entityUrl = (projectId, id) => `${entitiesUrl(projectId)}/${encodeURIComponent(id)}`;
export const entityChangesUrl = (projectId) => `${project(projectId)}/entity-changes`;

/** "1 field", "3 fields". */
export const counted = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
