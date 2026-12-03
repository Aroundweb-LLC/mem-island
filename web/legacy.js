// The page's state, its API calls, the vault's cryptography, and the dialogs that are not in
// Mantine yet (a new project, the account, the admin, signing in): what is left of the page in
// plain JavaScript the board had before. The React components in this folder draw the rest;
// they read `state` and redraw when render() says it changed.
import { notifications } from '@mantine/notifications';
import { linked } from './explain.jsx';
import { cardHash, go, parseRoute } from './route.js';

const COLORS = ['blue', 'violet', 'amber', 'teal', 'rose', 'green', 'slate'];
const DONE_SHOWN = 12;
const MESSAGES = {
  project_not_found: 'That project no longer exists.',
  project_exists: 'A project with that name already exists.',
  card_not_found: 'That card no longer exists.',
  invalid_title: 'Give the card a title (up to 300 characters).',
  invalid_name: 'Give the project a name (up to 80 characters).',
  invalid_prefix: 'The key prefix takes 1–6 capital letters or digits, starting with a letter.',
  invalid_project_id: 'Use a name with some Latin letters or digits, or a different prefix.',
  invalid_tags: 'Each tag needs a label of up to 40 characters.',
  invalid_group: 'Keep the group under 120 characters.',
  invalid_columns: 'Each column needs a name of up to 40 characters, and a note of up to 120.',
  invalid_status: 'That column is no longer on the board.',
  env_file_invalid: 'This project’s vault cannot be read: what is stored is not in the expected format.',
  env_changed: 'The variables were saved in another window meanwhile. Close this and open them again.',
  invalid_env: 'The encrypted vault is too large or not in the expected format.',
  file_not_found: 'That file is no longer waiting for the vault.',
  blob_not_found: 'That file’s encrypted copy is missing from the vault.',
  file_unreadable: 'That file cannot be decrypted with this vault’s key.',
  body_too_large: 'That is too large to keep here.',
  network: 'The board does not answer. Check the connection and try again.',
  // The cloud version
  unauthorized: 'You are signed out. Sign in again.',
  not_approved: 'Your account waits for the admin’s approval.',
  read_only: 'You can read this project, not change it.',
  invalid_agent_access: 'That is not a part of a project its agents read.',
  folder_exists: 'The project has a folder with that name.',
  memory_folder: 'Memory is the project’s memory: it keeps its name and stays, and no other folder takes it.',
  invalid_release_notes: 'Those are not release notes settings the board knows.',
  invalid_related: 'Related is on or off, and how sure Jev must be is between 0.05 and 0.95.',
  invalid_memory: 'The memory’s order names its documents and decisions, and its core’s limit is between 1,000 and 100,000 tokens.',
  invalid_theme: 'That is not one of the board’s themes.',
  invalid_release_name: 'A release’s name needs a year and a month (and a day, for a day).',
  invalid_folder_name: 'Give the folder a name of up to 80 characters, without / \\ : * ? " < > |.',
  folder_not_found: 'That folder is no longer here.',
  category_exists: 'A category of that name is there already.',
  category_not_found: 'That category is no longer here.',
  category_depth: 'The tree of categories has three levels: that would go deeper, or put a category under itself.',
  invalid_category_name: 'Give the category a name of up to 80 characters.',
  too_many_categories: 'A project has up to 200 categories of decisions.',
  blocker_cycle: 'That card waits on this one already, through others: a card cannot wait on itself.',
  invalid_blockers: 'A card waits on up to 20 other cards of its project, never on itself.',
  card_blocked: 'That card waits on others that are not done yet.',
  invalid_due: 'Give the due day as a day (YYYY-MM-DD), or leave it empty.',
  invalid_notify: 'Those are not notification settings the board knows.',
  invalid_time_zone: 'The browser’s time zone is not one the board knows.',
  invalid_subscription: 'The browser gave the board a subscription it cannot use.',
  device_not_found: 'That device is no longer in the list.',
  push_not_configured: 'Web push is not set up on this board yet.',
  invalid_repeat: 'A card repeats every 1 to 365 days, weeks or months.',
  invalid_criteria: 'A card takes up to 30 criteria, each one line of up to 300 characters.',
  criteria_open: 'Some of what done means for that card is not ticked yet.',
  owner_only: 'Only the project’s owners can do that.',
  confirm_project: 'Type the project’s id, as it is shown, to delete it.',
  page_only: 'That is done on the page alone.',
  admin_only: 'Only the admin can do that.',
  access_required: 'The console is behind Cloudflare Access: unlock it first.',
  invalid_trial_days: 'Extend a trial by 1 to 90 days.',
  invalid_announcement: 'An announcement is a line of up to 300 characters, info or warning.',
  forbidden: 'You cannot do that here.',
  last_owner: 'A project keeps at least one owner.',
  card_changed: 'The card was changed meanwhile. It is shown as it is now.',
  document_exists: 'The project has a document with that name.',
  invalid_repo: 'Name the repository as owner/name, e.g. octocat/mem-island.',
  repo_linked: 'That repository is linked already.',
  github_state: 'GitHub sent back a link this page did not ask for: use Link GitHub again.',
  github_code: 'GitHub did not confirm who you are on it: use Link GitHub again.',
  github_none: 'GitHub says no installation of Mem-Island is yours yet.',
  github_failed: 'GitHub did not answer as expected: try again in a moment.',
  github_unreachable: 'GitHub could not be reached: try again in a moment.',
  github_installation_gone: 'That installation is no longer on GitHub: use Link GitHub again.',
  not_your_installation: 'That GitHub installation is not one you may use: use Link GitHub.',
  repo_not_covered: 'The GitHub App does not cover that repository: add it on GitHub, through Link GitHub.',
  repo_not_found: 'That repository is no longer linked.',
  document_not_found: 'That document is no longer here.',
  entity_not_found: 'That entity is no longer here.',
  invalid_entities: 'Those are not entities of this project.',
  invalid_carries_out: 'Those are not fields of its entities.',
  entity_exists: 'The project has an entity with that name.',
  entity_changed: 'The entity was changed elsewhere meanwhile. It is shown as it is now.',
  entity_too_large: 'An entity’s text can hold up to 200 kB.',
  invalid_entity: 'That text cannot be kept.',
  invalid_entity_name: 'Give the entity a name: one line of up to 120 characters.',
  invalid_entity_kind: 'A kind is a short label of up to 40 characters.',
  invalid_entity_line: 'What it is goes in one line of up to 200 characters.',
  invalid_fields: 'An entity takes up to 200 fields, each with a name.',
  invalid_field_name: 'Give the field a name: one line of up to 120 characters.',
  invalid_field: 'A field’s text can hold up to 2,000 characters.',
  field_exists: 'The entity has a field with that name.',
  field_not_found: 'That field is no longer there.',
  too_many_fields: 'An entity takes up to 200 fields.',
  invalid_links: 'A link goes to another entity of the project.',
  invalid_link_label: 'A link’s label is one line of up to 80 characters.',
  invalid_link_note: 'A link’s line is up to 300 characters.',
  link_exists: 'The entity has that link already, under that label.',
  link_to_itself: 'A link goes to another entity, not to its own.',
  link_not_found: 'That link is no longer there.',
  too_many_links: 'An entity takes up to 200 links.',
  version_unreadable: 'That version holds what an entity can no longer keep.',
  entity_change_not_found: 'That change is no longer here.',
  entity_changed_since: 'The entity changed after that, so this change cannot be undone on its own: undo the later ones first, or bring back a version.',
  entity_undone_already: 'That change is undone already.',
  version_not_found: 'That version is no longer here.',
  version_current: 'It is as that version has it already.',
  version_deleted: 'That version is the one that deleted it: bring back an earlier one.',
  document_changed: 'The document was changed elsewhere meanwhile.',
  document_too_large: 'A document can hold up to 1 MB.',
  invalid_document_name: 'Give the document a name of up to 120 characters, without / \\ : * ? " < > |.',
  summaries_off: 'Summaries are not set up on this board.',
  summary_unreachable: 'The model that writes summaries does not answer. Try again later.',
  summary_failed: 'The model could not write the summary. Try again later.',
  summary_too_long: 'The summary came out longer than 3,000 characters, even when asked again for a shorter one. Nothing went into memory.',
  in_memory_already: 'That document is in Memory already.',
  nothing_to_summarize: 'There is nothing to summarize: the text is empty.',
  too_long_to_summarize: 'That is too long to summarize: over 400,000 characters.',
  memory_change_not_found: 'That change of the memory is no longer here.',
  memory_changed_since: 'The document changed after that, so this change cannot be undone on its own: undo the later ones first.',
  memory_undone_already: 'That change is undone already.',
  invalid_seen: 'The page sent a time the board cannot read.',
  invalid_email: 'That is not an email address.',
  adr_not_found: 'That decision is no longer here.',
  adr_changed: 'The decision was changed elsewhere meanwhile. It is shown as it is now.',
  adr_decided: 'That decision is taken already: propose a new one that supersedes it.',
  invalid_adrs: 'Pick the decisions first.',
  adr_too_large: 'A decision’s text can hold up to 1 MB.',
  owner_on_page: 'Only the project’s owners decide on its decisions.',
  invalid_adr_title: 'Give the decision a title (up to 200 characters).',
  invalid_supersedes: 'Only an accepted decision can be superseded.',
  invalid_decision: 'That decision cannot go that way.',
  reason_required: 'Say why it is rejected.',
  invalid_reason: 'Keep the reason under 2,000 characters.',
  invalid_input: 'That is not something the board can keep.',
  review_not_found: 'That review is no longer here.',
  finding_not_found: 'That finding is not in this review.',
  finding_triaged: 'That finding is triaged already: take its triage back first.',
  finding_untriaged: 'That finding is not triaged yet.',
  findings_untriaged: 'A code review of this card has findings to triage first: see its Reviews.',
  invalid_findings: 'Pick the findings first.',
  invalid_skill_name: 'A skill’s name takes up to 40 lower case letters, digits and dashes, starting with a letter or digit.',
  invalid_skill_files: 'A skill carries up to 20 documents of its own project, each once.',
  skill_not_found: 'That skill is no longer here.',
  skill_name_taken: 'This project has a skill of that name: give this one another.',
  skill_job_taken: 'Another skill that is on extends the same job: turn it off first.',
  skill_changed: 'It changed meanwhile: read it again before you save.',
  proposal_not_found: 'That proposal is no longer here.',
  proposal_decided: 'That proposal is decided already.',
  proposal_behind: 'The skill changed since this was proposed: read what it changes against the skill as it is now.',
  template_name_taken: 'You have a template of that name.',
  template_not_found: 'That template is no longer here.',
  member_not_found: 'That person is no longer a member.',
  // A workspace's settings and billing (MI-34, MI-32).
  workspace_admin_only: 'Only the workspace’s admins can do that.',
  last_admin: 'The workspace needs another admin first.',
  sole_owner: ({ projects = [] } = {}) => `They are the only owner of ${projects.join(', ')}: make someone else an owner there first.`,
  already_member: 'That person is in the workspace already.',
  invalid_role: 'Choose a role.',
  invitation_not_found: 'That invitation is no longer here.',
  billing_not_configured: 'Payments are not open yet: Stripe is not set up.',
  subscribed: 'The workspace has a subscription: change its plan in Billing and plan.',
  no_subscription: 'The workspace has no subscription yet.',
  no_inbox_key: 'Open and save the vault once in the page first.',
  cannot_disable_self: 'You cannot disable your own account.',
  tenant_exists: 'A workspace with that id already exists.',
  tenant_not_found: 'That workspace is not one of yours.',
  // A project from its export (MI-41).
  invalid_zip: ({ why } = {}) => `That is not an export of a project${why ? ` (${why})` : ''}.`,
  invalid_export: ({ why } = {}) => `That .zip is not an export of one project${why ? `: ${why}` : ''}.`,
  zip_too_large: 'That export is too large to bring in from the page.',
  body_too_large: 'That file is too large.',
  // The console's emails (MI-44).
  email_not_found: 'That email is no longer one Mem-Island sends.',
  invalid_subject: 'Give the email a subject, on one line of up to 200 characters.',
  invalid_email_body: 'Give the email a body of up to 20,000 characters.',
  invalid_enabled: 'That email cannot be turned off.',
  unknown_placeholder: ({ placeholder } = {}) => `This email has no {{${placeholder ?? '…'}}}: use one of those listed.`,
  email_not_configured: 'Email is not set up here (MAIL_FROM), so nothing can be sent.',
  email_failed: ({ message } = {}) => `The email was not sent${message ? `: ${message}` : ''}.`,
  read_only_token: 'This token can only read the board.',
  workspace_read_only: 'This workspace is read only: you can read it and export it, not change it.',
  // Over the workspace's plan (MI-28): Personal's limits, which Team lifts.
  plan_limit: ({ limit, most } = {}) =>
    `${
      {
        projects: `A Personal workspace holds ${most ?? 3} projects at most`,
        people: `A Personal workspace holds ${most ?? 3} people at most`,
        admins: 'A Personal workspace has one admin',
        admin_makes_projects: 'In a Personal workspace only its admin makes projects',
      }[limit] ?? 'The workspace’s plan has no room for that'
    }: Team lifts the limit.`,
  invalid_slug: 'Use lowercase letters, digits and dashes.',
  email_taken: 'Another account uses that address.',
  INVALID_EMAIL_OR_PASSWORD: 'Wrong email or password.',
  EMAIL_NOT_VERIFIED: 'Verify your email first: enter the code it was sent.',
  USER_ALREADY_EXISTS: 'An account with that email exists. Sign in instead.',
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: 'An account with that email exists. Sign in instead.',
  INVALID_OTP: 'That code is not right.',
  OTP_EXPIRED: 'That code has expired. Ask for a new one.',
  PASSWORD_TOO_SHORT: 'Use a longer password.',
  INVALID_ORIGIN: 'This address is not allowed to sign in. Ask the admin to add it.',
};

const state = {
  projects: [],
  projectId: null,
  project: null,
  cards: [],
  files: [],
  documents: [],
  // The project's ADRs, without their text (the Decisions view reads one in full).
  adrs: [],
  // The tree of categories its ADRs are in, and which each is in by its number (MI-93): the Decisions view's.
  adrCategories: { categories: [], placed: {} },
  // The project's code reviews, without their findings (the Reviews view reads one in full).
  reviews: [],
  // The project's skills, without their steps (the Skills view reads one in full).
  skills: [],
  // The folders of its Files, one level: { id, name }.
  folders: [],
  // What waits on the user in every project (GET /api/inbox, the Dashboard's), read again with the projects.
  inbox: null,
  problems: [],
  error: null,
  q: '',
  // Counts the times the board's filter was cleared from elsewhere (showOnBoard), for its field to follow.
  filterCleared: 0,
  tag: 'all',
  showAllDone: false,
  dialog: null,
  // The vault's page (VaultView.jsx): the open vault, kept while the page shows another view.
  vault: null,
  // Until the session and the first project are read; the account's name while signed in;
  // signedOut while the sign-in page shows.
  loading: true,
  account: null,
  signedOut: false,
  // The sign-in page: which of its forms shows, and the address typed so far.
  auth: { view: 'signin', email: '' },
};
// started counts the drags, so that a reload on its way when one began knows its cards are older than the move.
// What is dragged on the board: a card (`key`), or a group's cards in a column (`group`: its name and
// keys, MI-66; `key` then its first, so that reloads wait for the drag all the same).
const drag = { key: null, group: null, reloadPending: false, dropped: false, started: 0 };

const $ = (sel) => document.querySelector(sel);

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value == null || value === false) continue;
    if (name === 'class') el.className = value;
    else if (name.startsWith('on')) el.addEventListener(name.slice(2), value);
    else if (value === true) el.setAttribute(name, '');
    else el.setAttribute(name, value);
  }
  for (const child of children.flat()) {
    if (child == null || child === false || child === '') continue;
    el.append(child instanceof Node ? child : String(child));
  }
  return el;
}

// ---------------------------------------------------------------------------
// Preferences (this browser only)

const prefs = (() => {
  try {
    return JSON.parse(localStorage.getItem('mem-island.prefs') || '{}');
  } catch {
    return {};
  }
})();

function savePrefs() {
  try {
    localStorage.setItem('mem-island.prefs', JSON.stringify(prefs));
  } catch {
    // Not kept: fine.
  }
}

// ---------------------------------------------------------------------------
// API

// /auth/* is sign-in, Better Auth inside the app, on this origin (the Worker passes it on): it
// keeps the sign-in in a cookie and gives this page short-lived tokens, which every request
// to the API carries. The local server has none of this, and says so in /api/health.
const cloud = { on: false, session: null, token: null, expires: 0, pending: null, claims: null };
/** The board's MCP server, which may have an address of its own: the session says which. */
export const mcpUrl = () => cloud.session?.mcp ?? `${location.origin}/mcp`;
const timeZone = (() => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return '';
  }
})();

function jwtClaims(token) {
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(part), (c) => c.charCodeAt(0))));
  } catch {
    return null;
  }
}

/** A token for the API, from the sign-in cookie; null when signed out. */
function getToken(force = false) {
  if (!force && cloud.token && Date.now() < cloud.expires - 60_000) return Promise.resolve(cloud.token);
  cloud.pending ??= (async () => {
    try {
      const res = await fetch('/auth/token', { credentials: 'same-origin', cache: 'no-store' });
      const token = res.ok ? (await res.json()).token : null;
      cloud.claims = token ? jwtClaims(token) : null;
      cloud.token = cloud.claims ? token : null;
      cloud.expires = (cloud.claims?.exp ?? 0) * 1000;
      return cloud.token;
    } catch {
      return null;
    } finally {
      cloud.pending = null;
    }
  })();
  return cloud.pending;
}

/** The headers of a request to the API: the token in the cloud, and this window's time zone. */
async function authHeaders() {
  if (!cloud.on) return {};
  const token = await getToken();
  return {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(timeZone ? { 'X-Mem-Island-Time-Zone': timeZone } : {}),
    // The workspace the page works in, for a person in several (MI-31).
    ...(prefs.workspace ? { 'X-Mem-Island-Tenant': prefs.workspace } : {}),
  };
}

/** Works in another of the person's workspaces (MI-31): the page starts again in it. */
function switchWorkspace(slug) {
  prefs.workspace = slug;
  delete prefs.project;
  savePrefs();
  location.hash = '';
  location.reload();
}

/** A new workspace of one's own (MI-31), and the page in it. */
async function newWorkspace(name) {
  const { workspace } = await api('POST', '/api/workspaces', { name });
  switchWorkspace(workspace.slug);
}

/** Sign-in (Better Auth, cloud/auth-server.mjs), on this origin. Its refusals carry a code (INVALID_OTP…). */
async function authCall(path, body) {
  let res;
  try {
    res = await fetch(`/auth${path}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body ?? {}),
    });
  } catch {
    throw new Error('network');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.code || `http_${res.status}`);
  return data;
}

async function api(method, url, body, retry = true) {
  // A file goes as it is, anything else as JSON.
  const raw = body instanceof Blob;
  let res;
  try {
    res = await fetch(url, {
      method,
      headers: {
        'X-Mem-Island': '1',
        ...(await authHeaders()),
        ...(body ? { 'Content-Type': raw ? 'application/octet-stream' : 'application/json' } : {}),
      },
      body: body ? (raw ? body : JSON.stringify(body)) : undefined,
    });
  } catch {
    throw new Error('network');
  }
  if (res.status === 401 && cloud.on) {
    // The token ran out: one more try with a new one, else the sign-in page.
    if (retry && (await getToken(true))) return api(method, url, body, false);
    showSignIn();
    throw new Error('unauthorized');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `http_${res.status}`);
    // What the refusal says beside its code: plan_limit's limit, for one.
    err.details = data;
    throw err;
  }
  return data;
}

/** The project in the address: #<project>, then the page's view (#<project>/schedule…). */
const hashProject = () => {
  try {
    return decodeURIComponent(location.hash.slice(1).split('/')[0]);
  } catch {
    return '';
  }
};

const projectUrl = (id = state.projectId) => `/api/projects/${encodeURIComponent(id)}`;
const message = (err) => {
  const said = MESSAGES[err.message];
  return (typeof said === 'function' ? said(err.details) : said) || `Something went wrong (${err.message}).`;
};

export function toast(text) {
  notifications.show({ message: linked(text), autoClose: 3500 });
}

// ---------------------------------------------------------------------------
// Data

const cardByKey = (key) => state.cards.find((c) => c.key === key);
// Locally everyone owns everything; in the cloud the project says what this user may do.
const canWrite = () => !cloud.on || state.project?.role === 'owner' || state.project?.role === 'editor';
const isOwner = () => !cloud.on || state.project?.role === 'owner';
// The project's columns in their order: the four standard ones and any of its own.
const columns = () => state.project?.columns ?? [];
// A standard column's class is its id; the project's own share one, so that no id can clash.
const columnClass = (column) => (column.standard ? column.id : 'custom');
const tagOf = (id) => state.project?.tags.find((t) => t.id === id);
const keyNumber = (key) => Number(/-(\d+)$/.exec(key)?.[1] ?? 0);
const byOrder = (a, b) => a.order - b.order || keyNumber(a.key) - keyNumber(b.key);

// The search ignores case and accents: σημειωσεις finds Σημειώσεις.
const fold = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/ς/g, 'σ');

function visible(card) {
  if (state.tag !== 'all' && card.tag !== state.tag) return false;
  // Concerns me (MI-73): the cards waiting on the user, mentioning them, or that they made.
  if (state.mine && !card.concernsYou) return false;
  if (!state.q) return true;
  const hay = fold(`${card.key} ${card.title} ${card.group} ${card.body}`);
  return fold(state.q)
    .split(/\s+/)
    .every((word) => hay.includes(word));
}

async function refreshProjects() {
  try {
    state.projects = (await api('GET', '/api/projects')).projects;
  } catch (err) {
    state.error = err.message;
  }
  await refreshInbox();
  render();
}

/** What waits on the user, in every project: it changes with them, so it is read with them. */
async function refreshInbox() {
  if (!cloud.on) return;
  try {
    state.inbox = (await api('GET', '/api/inbox')).inbox;
  } catch {
    // The last one read stays until the next change.
  }
}

async function openProject(id) {
  state.projectId = id;
  state.tag = 'all';
  state.mine = false;
  state.q = '';
  state.showAllDone = Boolean(id && prefs.doneShown?.[id]);
  if (id) {
    prefs.project = id;
    savePrefs();
    if (hashProject() !== id) {
      // The dashboard stays the dashboard, of the project opened now; any other view goes to its tasks.
      const view = location.hash.split('/')[1] === 'dashboard' ? '/dashboard' : '';
      history.replaceState(null, '', `#${encodeURIComponent(id)}${view}`);
    }
  }
  await reloadProject();
  // A card's address opens the card once its project is read (MI-45).
  syncCard();
}

async function reloadProject() {
  if (drag.key) {
    drag.reloadPending = true;
    return;
  }
  if (!state.projectId) {
    state.project = null;
    state.cards = [];
    state.files = [];
    state.documents = [];
    state.folders = [];
    state.adrs = [];
    state.adrCategories = { categories: [], placed: {} };
    state.reviews = [];
    state.skills = [];
    state.problems = [];
  } else {
    try {
      const drags = drag.started;
      const data = await api('GET', projectUrl());
      // A card was dragged while it was on its way: what it brings may be older than the move, and
      // would draw the card back where it was. Wait for the drag to end, or ask again once it has.
      if (drag.started !== drags) {
        if (!drag.key) return reloadProject();
        drag.reloadPending = true;
        return;
      }
      state.project = data.project;
      state.cards = data.cards;
      state.files = data.files ?? [];
      state.documents = data.documents ?? [];
      state.folders = data.folders ?? [];
      state.adrs = data.adrs ?? [];
      state.adrCategories = data.adrCategories ?? { categories: [], placed: {} };
      state.reviews = data.reviews ?? [];
      state.skills = data.skills ?? [];
      state.problems = data.problems ?? [];
      state.error = null;
    } catch (err) {
      state.project = null;
      state.cards = [];
      state.files = [];
      state.documents = [];
      state.folders = [];
      state.adrs = [];
      state.adrCategories = { categories: [], placed: {} };
      state.reviews = [];
      state.skills = [];
      state.problems = [];
      if (err.message === 'project_not_found') {
        // Its folder was removed or renamed on disk: show another project.
        await refreshProjects();
        const next = state.projects.find((p) => p.id !== state.projectId)?.id ?? null;
        closeDialog();
        return openProject(next);
      }
      state.error = err.message;
    }
  }
  render();
}

let reloadTimer;
function scheduleReload() {
  clearTimeout(reloadTimer);
  reloadTimer = setTimeout(async () => {
    await refreshProjects();
    await reloadProject();
  }, 80);
}

function onEvent(data) {
  let msg;
  try {
    msg = JSON.parse(data);
  } catch {
    return;
  }
  if (msg.project === '*' || msg.project === state.projectId) scheduleReload();
  else refreshProjects();
}

function connectEvents() {
  if (cloud.on) {
    followCloudEvents();
    return;
  }
  const events = new EventSource('/api/events');
  let opened = false;
  events.onopen = () => {
    // After a restart of the server, catch up on whatever changed meanwhile.
    if (opened) scheduleReload();
    opened = true;
  };
  events.onmessage = (e) => onEvent(e.data);
}

/** How long a hidden tab keeps its stream, so that a glance at another tab costs no reload. */
const HIDDEN_MS = 60_000;
/**
 * How long a window without focus keeps its stream (MI-39). A browser counts a window behind
 * others, or on a locked screen, as visible (Chrome on Linux does), so that such a tab would hold
 * its stream for good; and a board left in sight on a second screen stops following too.
 */
const UNFOCUSED_MS = 10 * 60_000;

/**
 * Resolves once the tab is in sight, and has focus if `needsFocus()` says so, or once the events
 * are given up (signing out).
 */
function inSight(signal, needsFocus) {
  const ready = () => signal.aborted || (!document.hidden && (!needsFocus() || document.hasFocus()));
  if (ready()) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      if (!ready()) return;
      document.removeEventListener('visibilitychange', done);
      window.removeEventListener('focus', done);
      signal.removeEventListener('abort', done);
      resolve();
    };
    document.addEventListener('visibilitychange', done);
    window.addEventListener('focus', done);
    signal.addEventListener('abort', done);
  });
}

/**
 * The cloud's events, read with fetch so that the request carries its token. The server ends
 * the stream when the token does; it is opened again with a new one, and whatever changed
 * meanwhile is read again. A tab out of sight holds none (MI-39): an open stream reads Postgres
 * every moment, which on Neon was billed around the clock; on the VPS it is only work nobody
 * sees. A minute after the tab is hidden it ends, and once the tab is seen it opens again;
 * ten minutes after its window lost focus it ends too, and opens again when the window has focus.
 */
async function followCloudEvents({ hiddenMs = HIDDEN_MS, unfocusedMs = UNFOCUSED_MS } = {}) {
  let opened = false;
  // Ended for the lack of focus: it opens again on focus alone, not on a glance.
  let untilFocus = false;
  cloud.events = new AbortController();
  const { signal } = cloud.events;
  for (let wait = 1000; cloud.session && !signal.aborted; ) {
    await inSight(signal, () => untilFocus);
    if (!cloud.session || signal.aborted) break;
    untilFocus = false;
    const stream = new AbortController();
    const end = () => stream.abort();
    let away;
    // On blur, document.hasFocus() is already false; on focus, true.
    const look = (e) => {
      clearTimeout(away);
      const focused = e?.type === 'focus' || (e?.type !== 'blur' && document.hasFocus());
      if (document.hidden) away = setTimeout(end, hiddenMs);
      else if (!focused)
        away = setTimeout(() => {
          untilFocus = true;
          end();
        }, unfocusedMs);
    };
    signal.addEventListener('abort', end);
    document.addEventListener('visibilitychange', look);
    window.addEventListener('focus', look);
    window.addEventListener('blur', look);
    look();
    try {
      const res = await fetch('/api/events', { headers: await authHeaders(), cache: 'no-store', signal: stream.signal });
      if (res.status === 401) await getToken(true);
      else if (res.ok && res.body) {
        if (opened) scheduleReload();
        opened = true;
        wait = 1000;
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          for (let at = buffer.indexOf('\n\n'); at !== -1; at = buffer.indexOf('\n\n')) {
            const data = buffer
              .slice(0, at)
              .split('\n')
              .filter((line) => line.startsWith('data: '))
              .map((line) => line.slice(6))
              .join('\n');
            buffer = buffer.slice(at + 2);
            if (data) onEvent(data);
          }
        }
      }
    } catch {
      // The connection dropped: it is opened again below.
    } finally {
      clearTimeout(away);
      document.removeEventListener('visibilitychange', look);
      window.removeEventListener('focus', look);
      window.removeEventListener('blur', look);
      signal.removeEventListener('abort', end);
    }
    // Ended because the tab was hidden, or its window long without focus: opened again as soon as it is seen, or has focus.
    if (stream.signal.aborted) continue;
    await new Promise((resolve) => setTimeout(resolve, wait));
    wait = Math.min(wait * 2, 30_000);
  }
}

/**
 * A change shown before it is saved. Whom it waits on (MI-72) goes as a member's id and comes
 * back as the member: the card shows it once saved.
 */
function showPatch(card, { waitingOn, ...patch }) {
  Object.assign(card, patch);
}

/** The card as the server saved it: one that no longer waits on anyone forgets whom. */
function settle(card, saved) {
  Object.assign(card, saved);
  if (!saved.waitingOn) delete card.waitingOn;
}

async function patchCard(key, patch) {
  const card = cardByKey(key);
  if (card) showPatch(card, patch);
  render();
  try {
    const { card: saved } = await api('PATCH', `${projectUrl()}/cards/${encodeURIComponent(key)}`, patch);
    const local = cardByKey(key);
    if (local) settle(local, saved);
    render();
  } catch (err) {
    toast(message(err));
    await reloadProject();
  }
}

/**
 * Changes several cards at once (MI-66: a group moved), each `{ key, patch }`: shown at once, saved
 * together; a refusal says so once and reads the board again.
 */
export async function patchCards(changes) {
  if (!changes.length) return;
  for (const { key, patch } of changes) {
    const card = cardByKey(key);
    if (card) showPatch(card, patch);
  }
  render();
  const results = await Promise.allSettled(changes.map(({ key, patch }) => api('PATCH', `${projectUrl()}/cards/${encodeURIComponent(key)}`, patch)));
  results.forEach((r, i) => {
    const local = r.status === 'fulfilled' && cardByKey(changes[i].key);
    if (local) settle(local, r.value.card);
  });
  render();
  const refused = results.find((r) => r.status === 'rejected');
  if (refused) {
    toast(message(refused.reason));
    await reloadProject();
  }
}

/**
 * Whether a group's cards are folded in a column (MI-66): folded unless opened (MI-99), the opened
 * ones kept for each project in this browser. What MI-66 kept folded is left aside.
 */
export function groupFolded(status, group) {
  return !prefs.opened?.[state.projectId]?.includes(`${status}\n${group}`);
}

export function foldGroup(status, group, on) {
  const id = `${status}\n${group}`;
  const kept = (prefs.opened?.[state.projectId] ?? []).filter((f) => f !== id);
  prefs.opened = { ...prefs.opened, [state.projectId]: on ? (kept.length ? kept : undefined) : [...kept, id] };
  delete prefs.folded;
  savePrefs();
  render();
}

/** Whether a column is minimized (MI-82): kept for each project in this browser, as its folded groups are. */
export function columnFolded(status) {
  return Boolean(prefs.columnsFolded?.[state.projectId]?.includes(status));
}

export function foldColumn(status, on) {
  const kept = (prefs.columnsFolded?.[state.projectId] ?? []).filter((c) => c !== status);
  prefs.columnsFolded = { ...prefs.columnsFolded, [state.projectId]: on ? [...kept, status] : kept.length ? kept : undefined };
  savePrefs();
  render();
}

// ---------------------------------------------------------------------------
// Rendering: the React components follow `state`; render() tells them it changed.

const listeners = new Set();
let version = 0;

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const getVersion = () => version;

export function render() {
  version += 1;
  for (const listener of listeners) listener();
}

export const problemCount = (n) => (n === 1 ? '1 problem' : `${n} problems`);

// ---------------------------------------------------------------------------
// Dialogs: the card's (view, edit, new), which React draws (CardModal.jsx) from state.dialog.

// The card's address (MI-45): true while the card's dialog was opened over another view of this
// page, its address pushed after that view's, so that closing it goes Back to that view.
let cardPushed = false;

/** Closes the card's dialog; at the card's address, the address before it comes back. */
function closeDialog() {
  const atCard = parseRoute().view === 'card';
  state.dialog = null;
  if (atCard) {
    if (cardPushed) {
      cardPushed = false;
      history.back();
    } else location.replace(`#${encodeURIComponent(state.projectId ?? '')}`);
  }
  render();
}

/** Closes the card's dialog for another view, which takes the card's place in the history (go). */
function leaveCard() {
  cardPushed = false;
  state.dialog = null;
  render();
}

/**
 * The card's dialog follows the address: a card's address opens it (on load, on Back or Forward,
 * a link), and another address closes it. A key that is not on the board says so, and the board
 * shows.
 */
export function syncCard() {
  const route = parseRoute();
  const d = state.dialog;
  const cardShown = d && (d.mode === 'view' || d.mode === 'edit');
  if (route.view !== 'card') {
    cardPushed = false;
    if (cardShown) {
      state.dialog = null;
      render();
    }
    return;
  }
  if (!state.project || state.projectId !== hashProject()) return;
  if (!cardByKey(route.key)) {
    if (cardShown) state.dialog = null;
    cardPushed = false;
    toast(`${route.key} is not a card of ${state.project.name}.`);
    location.replace(`#${encodeURIComponent(state.projectId)}`);
    render();
    return;
  }
  if (cardShown && d.key === route.key) return;
  state.dialog = { mode: 'view', key: route.key };
  render();
}

function formatDay(day) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(day || '');
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

function formatInstant(iso) {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const COLUMNS_MAX = 12;


// ---------------------------------------------------------------------------
// The vault: a project's environment variables (in lists the owner names freely), files and
// notes, encrypted here in the page with AES-256-GCM. env.json holds the variables, the notes
// and the index of the files, encrypted with a random data key; the data key is encrypted with
// a key derived from the owner's passphrase (PBKDF2), and each file on its own with the data
// key in vault/<id>. The server, an export and the backups only ever hold ciphertext. The
// passphrase and its keys stay in this window's memory until Lock, VAULT_LOCK_AFTER without
// use, or the window closes.

const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const ENV_ITERATIONS = 600_000;
const ENV_MIN_PASSPHRASE = 10;
const VAULT_LOCK_AFTER = 15 * 60_000;
const FILE_MAX = 5 * 1024 * 1024;
const BLOB_ID = /^[0-9a-f]{32}$/;
const vault = { passphrase: null, keys: new Map(), timer: null };
// vault.passphrase: the passphrase this window was unlocked with, for the vaults that are not
// shared; a shared vault's key is kept in vault.keys alone.

function toBase64(bytes) {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

const fromBase64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
const kdfId = (kdf) => `${kdf.iterations}:${kdf.salt}`;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const randomId = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');

function newKdf() {
  return { name: 'PBKDF2', hash: 'SHA-256', iterations: ENV_ITERATIONS, salt: toBase64(crypto.getRandomValues(new Uint8Array(16))) };
}

async function deriveEnvKey(passphrase, kdf) {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: kdf.hash, salt: fromBase64(kdf.salt), iterations: kdf.iterations },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

const newDataKey = () => crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);

/** The bytes encrypted with key: a random 12-byte IV, then the ciphertext and its tag. */
async function sealBytes(key, bytes, aad) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, ...(aad ? { additionalData: aad } : {}) }, key, bytes));
  const out = new Uint8Array(12 + sealed.length);
  out.set(iv);
  out.set(sealed, 12);
  return out;
}

async function openBytes(key, bytes, aad) {
  const params = { name: 'AES-GCM', iv: bytes.subarray(0, 12), ...(aad ? { additionalData: aad } : {}) };
  return new Uint8Array(await crypto.subtle.decrypt(params, key, bytes.subarray(12)));
}

/** env.json's content: the payload under the data key, and the data key under the passphrase's key. */
async function encryptEnv(payload, dataKey, kek, kdf) {
  const key = await sealBytes(kek, new Uint8Array(await crypto.subtle.exportKey('raw', dataKey)));
  const data = await sealBytes(dataKey, new TextEncoder().encode(JSON.stringify(payload)));
  return { version: 2, cipher: 'AES-256-GCM', kdf, key: toBase64(key), iv: toBase64(data.subarray(0, 12)), data: toBase64(data.subarray(12)) };
}

/**
 * The payload of env.json and its data key, null for a version 1 file, which was encrypted
 * with the passphrase's key itself. Fails when kek is not the passphrase's key.
 */
async function decryptEnv(env, kek) {
  let dataKey = null;
  if (env.version === 2) {
    const raw = await openBytes(kek, fromBase64(env.key));
    dataKey = await crypto.subtle.importKey('raw', raw, 'AES-GCM', true, ['encrypt', 'decrypt']);
  }
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(env.iv) }, dataKey ?? kek, fromBase64(env.data));
  return { payload: vaultPayload(JSON.parse(new TextDecoder().decode(plain))), dataKey };
}

function vaultPayload(raw) {
  const text = (value) => String(value ?? '');
  const array = (value) => (Array.isArray(value) ? value : []);
  return {
    lists: array(raw?.lists).map((list) => ({
      name: text(list?.name),
      vars: array(list?.vars).map((v) => ({ name: text(v?.name), value: text(v?.value) })),
    })),
    notes: array(raw?.notes).map((note) => ({ title: text(note?.title), body: text(note?.body) })),
    files: array(raw?.files)
      .filter((file) => BLOB_ID.test(file?.id ?? ''))
      .map((file) => ({ id: file.id, name: text(file.name) || 'file', type: text(file.type), size: Number(file.size) || 0, added: text(file.added) })),
    inbox:
      typeof raw?.inbox?.privateKey === 'string' && typeof raw?.inbox?.publicKey === 'string'
        ? { privateKey: raw.inbox.privateKey, publicKey: raw.inbox.publicKey }
        : null,
  };
}

// The inbox: files sent to the vault by the command line or an agent, which know only its
// public key. Each is sealed with ECDH P-256, HKDF-SHA-256 and AES-256-GCM: a version byte (1),
// the sender's one-time public key (65 bytes), then the IV, the ciphertext and its tag, with
// the file's name as additional data. The private key is in the vault, under its data key.
// The label the vaults were made with, kept: files already sealed for a vault open with it alone.
const INBOX_INFO = new TextEncoder().encode('kanban inbox v1');
const ECDH = { name: 'ECDH', namedCurve: 'P-256' };

async function newInboxKeys() {
  const pair = await crypto.subtle.generateKey(ECDH, true, ['deriveBits']);
  return {
    privateKey: toBase64(new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey))),
    publicKey: toBase64(new Uint8Array(await crypto.subtle.exportKey('spki', pair.publicKey))),
  };
}

async function openSealed(inbox, sealed, name) {
  if (!inbox || sealed[0] !== 1 || sealed.length < 66 + 28) throw new Error('file_unreadable');
  const privateKey = await crypto.subtle.importKey('pkcs8', fromBase64(inbox.privateKey), ECDH, false, ['deriveBits']);
  const sender = sealed.subarray(1, 66);
  const theirs = await crypto.subtle.importKey('raw', sender, ECDH, false, []);
  const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: theirs }, privateKey, 256);
  const material = await crypto.subtle.importKey('raw', shared, 'HKDF', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: sender, info: INBOX_INFO }, material, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  return openBytes(key, sealed.subarray(66), new TextEncoder().encode(name)).catch(() => {
    throw new Error('file_unreadable');
  });
}

// A shared project's vault opens for whoever knows its passphrase, so it needs one of its own:
// never the passphrase of the owner's other vaults (vault.personal), which this window then
// keeps for the projects that are not shared.
const sharedProject = (projectId) => cloud.on && (state.projects.find((p) => p.id === projectId)?.members ?? 1) > 1;

function newPassphrase() {
  const letters = 'abcdefghijkmnpqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  const chars = [...bytes].map((b) => letters[b % letters.length]).join('');
  return chars.match(/.{4}/g).join('-');
}

/** Keeps the passphrase (unless it is a shared vault's) and a key derived from it for this window. */
function remember(passphrase, kdf, kek, shared = false) {
  if (!shared) vault.passphrase = passphrase;
  vault.keys.set(kdfId(kdf), kek);
  touchVault();
}

/** Draws the vault's page again, when d is the vault it shows. */
function refresh(d) {
  if (state.vault === d) render();
}

function touchVault() {
  clearTimeout(vault.timer);
  if (vault.passphrase || vault.keys.size) vault.timer = setTimeout(lockVault, VAULT_LOCK_AFTER);
}

function lockVault() {
  clearTimeout(vault.timer);
  vault.passphrase = null;
  vault.keys.clear();
  const d = state.vault;
  if (d?.kek) {
    Object.assign(d, { phase: d.env ? 'locked' : 'new', kek: null, kdf: null, dataKey: null, lists: [], notes: [], files: [], importing: false, confirmDelete: false });
    render();
  }
}

function checkPassphrase(first, second) {
  if (first.length < ENV_MIN_PASSPHRASE) return `Use at least ${ENV_MIN_PASSPHRASE} characters. A few unrelated words make a strong one.`;
  if (first !== second) return 'The two passphrases differ.';
  return '';
}

function closingQuote(text, quote) {
  for (let i = 0; i < text.length; i += 1) {
    if (quote === '"' && text[i] === '\\') i += 1;
    else if (text[i] === quote) return i;
  }
  return -1;
}

/** Reads NAME=value lines as .env files hold them: export, quotes and # comments. */
function parseDotenv(text) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const vars = [];
  for (let i = 0; i < lines.length; i += 1) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(lines[i]);
    if (!m) continue;
    let value = m[2];
    const quote = value[0];
    if (quote === '"' || quote === "'") {
      // A quoted value may go on over the next lines until its closing quote.
      value = value.slice(1);
      let end;
      while ((end = closingQuote(value, quote)) === -1 && i + 1 < lines.length) value += `\n${lines[++i]}`;
      if (end !== -1) value = value.slice(0, end);
      if (quote === '"') value = value.replace(/\\([\s\S])/g, (_, c) => ({ n: '\n', r: '\r', t: '\t' })[c] ?? c);
    } else {
      value = value.replace(/\s+#.*$/, '').trim();
    }
    vars.push({ name: m[1], value });
  }
  return vars;
}

function dotenvValue(value) {
  if (/^[\w@%+=:,./~-]*$/.test(value)) return value;
  if (!/['\n\r]/.test(value)) return `'${value}'`;
  return `"${value.replace(/[\\"]/g, '\\$&').replace(/\n/g, '\\n').replace(/\r/g, '\\r')}"`;
}

const dotenv = (vars) => vars.map((v) => `${v.name}=${dotenvValue(v.value)}\n`).join('');

async function copySecret(text, done) {
  try {
    await navigator.clipboard.writeText(text);
    toast(done);
  } catch {
    toast('This window cannot copy to the clipboard.');
  }
}

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Number((bytes / 1024).toFixed(1))} KB`;
  return `${Number((bytes / 1024 / 1024).toFixed(1))} MB`;
}

const vaultUrl = (projectId, blob) => `${projectUrl(projectId)}/vault${blob ? `/${blob}` : ''}`;
const waitingUrl = (projectId, name) => `${projectUrl(projectId)}/files/${encodeURIComponent(name)}`;

/** A file's bytes from the server, which api() would read as JSON. */
async function fetchBytes(url) {
  let res;
  try {
    res = await fetch(url, { headers: await authHeaders() });
  } catch {
    throw new Error('network');
  }
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `http_${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

/** Opens the project's vault on its page: unlocked already when this window has its key. */
async function openVault(projectId = state.projectId, tab = 'vars') {
  if (!projectId) return;
  const d = { mode: 'vault', phase: 'loading', projectId, tab, env: null, kek: null, kdf: null, dataKey: null, lists: [], current: 0, notes: [], currentNote: 0, files: [] };
  state.vault = d;
  render();
  try {
    d.env = (await api('GET', `${projectUrl(projectId)}/env`)).env;
    if (d.env) {
      // Unlocked already, or saved with the passphrase this window was unlocked with.
      const cached = vault.keys.get(kdfId(d.env.kdf));
      let opened = cached ? await openWith(d.env, cached).catch(() => null) : null;
      if (!opened && vault.passphrase && !sharedProject(projectId)) {
        const passphrase = vault.passphrase;
        opened = await openWith(d.env, await deriveEnvKey(passphrase, d.env.kdf)).catch(() => null);
        if (opened) remember(passphrase, d.env.kdf, opened.kek);
      }
      if (opened) showVault(d, opened);
      else d.phase = 'locked';
    } else if (vault.passphrase && !sharedProject(projectId)) {
      // A project's first vault takes the passphrase this window is unlocked with.
      const kdf = newKdf();
      const kek = await deriveEnvKey(vault.passphrase, kdf);
      remember(vault.passphrase, kdf, kek);
      showVault(d, { kek, kdf, dataKey: await newDataKey(), payload: vaultPayload({}) });
    } else {
      d.phase = 'new';
    }
  } catch (err) {
    if (state.vault === d) {
      state.vault = null;
      render();
    }
    toast(message(err));
    return;
  }
  refresh(d);
}

/** The vault in env, opened with the passphrase's key; a version 1 file gets a data key. */
async function openWith(env, kek) {
  const { payload, dataKey } = await decryptEnv(env, kek);
  return { kek, kdf: env.kdf, dataKey: dataKey ?? (await newDataKey()), payload };
}

const newEnvList = () => ({ name: '', rows: [{ name: '', value: '', shown: true }] });
const clampIndex = (i, list) => Math.min(Math.max(i, 0), Math.max(list.length - 1, 0));

function showVault(d, { kek, kdf, dataKey, payload }, { list = d.current, note = d.currentNote } = {}) {
  Object.assign(d, {
    phase: 'open',
    kek,
    kdf,
    dataKey,
    importing: false,
    confirmDelete: false,
    lists: payload.lists.map((l) => ({ name: l.name, rows: l.vars.map((v) => ({ ...v, shown: false })) })),
    notes: payload.notes.map((n) => ({ ...n })),
    files: payload.files.map((f) => ({ ...f })),
    inbox: payload.inbox ?? null,
  });
  if (!d.lists.length) d.lists.push(newEnvList());
  d.current = clampIndex(list, d.lists);
  d.currentNote = clampIndex(note, d.notes);
}

/** A list's variables as they will be saved, or what is wrong with them and where. */
function checkEnvList(list) {
  const vars = [];
  const seen = new Set();
  for (const [i, row] of list.rows.entries()) {
    const name = row.name.trim();
    if (!name && !row.value) continue;
    let problem = '';
    if (!name) problem = 'Give every value a name.';
    else if (!ENV_NAME.test(name)) problem = `${name} is not a variable name: use letters, digits and _, not starting with a digit.`;
    else if (seen.has(name)) problem = `${name} is listed twice.`;
    if (problem) return { problem, focus: `[data-env-row="${i}"]` };
    seen.add(name);
    vars.push({ name, value: row.value });
  }
  return { vars };
}

/** Shows the tab and the list or note a problem is in, says what it is and puts the cursor there. */
function showVaultProblem(d, where, problem, focus) {
  if (Object.entries(where).some(([k, v]) => d[k] !== v) || d.importing) {
    Object.assign(d, where, { importing: false, confirmDelete: false });
    refresh(d);
  }
  toast(problem);
  setTimeout(() => document.querySelector(focus)?.focus(), 0);
}

/** The lists as they will be saved, or null after showing what is wrong with them. */
function envLists(d) {
  const lists = [];
  const names = new Set();
  for (const [i, list] of d.lists.entries()) {
    const name = list.name.trim();
    let { vars, problem, focus } = checkEnvList(list);
    if (!problem && !name && !vars.length) continue; // a new list left empty
    if (!problem && !name) [problem, focus] = ['Give every list a name.', '#env-list-name'];
    else if (!problem && names.has(name.toLowerCase())) [problem, focus] = [`There are two lists called ${name}.`, '#env-list-name'];
    if (problem) {
      showVaultProblem(d, { tab: 'vars', current: i }, problem, focus);
      return null;
    }
    names.add(name.toLowerCase());
    lists.push({ name, vars });
  }
  return lists;
}

/** The notes as they will be saved, or null after showing what is wrong with them. */
function vaultNotes(d) {
  const notes = [];
  for (const [i, note] of d.notes.entries()) {
    const title = note.title.trim();
    if (!title && !note.body.trim()) continue; // a new note left empty
    if (!title) {
      showVaultProblem(d, { tab: 'notes', currentNote: i }, 'Give every note a title.', '#vault-note-title');
      return null;
    }
    notes.push({ title, body: note.body });
  }
  return notes;
}

async function busy(d, work) {
  d.busy = true;
  refresh(d);
  try {
    await work();
  } catch (err) {
    toast(message(err));
  } finally {
    d.busy = false;
    refresh(d);
  }
}

function startVault(d, passphrase) {
  return busy(d, async () => {
    const kdf = newKdf();
    const kek = await deriveEnvKey(passphrase, kdf);
    remember(passphrase, kdf, kek, sharedProject(d.projectId));
    showVault(d, { kek, kdf, dataKey: await newDataKey(), payload: vaultPayload({}) });
  });
}

function unlockVault(d, passphrase) {
  return busy(d, async () => {
    const opened = await openWith(d.env, await deriveEnvKey(passphrase, d.env.kdf)).catch(() => null);
    if (!opened) {
      toast('That is not the passphrase this vault was saved with.');
      return;
    }
    remember(passphrase, d.env.kdf, opened.kek, sharedProject(d.projectId));
    showVault(d, opened);
  });
}

/**
 * Saves the vault as shown, with a new passphrase when one is given: new files first, each
 * encrypted on its own, then env.json with the index that names them. Encrypted files the index
 * no longer names go after, and so do the unencrypted files in files/ now kept in the vault.
 */
function saveVault(d, passphrase) {
  const lists = envLists(d);
  const notes = lists && vaultNotes(d);
  if (!lists || !notes) return;
  const shown = { list: d.lists[d.current]?.name.trim(), note: d.notes[d.currentNote]?.title.trim() };
  return busy(d, async () => {
    let { kek, kdf } = d;
    if (passphrase) {
      kdf = newKdf();
      kek = await deriveEnvKey(passphrase, kdf);
    }
    for (const file of d.files.filter((f) => f.pending)) {
      const bytes = new Uint8Array(await file.pending.arrayBuffer());
      await api('PUT', vaultUrl(d.projectId, file.id), new Blob([await sealBytes(d.dataKey, bytes, new TextEncoder().encode(file.id))]));
      delete file.pending;
    }
    const migrated = d.files.filter((f) => f.from).map((f) => f.from);
    const files = d.files.map(({ id, name, type, size, added }) => ({ id, name, type, size, added }));
    if (cloud.on && !d.inbox) d.inbox = await newInboxKeys();
    const inbox = d.inbox;
    const env = await encryptEnv({ lists, notes, files, ...(inbox ? { inbox } : {}) }, d.dataKey, kek, kdf);
    const { env: saved } = await api('PUT', `${projectUrl(d.projectId)}/env`, {
      env,
      base: d.env?.updated ?? null,
      ...(cloud.on ? { inboxKey: inbox.publicKey } : {}),
    });
    if (passphrase) remember(passphrase, kdf, kek, sharedProject(d.projectId));
    d.env = saved;
    showVault(
      d,
      { kek, kdf, dataKey: d.dataKey, payload: { lists, notes, files, inbox } },
      { list: lists.findIndex((l) => l.name === shown.list), note: notes.findIndex((n) => n.title === shown.note) },
    );
    const kept = new Set(files.map((f) => f.id));
    for (const blob of (await api('GET', vaultUrl(d.projectId))).blobs) {
      if (!kept.has(blob)) await api('DELETE', vaultUrl(d.projectId, blob)).catch(() => {});
    }
    for (const name of migrated) await api('DELETE', waitingUrl(d.projectId, name)).catch(() => {});
    if (migrated.length) await reloadProject();
    toast(
      passphrase
        ? sharedProject(d.projectId)
          ? 'Saved with the new passphrase. Give it to the project’s other members.'
          : 'Saved with the new passphrase'
        : migrated.length
          ? cloud.on
            ? `Moved ${plural(migrated.length, 'file')} from the inbox into the vault`
            : `Encrypted ${plural(migrated.length, 'file')} into the vault and removed the unencrypted ${migrated.length === 1 ? 'copy' : 'copies'}`
          : `Saved ${plural(lists.length, 'list')}, ${plural(files.length, 'file')}, ${plural(notes.length, 'note')}`,
    );
  });
}

function renewVaultKeys(d, passphrase) {
  let renewed = false;
  return busy(d, async () => {
    const dataKey = await newDataKey();
    const files = [];
    for (const file of d.files) {
      if (file.pending) {
        files.push(file);
        continue;
      }
      const bytes = await openBytes(d.dataKey, await fetchBytes(vaultUrl(d.projectId, file.id)), new TextEncoder().encode(file.id)).catch(() => {
        throw new Error('file_unreadable');
      });
      const id = randomId();
      await api('PUT', vaultUrl(d.projectId, id), new Blob([await sealBytes(dataKey, bytes, new TextEncoder().encode(id))]));
      files.push({ ...file, id });
    }
    Object.assign(d, { files, dataKey, inbox: await newInboxKeys(), renew: false });
    renewed = true;
  }).then(() => renewed && saveVault(d, passphrase));
}

function importDotenv(d, text) {
  const found = parseDotenv(text);
  if (!found.length) {
    toast('No NAME=value lines found.');
    return;
  }
  const list = d.lists[d.current];
  let added = 0;
  let updated = 0;
  list.rows = list.rows.filter((r) => r.name.trim() || r.value);
  for (const v of found) {
    const row = list.rows.find((r) => r.name.trim() === v.name);
    if (row) {
      row.value = v.value;
      updated += 1;
    } else {
      list.rows.push({ ...v, shown: false });
      added += 1;
    }
  }
  d.importing = false;
  refresh(d);
  toast(`Added ${added}, updated ${updated}. Save to keep them.`);
}

/** Adds files to the vault as shown; Save encrypts and keeps them. One by the same name is replaced. */
function addVaultFiles(d, files, from = null) {
  const big = [];
  for (const file of files) {
    if (file.size > FILE_MAX) {
      big.push(file.name);
      continue;
    }
    d.files = d.files.filter((f) => f.name !== file.name);
    d.files.push({ id: randomId(), name: file.name, type: file.type ?? '', size: file.size, added: new Date().toISOString(), pending: file, ...(from ? { from: file.waiting ?? file.name } : {}) });
  }
  d.files.sort((a, b) => a.name.localeCompare(b.name));
  d.tab = 'files';
  d.confirmDelete = false;
  refresh(d);
  if (big.length) toast(`Larger than ${formatSize(FILE_MAX)}, left out: ${big.join(', ')}.`);
  else if (!from) toast(`${plural(files.length, 'file')} added. Save to keep ${files.length === 1 ? 'it' : 'them'}.`);
}

/** Takes the files waiting unencrypted in files/ into the vault and saves it. */
async function encryptWaitingFiles(d) {
  const waiting = [];
  try {
    for (const file of state.files.filter((f) => f.size <= FILE_MAX + 100)) {
      const bytes = await fetchBytes(waitingUrl(d.projectId, file.sealed ? file.id : file.name));
      const kept = new File([file.sealed ? await openSealed(d.inbox, bytes, file.name) : bytes], file.name);
      kept.waiting = file.sealed ? file.id : file.name;
      waiting.push(kept);
    }
  } catch (err) {
    toast(message(err));
    return;
  }
  addVaultFiles(d, waiting, 'files/');
  await saveVault(d);
}

async function downloadVaultFile(d, file) {
  try {
    const bytes = file.pending
      ? new Uint8Array(await file.pending.arrayBuffer())
      : await openBytes(d.dataKey, await fetchBytes(vaultUrl(d.projectId, file.id)), new TextEncoder().encode(file.id)).catch(() => {
          throw new Error('file_unreadable');
        });
    const url = URL.createObjectURL(new Blob([bytes], { type: file.type || 'application/octet-stream' }));
    const link = h('a', { href: url, download: file.name, hidden: true });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (err) {
    toast(message(err));
  }
}

/**
 * The project's export, for its owner (MI-9): one .zip of its cards and their threads, documents,
 * decisions, reviews, skills, the versions of its cards and documents, and its vault as
 * ciphertext; bin/import.mjs reads it back.
 */
export async function downloadExport(projectId = state.projectId) {
  const bytes = await fetchBytes(`${projectUrl(projectId)}/export`);
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/zip' }));
  const link = h('a', { href: url, download: `${projectId}-${new Date().toISOString().slice(0, 10)}.zip`, hidden: true });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** A skill as the Agent Skills format has it (MI-115): a .zip of <name>/SKILL.md and its documents. */
export async function downloadSkill(projectId, skill) {
  const bytes = await fetchBytes(`${projectUrl(projectId)}/skills/${encodeURIComponent(skill.id)}/export`);
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/zip' }));
  const link = h('a', { href: url, download: `${skill.name}.zip`, hidden: true });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * Deletes the open project and everything of it (MI-40), its id typed again as `confirm`; then shows
 * another of the user's projects, or none.
 */
export async function deleteProject(confirm) {
  const id = state.projectId;
  await api('DELETE', projectUrl(id), { confirm });
  await refreshProjects();
  closeDialog();
  await openProject(state.projects.find((p) => p.id !== id)?.id ?? null);
}

const filledRows = (list) => list.rows.filter((r) => r.name.trim() || r.value).length;
const filledNotes = (d) => d.notes.filter((n) => n.title.trim() || n.body.trim()).length;

// ---------------------------------------------------------------------------
// Accounts: the session, signing in and out. Better Auth, inside the app, keeps the passwords and sends
// the codes by email; the board's API decides who sees what. The pages are React's
// (AuthView.jsx, AccountView.jsx).

let boardStarted = false;
let following = false;

/** The sign-in page (AuthView.jsx) in place of the board, or the board back. */
function signedOutLayout(on) {
  state.signedOut = on;
  render();
}

function showSignIn(view = 'signin') {
  cloud.session = null;
  cloud.token = null;
  state.dialog = null;
  state.auth.view = view;
  signedOutLayout(true);
}

function showPending() {
  state.auth.view = 'pending';
  signedOutLayout(true);
}

/** The account's session, then the board; or the page that says what is missing. */
async function startCloud() {
  if (!(await getToken())) return showSignIn();
  try {
    cloud.session = await api('GET', '/api/session');
    applyTheme(cloud.session.user?.theme);
  } catch (err) {
    if (err.message !== 'unauthorized') toast(message(err));
    return;
  }
  if (cloud.session.user.status !== 'active' || !cloud.session.tenant) return showPending();
  // The workspace the session is in: the one this browser chose, unless it is no longer the person's.
  if (prefs.workspace !== cloud.session.tenant.slug) {
    prefs.workspace = cloud.session.tenant.slug;
    savePrefs();
  }
  state.account = cloud.session.user.name || cloud.session.user.email;
  signedOutLayout(false);
  await startBoard();
  await finishGithubLink();
}

// Linking GitHub (Settings → GitHub, cloud/github-app.mjs): the page goes to the GitHub App's
// install page, and GitHub sends the person back here with ?code=…&installation_id=…&state=…;
// the code tells the board which of the App's installations they may use.
const GITHUB_LINK = 'mem-island-github';

/** Goes to GitHub to install the App, or to change what it covers, for the project shown. */
function linkGithub(projectId) {
  const app = cloud.session?.github;
  if (!app) return;
  const nonce = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
  try {
    sessionStorage.setItem(GITHUB_LINK, JSON.stringify({ state: nonce, project: projectId }));
  } catch {
    // Without it the way back is refused: GitHub's answer is checked against it.
  }
  location.assign(`${app.installUrl}?state=${nonce}`);
}

/** Back from GitHub: what it says this person may use, then the project's GitHub settings. */
async function finishGithubLink() {
  const q = new URLSearchParams(location.search);
  if (!q.has('state') || !(q.has('code') || q.has('installation_id') || q.has('setup_action'))) return;
  history.replaceState(null, '', `${location.pathname}${location.hash}`);
  let saved = null;
  try {
    saved = JSON.parse(sessionStorage.getItem(GITHUB_LINK) ?? 'null');
  } catch {
    saved = null;
  }
  const app = cloud.session?.github;
  if (!app || !saved || saved.state !== q.get('state')) return toast(MESSAGES.github_state);
  if (!q.get('code')) {
    // Installed or changed without GitHub asking who it was: its OAuth says so, at once.
    location.assign(`https://github.com/login/oauth/authorize?client_id=${encodeURIComponent(app.clientId)}&state=${saved.state}`);
    return;
  }
  try {
    sessionStorage.removeItem(GITHUB_LINK);
  } catch {
    // Gone with the page.
  }
  try {
    const { installations } = await api('POST', '/api/github/installations', { code: q.get('code') });
    toast(installations.length ? `GitHub linked: ${installations.map((i) => i.account).join(', ')}.` : MESSAGES.github_none);
  } catch (err) {
    toast(message(err));
  }
  if (saved.project && state.projects.some((p) => p.id === saved.project)) location.hash = `#${encodeURIComponent(saved.project)}/settings/github`;
}

async function startBoard() {
  await refreshProjects();
  const fromHash = hashProject();
  const id = [fromHash, prefs.project].find((x) => x && state.projects.some((p) => p.id === x)) ?? state.projects[0]?.id ?? null;
  // One who comes to the page without an address lands on the project's dashboard.
  if (!fromHash && id) history.replaceState(null, '', `#${encodeURIComponent(id)}/dashboard`);
  await openProject(id);
  if (!cloud.on && !boardStarted) connectEvents();
  if (cloud.on && !following) {
    following = true;
    followCloudEvents().finally(() => (following = false));
  }
  boardStarted = true;
}

/**
 * The account's colours on the page (data-kb-theme, app.css), and kept in this browser so that
 * the next visit starts in them (static/scheme.js).
 */
function applyTheme(theme) {
  const name = typeof theme === 'string' && /^[a-z]{1,20}$/.test(theme) ? theme : 'ocean';
  if (name === 'ocean') document.documentElement.removeAttribute('data-kb-theme');
  else document.documentElement.setAttribute('data-kb-theme', name);
  try {
    localStorage.setItem('mem-island-theme', name);
  } catch {
    // Storage refused: the session brings it next time.
  }
}

/** Chooses the account's colours: shown at once, kept with the account. */
async function setTheme(theme) {
  const before = cloud.session?.user?.theme;
  applyTheme(theme);
  if (cloud.session?.user) cloud.session.user.theme = theme;
  render();
  try {
    await api('PUT', '/api/session/theme', { theme });
  } catch (err) {
    applyTheme(before);
    if (cloud.session?.user) cloud.session.user.theme = before;
    render();
    toast(message(err));
  }
}

async function signOut() {
  cloud.events?.abort();
  await authCall('/sign-out').catch(() => {});
  lockVault();
  Object.assign(state, { projects: [], projectId: null, project: null, cards: [], files: [], documents: [], problems: [], account: null, vault: null, inbox: null });
  showSignIn();
}

/** Signed in at last: the token, the session, the board. */
async function signedIn() {
  if (await getToken(true)) await startCloud();
  else {
    state.auth.view = 'signin';
    render();
    toast('Done. Sign in now.');
  }
}

// ---------------------------------------------------------------------------
// Start, and what the React components call.

/**
 * Opens a card at its address (MI-45), over the view it is opened from: Back, or closing it, comes
 * to that view again. From one card to another, the second takes the first's place.
 */
export function openCard(key) {
  const to = cardHash(state.projectId, key);
  if (location.hash !== to) {
    if (parseRoute().view === 'card') location.replace(to);
    else {
      cardPushed = true;
      location.hash = to;
    }
  }
  state.dialog = { mode: 'view', key };
  render();
}

/**
 * The owner's word on a card an agent proposed (MI-53): Accept takes it into To do, Set aside
 * deletes it (Settings → Deleted brings it back).
 */
export async function acceptCard(key) {
  await patchCard(key, { status: 'todo' });
  await refreshInbox();
  render();
  toast(`${key} is in To do.`);
}

/** A card whose work was merged, closed from the Dashboard (MI-166). */
export async function closeCard(key) {
  try {
    await patchCard(key, { status: 'done' });
    await refreshInbox();
    render();
    toast(`${key} is done.`);
  } catch (err) {
    toast(message(err));
  }
}

/** A group's proposed cards, accepted together (MI-66). */
export async function acceptCards(keys) {
  await patchCards(keys.map((key) => ({ key, patch: { status: 'todo' } })));
  await refreshInbox();
  render();
  toast(`${plural(keys.length, 'card')} ${keys.length === 1 ? 'is' : 'are'} in To do.`);
}

/** A group's proposed cards, set aside together (MI-66); Settings → Deleted brings each back. */
export async function setCardsAside(keys) {
  const results = await Promise.allSettled(keys.map((key) => api('DELETE', `${projectUrl()}/cards/${encodeURIComponent(key)}`)));
  const gone = keys.filter((_, i) => results[i].status === 'fulfilled');
  state.cards = state.cards.filter((c) => !gone.includes(c.key));
  await refreshInbox();
  render();
  const refused = results.find((r) => r.status === 'rejected');
  toast(refused ? message(refused.reason) : `${plural(gone.length, 'card')} set aside. Settings → Deleted brings ${gone.length === 1 ? 'it' : 'them'} back.`);
}

export async function setCardAside(key) {
  try {
    await api('DELETE', `${projectUrl()}/cards/${encodeURIComponent(key)}`);
    if (state.dialog?.key === key) closeDialog();
    state.cards = state.cards.filter((c) => c.key !== key);
    await refreshInbox();
    render();
    toast(`${key} set aside. Settings → Deleted brings it back.`);
  } catch (err) {
    toast(message(err));
  }
}

/**
 * Shows a card on its board (MI-52): the board with no filter, the card in sight (Done opened
 * when it is among its older cards), marked a moment.
 */
export function showOnBoard(key) {
  const card = cardByKey(key);
  if (!card) return;
  leaveCard();
  state.q = '';
  state.tag = 'all';
  state.mine = false;
  state.filterCleared = (state.filterCleared ?? 0) + 1;
  // A minimized column shows no card: it opens for the one to be shown (MI-82).
  if (columnFolded(card.status)) foldColumn(card.status, false);
  // Nor does a folded group (MI-99): its group opens too.
  if (card.group && groupFolded(card.status, card.group)) foldGroup(card.status, card.group, false);
  if (card.status === 'done' && !state.showAllDone) {
    const done = state.cards.filter((c) => c.status === 'done').sort(byOrder);
    if (done.findIndex((c) => c.key === key) >= DONE_SHOWN) state.showAllDone = true;
  }
  go(state.projectId);
  render();
  setTimeout(() => {
    const el = document.querySelector(`.kb-board [data-key="${key}"]`);
    if (!el) return;
    el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
    el.focus({ preventScroll: true });
    el.setAttribute('data-found', '');
    setTimeout(() => el.removeAttribute('data-found'), 2400);
  }, 60);
}

/** A card's address, whole, to send to someone (MI-45). */
export const cardLink = (key) => `${location.origin}${location.pathname}${cardHash(state.projectId, key)}`;

export function newCard() {
  state.dialog = {
    mode: 'new',
    draft: { title: '', tag: state.tag !== 'all' ? state.tag : '', status: 'todo', group: '', due: '', repeat: null, body: '' },
  };
  render();
}

export function search(q) {
  state.q = q.trim();
  render();
}

/** Concerns me (MI-73): the board shows only the cards that concern the user, or all again. */
export function filterMine(on = !state.mine) {
  state.mine = on;
  render();
}

export function filterTag(id) {
  state.tag = state.tag === id && id !== 'all' ? 'all' : id;
  render();
}

/** Done's every card, or its latest alone: kept for each project in this browser (MI-51). */
export function showAllDone(on = true) {
  state.showAllDone = on;
  prefs.doneShown = { ...prefs.doneShown, [state.projectId]: on || undefined };
  savePrefs();
  render();
}

/** Signs in with GitHub, through the Mem-Island GitHub App: GitHub, then back here, signed in. */
export async function signInWithGithub() {
  const { url } = await authCall('/sign-in/social', { provider: 'github', callbackURL: `${location.origin}/${location.hash}`, errorCallbackURL: `${location.origin}/` });
  location.assign(url);
}

export async function boot() {
  window.addEventListener('hashchange', () => {
    const id = hashProject();
    if (id && id !== state.projectId && state.projects.some((p) => p.id === id)) openProject(id);
  });
  // This page is the cloud version's only.
  cloud.on = true;
  try {
    await startCloud();
  } finally {
    state.loading = false;
    render();
  }
}

export {
  COLORS,
  COLUMNS_MAX,
  ENV_MIN_PASSPHRASE,
  FILE_MAX,
  addVaultFiles,
  checkEnvList,
  checkPassphrase,
  clampIndex,
  copySecret,
  dotenv,
  downloadVaultFile,
  encryptWaitingFiles,
  filledNotes,
  filledRows,
  followCloudEvents,
  formatSize,
  importDotenv,
  newWorkspace,
  switchWorkspace,
  lockVault,
  newEnvList,
  newPassphrase,
  plural,
  renewVaultKeys,
  saveVault,
  sharedProject,
  signOut,
  signedIn,
  startCloud,
  showVaultProblem,
  startVault,
  touchVault,
  unlockVault,
  vault,
  isOwner,
  linkGithub,
  refreshInbox,
  refreshProjects,
  setTheme,
  DONE_SHOWN,
  api,
  byOrder,
  canWrite,
  cardByKey,
  closeDialog,
  leaveCard,
  cloud,
  columns,
  drag,
  formatDay,
  formatInstant,
  keyNumber,
  authCall,
  getToken,
  message,
  openProject,
  openVault,
  patchCard,
  projectUrl,
  reloadProject,
  state,
  tagOf,
  visible,
};
