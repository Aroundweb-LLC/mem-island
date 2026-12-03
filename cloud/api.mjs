// The board's API, as one fetch handler (cloud/server.mjs on the VPS, or cloud/dev.mjs
// locally). The paths are the local server's, so the page works with both; a signed-in user
// sees the projects of their tenant that they are a member of.
//
// Who asks: a page sends the short-lived token sign-in gives it (Better Auth, cloud/auth-server.mjs) (Authorization:
// Bearer), the command line a mi_ token made in the page, an agent an OAuth access token
// for /mcp (or a mi_ token).
import { createHash, timingSafeEqual } from 'node:crypto';
import { ADR_MAX, AGENT_PARTS, BLOB_MAX, DOCUMENT_MAX, ENTITY_MAX, ENV_MAX_BYTES, HttpError, REVIEW_MAX } from '../core/board.mjs';
import { referenceName, skillMd } from '../core/skillmd.mjs';
import { zip } from './zip.mjs';
import { isPageToken } from './accounts.mjs';
import { bearer, remoteKeys, verifyJwt } from './auth.mjs';
import { HOOK_MAX } from './github.mjs';
import { parsePeriod } from './insights.mjs';
import { IMPORT_LIMITS } from './import.mjs';

// A comment is up to 20 kB of text; its JSON, escapes and all, up to twice that.
const COMMENT_BYTES = 20_000;
import { agentView, handleMcp } from './mcp.mjs';
import { summarizeIntoMemory } from './summary.mjs';
import { PARTS as HERE } from './parts.mjs';
import { queryWords } from './search.mjs';

const POLL_MS = 1500;
// Without Cloudflare Access, a sign-in to the console is told once in this long (MI-42).
// A role in a project, as an invitation's email says it.
const ARTICLE = { owner: 'an owner', editor: 'an editor', viewer: 'a viewer' };
const SESSION_CACHE_MS = 30_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const encoder = new TextEncoder();

/** Compares two secrets in a time that does not tell how much of them matched. */
const sameSecret = (a, b) => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());

const NO_STORE = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };

const json = (status, body, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...NO_STORE, ...headers } });

const bytes = (body, headers = {}) =>
  new Response(body, {
    status: 200,
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(body.length),
      'Content-Security-Policy': "default-src 'none'; sandbox",
      ...NO_STORE,
      ...headers,
    },
  });

async function readBody(request, limit) {
  if (Number(request.headers.get('content-length')) > limit) throw new HttpError(413, 'body_too_large');
  const body = Buffer.from(await request.arrayBuffer());
  if (body.length > limit) throw new HttpError(413, 'body_too_large');
  return body;
}

async function readJson(request, limit = 1_000_000) {
  if (!String(request.headers.get('content-type') ?? '').startsWith('application/json')) throw new HttpError(415, 'json_required');
  const body = await readBody(request, limit);
  try {
    return JSON.parse(body.toString('utf8') || '{}');
  } catch {
    throw new HttpError(400, 'invalid_json');
  }
}

function timeZoneOf(request) {
  const zone = request.headers.get('x-mem-island-time-zone');
  if (!zone || zone.length > 64) return undefined;
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return zone;
  } catch {
    return undefined;
  }
}

/**
 * @param store     createCloudStore(db)
 * @param accounts  createAccounts(db, …)
 * @param config    { authUrl, jwksUrl, appOrigin, mcpOrigin?, timeZone?, cronSecret?, daily? }
 * The parts that stay out of the open-source edition come from cloud/parts.mjs, made by
 * cloud/function.mjs (ADR-27, MI-144), each null where it is not here: `billing` and `trials` with
 * `plans` and `trialDays` (cloud/plans.mjs), `operatorConsole` (cloud/console.mjs), `jev`, `assist`.
 * `meaning` is the search by meaning's embeddings (cloud/meaning.mjs).
 */
// A token on the API (`via` cli) is what an agent is through MCP, and no more (MI-165, CR-6 #1):
// the command line and a CI use one, and so may an agent that calls the API itself.
// What only a project's owners do, on the page: its settings, its vault's ciphertext, its export,
// triage, decisions on what agents propose, and closing the assistant's advice. Reading the vault's
// variables (bin/env) and sealing a file to it (bin/vault-put) stay a token's.
function tokenPageOnly(method, sub, part) {
  const write = method !== 'GET' && method !== 'HEAD';
  if (!sub) return write;
  if (sub === 'env' || sub === 'vault') return write;
  if (sub === 'files') return method === 'DELETE';
  if (['export', 'start', 'insights', 'advice', 'findings', 'finding-links'].includes(sub)) return true;
  if (['members', 'invitations', 'repos'].includes(sub)) return write;
  if (sub === 'reviews') return part === 'triage' || part === 'link' || method === 'DELETE';
  if (sub === 'adrs' || sub === 'skill-proposals') return part === 'decision';
  if (sub === 'skills' || sub === 'memory-changes' || sub === 'entity-changes') return write;
  return false;
}
// The parts of a project (agentAccess) each address reads or changes; every part, for one that
// gives the whole project or searches all of it.
const TOKEN_PARTS = {
  cards: ['tasks'],
  deleted: ['tasks'],
  adrs: ['decisions'],
  'adr-categories': ['decisions'],
  reviews: ['reviews'],
  documents: ['files', 'memory'],
  folders: ['files', 'memory'],
  'memory-changes': ['memory'],
  memory: AGENT_PARTS,
  entities: ['entities'],
  'entity-changes': ['entities'],
  skills: ['skills'],
  'skill-proposals': ['skills'],
  search: AGENT_PARTS,
};
/** A review as a token reads it: blind, as MCP gives it, without its findings (MI-22). */
const blindReview = ({ findings, ...review }) => review;

export function createApp({ store, accounts, github = null, githubApp = null, notify = null, assist = null, meaning = null, billing = null, emails = null, workspace = null, trials = null, plans = null, trialDays = null, operatorConsole = null, importer = null, jev = null, summarizer = null, config, log = () => {} }) {
  const authUrl = String(config.authUrl ?? '').replace(/\/+$/, '');
  const jwksUrl = config.jwksUrl ?? (authUrl ? `${authUrl}/.well-known/jwks.json` : '');
  const keys = config.keys ?? (jwksUrl ? remoteKeys(jwksUrl) : async () => null);
  // A page's session token is issued by the origin of the Auth URL; an OAuth access token by
  // the Auth URL itself, for the resource it names.
  const sessionIssuer = authUrl ? new URL(authUrl).origin : undefined;
  const appOrigin = String(config.appOrigin ?? '').replace(/\/+$/, '');
  // The MCP server has an address of its own when mcpOrigin is set, else the page's.
  const mcpOrigin = String(config.mcpOrigin || appOrigin).replace(/\/+$/, '');
  const mcpResource = `${mcpOrigin}/mcp`;
  // Where a linked repository's webhook delivers.
  const hookUrl = (repoId) => `${appOrigin}/api/github/${repoId}`;
  const resourceMetadata = `${mcpOrigin}/.well-known/oauth-protected-resource/mcp`;
  const sessions = new Map();
  // The operator's console (MI-42), where it is here: who the operator is, and /api/admin.
  const isOperator = (who) => Boolean(operatorConsole?.isOperator(who));
  const admin = operatorConsole ? operatorConsole.routes({ json, readJson, sessions }) : null;
  // The links of the same findings (MI-22), where they are here: without them a review is recorded unlinked.
  const links = HERE.links;
  const recordReview = (ctx, project, input) => (links ? links.recordReview(ctx, project, input) : ctx.store.createReview(ctx.as, project, input));

  async function signedIn(claims) {
    const cached = sessions.get(claims.sub);
    if (cached && Date.now() - cached.at < SESSION_CACHE_MS && cached.email === claims.email) return cached.session;
    const { welcome, ...session } = await accounts.signIn({
      sub: claims.sub,
      email: claims.email,
      name: claims.name ?? '',
      emailVerified: claims.emailVerified === true || claims.email_verified === true,
    });
    // The first time the account can use the board (MI-44).
    if (welcome && emails) await emails.welcome(session.user);
    sessions.set(claims.sub, { at: Date.now(), email: claims.email, session });
    if (sessions.size > 1000) sessions.delete(sessions.keys().next().value);
    return session;
  }

  // OAuth clients by id, as Better Auth names them (neon_auth."oauthClient"): they hardly change.
  const clients = new Map();
  async function oauthClient(clientId) {
    const cached = clients.get(clientId);
    if (cached && Date.now() - cached.at < 10 * 60_000) return cached.client;
    const client = await accounts.oauthClient(clientId).catch(() => null);
    clients.set(clientId, { at: Date.now(), client });
    if (clients.size > 100) clients.delete(clients.keys().next().value);
    return client;
  }

  /**
   * Who sent the request: { userId, session, scope, via, expires, projects?, credential }, or
   * null. The credential is what signs its changes: a token's name, an OAuth app, the page's
   * sign-in.
   */
  async function caller(request, { mcp = false, token = bearer(request) } = {}) {
    if (!token) return null;
    if (isPageToken(token)) {
      const found = await accounts.verifyToken(token);
      if (!found) return null;
      const session = await accounts.session(found.userId);
      return {
        userId: found.userId,
        session,
        tenantId: found.tenantId,
        scope: found.scope,
        projects: found.projects,
        via: mcp ? 'mcp' : 'cli',
        expires: null,
        credential: { kind: 'token', name: found.name },
      };
    }
    const claims = await verifyJwt(token, { key: keys, issuer: sessionIssuer });
    if (claims?.sub && claims.email) {
      return {
        userId: claims.sub,
        session: await signedIn(claims),
        scope: 'write',
        via: mcp ? 'mcp' : 'page',
        expires: claims.exp * 1000,
        credential: { kind: 'session' },
      };
    }
    if (mcp) {
      const access = await verifyJwt(token, { key: keys, issuer: authUrl, audience: mcpResource });
      if (access?.sub) {
        const session = await accounts.session(access.sub).catch(() => null);
        if (session) {
          // The app the user let in, by the id its token names (RFC 9068's client_id, or azp).
          const clientId = typeof access.client_id === 'string' ? access.client_id : typeof access.azp === 'string' ? access.azp : '';
          const client = clientId ? await oauthClient(clientId) : null;
          const credential = { kind: 'oauth', ...(clientId ? { client: clientId } : {}), ...(client?.name ? { name: client.name } : {}), ...(client?.uri ? { uri: client.uri } : {}) };
          return { userId: access.sub, session, scope: 'write', via: 'mcp', expires: access.exp * 1000, credential };
        }
      }
    }
    return null;
  }

  /** The user and tenant the board's work runs as, for a caller who may use the board. */
  function boardUser(who, request, tenantSlug) {
    const { user, tenants } = who.session;
    if (user.status !== 'active' || !tenants.length) throw new HttpError(403, 'not_approved');
    const wanted = tenantSlug ?? request.headers.get('x-mem-island-tenant');
    const tenant = who.tenantId
      ? tenants.find((t) => t.id === who.tenantId)
      : wanted
        ? tenants.find((t) => t.slug === wanted)
        : tenants[0];
    if (!tenant) throw new HttpError(404, 'tenant_not_found');
    // The page sends its time zone; agents and the command line get the board's (TIME_ZONE).
    // A token's projects and read-only scope bind the database too (cloud/db.mjs), and the
    // signature, which MCP completes with what the agent says it is, goes on every change.
    return {
      userId: who.userId,
      tenantId: tenant.id,
      via: who.via,
      projects: who.projects ?? null,
      readOnly: who.scope === 'read',
      // Its workspace reads and changes nothing (MI-28): Postgres keeps it so too (cloud/db.mjs).
      workspaceReadOnly: tenant.status === 'read_only',
      signature: { via: who.via, user: { id: who.userId, email: user.email, name: user.name ?? '' }, credential: who.credential ?? null },
      timeZone: timeZoneOf(request) ?? config.timeZone,
    };
  }

  function events(as, expires) {
    let timer;
    let beat;
    let closed = false;
    const stream = new ReadableStream({
      async start(controller) {
        const send = (text) => {
          if (!closed) controller.enqueue(encoder.encode(text));
        };
        const close = () => {
          if (closed) return;
          closed = true;
          clearTimeout(timer);
          clearInterval(beat);
          controller.close();
        };
        send(': connected\n\n');
        let cursor = await store.latestChange(as).catch(() => 0);
        let seen = null;
        const tick = async () => {
          if (closed) return;
          // The token it was opened with ends: the page opens it again with a new one.
          if (expires && Date.now() > expires) return close();
          try {
            const next = await store.changesSince(as, cursor);
            cursor = next.cursor;
            for (const project of next.projects) send(`data: ${JSON.stringify({ project })}\n\n`);
            // A project deleted, or the caller taken off one, writes nothing it can read (MI-40): the
            // page reads its projects again, and leaves one that is gone.
            if (seen !== null && next.seen < seen) send(`data: ${JSON.stringify({ project: '*' })}\n\n`);
            seen = next.seen;
          } catch (err) {
            log(`events: ${err.message}`);
          }
          timer = setTimeout(tick, POLL_MS);
        };
        timer = setTimeout(tick, POLL_MS);
        beat = setInterval(() => send(': ping\n\n'), 25_000);
      },
      cancel() {
        closed = true;
        clearTimeout(timer);
        clearInterval(beat);
      },
    });
    return new Response(stream, {
      headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' },
    });
  }

  async function projects(request, as, method, id, sub, key, write, rest = []) {
    // Under a card: its links, comments, claim, restore, its versions (one brought back), its trail; under a document: restore, its summary
    // into the memory, its versions; under a version: its restore; under an ADR: the owner's decision, its cards, an agent's advice, its
    // history, its summary into the memory; under a review:
    // the owner's triage, an agent's suggestion, its findings linked again; under a
    // skill: its versions; under a proposed skill: the owner's decision; under a change of the memory: its undo; under an entity: its fields and links (one by its id), its
    // restore, its versions (one brought back).
    const [part, partId, partAction] = rest;
    if (part !== undefined) {
      const PARTS = {
        cards: ['links', 'comments', 'claim', 'restore', 'blockers', 'versions', 'trail', 'seen'],
        documents: ['restore', 'summary', 'versions'],
        versions: ['restore'],
        adrs: ['decision', 'cards', 'advice', 'history', 'summary', 'category'],
        reviews: ['triage', 'advice', 'link'],
        skills: ['history', 'export'],
        'skill-proposals': ['decision'],
        'memory-changes': ['undo'],
        entities: ['fields', 'links', 'restore', 'versions'],
        'entity-changes': ['undo'],
      };
      const known = PARTS[sub] ?? [];
      const byId = part === 'comments' || part === 'versions' || (sub === 'entities' && (part === 'fields' || part === 'links'));
      if (!key || !known.includes(part) || (partId !== undefined && !byId)) return json(404, { error: 'not_found' });
      if (partAction !== undefined && !(part === 'versions' && (sub === 'cards' || sub === 'entities') && partAction === 'restore')) return json(404, { error: 'not_found' });
    }
    if (as.via === 'cli' && id) {
      if (tokenPageOnly(method, sub, part)) return json(403, { error: 'page_only' });
      const parts = sub ? TOKEN_PARTS[sub] : AGENT_PARTS;
      if (parts) {
        const access = await store.agentAccess(as, id);
        const kept = parts.find((p) => access?.[p] === false);
        if (kept) return json(403, { error: 'kept_from_agents', part: kept });
      }
    }
    if (!id) {
      if (method === 'GET') return json(200, { projects: await store.listProjects(as) });
      if (method === 'POST') return json(201, { project: await store.createProject(as, await readJson(request)) });
    } else if (!sub) {
      // The page's read of a project, with its first hour's steps (MI-46).
      if (method === 'GET') {
        const project = await store.getProject(as, id, { page: true });
        // A token reads the reviews blind (MI-165).
        return json(200, as.via === 'cli' && Array.isArray(project.reviews) ? { ...project, reviews: project.reviews.map(blindReview) } : project);
      }
      if (method === 'PATCH') return json(200, { project: await store.updateProject(as, id, await readJson(request)) });
      if (method === 'DELETE') {
        const { told, ...deleted } = await store.deleteProject(as, id, await readJson(request));
        // Its other members hear of it (MI-44).
        if (emails && told.members.length) await emails.projectDeleted({ ...told, tenantId: as.tenantId });
        return json(200, deleted);
      }
    } else if (sub === 'env' && !key) {
      if (method === 'GET') return json(200, { env: await store.readEnv(as, id) });
      if (method === 'PUT') return json(200, { env: await store.writeEnv(as, id, await readJson(request, 2 * ENV_MAX_BYTES)) });
    } else if (sub === 'vault') {
      if (!key && method === 'GET') return json(200, { blobs: await store.listBlobs(as, id) });
      if (key && method === 'GET') return bytes(await store.readBlob(as, id, key));
      if (key && method === 'PUT') {
        await store.writeBlob(as, id, key, await readBody(request, BLOB_MAX));
        return json(200, { ok: true });
      }
      if (key && method === 'DELETE') {
        await store.deleteBlob(as, id, key);
        return json(200, { ok: true });
      }
    } else if (sub === 'export' && !key && method === 'GET') {
      // The project as one .zip, for its owner (MI-9): what bin/import.mjs reads back.
      const { name, data } = await store.exportProject(as, id);
      return bytes(data, { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${name}"` });
    } else if (sub === 'start' && !key && method === 'POST') {
      // Its owners close the Get started checklist (MI-46).
      return json(200, { start: await store.closeGetStarted(as, id) });
    } else if (sub === 'search' && !key && method === 'GET') {
      // The page's search through the project's text: ?q=, every word.
      return json(200, await store.search(as, id, new URL(request.url).searchParams.get('q') ?? ''));
    } else if (sub === 'insights' && !key && method === 'GET') {
      // The project's figures for a period, ?a=FROM..TO, and another to compare it with, &b= (MI-24).
      const q = new URL(request.url).searchParams;
      const periods = [parsePeriod(q.get('a')), ...(q.get('b') ? [parsePeriod(q.get('b'))] : [])];
      return json(200, { periods: await store.insights(as, id, periods) });
    } else if (sub === 'memory' && !key && method === 'GET') {
      // What an agent gets of the project, for the page's Memory; ?card= adds what taking that card reads.
      return json(200, await agentView(store, as, id, { card: new URL(request.url).searchParams.get('card') }));
    } else if (sub === 'memory-changes') {
      // What changed in the memory, and who changed it (migration 034, which took in 029): the latest, one with its
      // text, up to when the user has seen them, and an undo.
      if (!key && method === 'GET') return json(200, await store.memoryChanges(as, id, { before: new URL(request.url).searchParams.get('before') }));
      if (key === 'seen' && part === undefined && method === 'POST') return json(200, await store.markMemorySeen(as, id, await readJson(request)));
      if (key && part === undefined && method === 'GET') return json(200, { change: await store.memoryChange(as, id, key) });
      if (part === 'undo' && method === 'POST') return json(200, await store.undoMemoryChange(as, id, key));
    } else if (sub === 'advice' && key && part === undefined && method === 'POST') {
      // The owners close what the memory's assistant advises: dismissed, or a decision added to the memory.
      return json(200, await store.closeAdvice(as, id, key, await readJson(request)));
    } else if (sub === 'inbox-key' && !key && method === 'GET') {
      return json(200, { key: await store.inboxKey(as, id) });
    } else if (sub === 'files') {
      if (!key && method === 'GET') return json(200, { files: await store.listFiles(as, id) });
      if (!key && method === 'POST') {
        const name = new URL(request.url).searchParams.get('name');
        return json(201, { file: await store.addFile(as, id, name, await readBody(request, BLOB_MAX + 4096)) });
      }
      if (key && method === 'GET') return bytes(await store.readFile(as, id, key));
      if (key && method === 'DELETE') {
        await store.deleteFile(as, id, key);
        return json(200, { ok: true });
      }
    } else if (sub === 'members') {
      if (!key && method === 'GET') return json(200, await store.listMembers(as, id));
      if (!key && method === 'POST') {
        const { email, role, project, workspace, inviter, ...added } = await store.addMember(as, id, await readJson(request));
        // Someone not in the workspace yet is told by email (MI-44).
        if (added.invited && emails) {
          await emails.invitation({ to: email, inviter, into: `the project ${project} of ${workspace}`, role: ARTICLE[role] ?? role, tenantId: as.tenantId });
        }
        return json(201, added);
      }
      if (key && method === 'PATCH') {
        await store.updateMember(as, id, key, await readJson(request));
        return json(200, { ok: true });
      }
      if (key && method === 'DELETE') {
        await store.removeMember(as, id, key);
        return json(200, { ok: true });
      }
    } else if (sub === 'invitations' && key && method === 'DELETE') {
      await store.removeInvitation(as, id, key);
      return json(200, { ok: true });
    } else if (sub === 'documents' && part === 'restore') {
      if (method === 'POST') return json(200, { document: await store.restoreDocument(as, id, key) });
    } else if (sub === 'documents' && part === 'versions') {
      // Its versions, kept by Postgres (migration 034): a page of them, the latest first; ?before= goes on.
      if (method === 'GET') return json(200, await store.documentVersions(as, id, key, { before: new URL(request.url).searchParams.get('before') }));
    } else if (sub === 'versions' && key) {
      // A version of a document: with its text, and brought back.
      if (part === undefined && method === 'GET') return json(200, { version: await store.documentVersion(as, id, key) });
      if (part === 'restore' && method === 'POST') return json(200, { document: await store.restoreVersion(as, id, key, await readJson(request)) });
    } else if (sub === 'documents' && part === 'summary') {
      // A model summarizes it into the memory (cloud/summary.mjs): the summary's document.
      if (method === 'POST') return json(200, { document: await summarizeIntoMemory({ store, as, summarizer }, id, { kind: 'document', id: key }) });
    } else if (sub === 'documents') {
      if (!key && method === 'GET') return json(200, { documents: await store.listDocuments(as, id) });
      if (!key && method === 'POST') return json(201, { document: await store.createDocument(as, id, await readJson(request, 2 * DOCUMENT_MAX)) });
      if (key && method === 'GET') return json(200, { document: await store.getDocument(as, id, key) });
      if (key && method === 'PATCH') return json(200, { document: await store.updateDocument(as, id, key, await readJson(request, 2 * DOCUMENT_MAX)) });
      if (key && method === 'DELETE') {
        await store.deleteDocument(as, id, key);
        return json(200, { ok: true });
      }
    } else if (sub === 'entity-changes') {
      // What changed in its entities, and who changed it (054_entity_changes.sql): the latest (?before= goes on), up to when the
      // user has seen them, and an undo. One whole is its entity's version.
      if (!key && method === 'GET') return json(200, await store.entityChanges(as, id, { before: new URL(request.url).searchParams.get('before') }));
      if (key === 'seen' && part === undefined && method === 'POST') return json(200, await store.markEntitiesSeen(as, id, await readJson(request)));
      if (key && part === 'undo' && method === 'POST') return json(200, await store.undoEntityChange(as, id, key));
    } else if (sub === 'entities' && part === 'restore') {
      // A deleted entity back among the others.
      if (partId === undefined && method === 'POST') return json(200, { entity: await store.restoreEntity(as, id, key) });
    } else if (sub === 'entities' && part === 'versions') {
      // Its versions, kept by Postgres (053_entities.sql): a page of them, the latest first (?before= goes on); one whole; one brought back.
      if (partId === undefined && method === 'GET') return json(200, await store.entityVersions(as, id, key, { before: new URL(request.url).searchParams.get('before') }));
      if (partId !== undefined && partAction === undefined && method === 'GET') return json(200, { version: await store.entityVersion(as, id, key, partId) });
      if (partId !== undefined && partAction === 'restore' && method === 'POST') {
        return json(200, { entity: await store.restoreEntityVersion(as, id, key, partId, await readJson(request)) });
      }
    } else if (sub === 'entities' && part === 'fields') {
      // Its fields, one at a time: { "name", "text" }.
      if (partId === undefined && method === 'POST') return json(201, { entity: await store.addEntityField(as, id, key, await readJson(request)) });
      if (partId !== undefined && method === 'PATCH') return json(200, { entity: await store.updateEntityField(as, id, key, partId, await readJson(request)) });
      if (partId !== undefined && method === 'DELETE') return json(200, { entity: await store.deleteEntityField(as, id, key, partId) });
    } else if (sub === 'entities' && part === 'links') {
      // The links that go from it: { "to", "label", "note" }.
      if (partId === undefined && method === 'POST') return json(201, { entity: await store.addEntityLink(as, id, key, await readJson(request)) });
      if (partId !== undefined && method === 'PATCH') return json(200, { entity: await store.updateEntityLink(as, id, key, partId, await readJson(request)) });
      if (partId !== undefined && method === 'DELETE') return json(200, { entity: await store.deleteEntityLink(as, id, key, partId) });
    } else if (sub === 'entities') {
      // Entities (ADR-7, MI-84): a project's concepts, each with its fields and its links.
      // ?links=1 gives the links between them too, by their ends' ids (the page's graph, MI-142).
      if (!key && method === 'GET') {
        const entities = await store.listEntities(as, id);
        return json(200, new URL(request.url).searchParams.get('links') === '1' ? { entities, links: await store.listEntityLinks(as, id) } : { entities });
      }
      if (!key && method === 'POST') return json(201, { entity: await store.createEntity(as, id, await readJson(request, 3 * ENTITY_MAX)) });
      if (key && method === 'GET') return json(200, { entity: await store.getEntity(as, id, key) });
      if (key && method === 'PATCH') return json(200, { entity: await store.updateEntity(as, id, key, await readJson(request, 3 * ENTITY_MAX)) });
      if (key && method === 'DELETE') {
        await store.deleteEntity(as, id, key);
        return json(200, { ok: true });
      }
    } else if (sub === 'folders') {
      // The folders of its Files, one level: { "name" }.
      if (!key && method === 'GET') return json(200, { folders: await store.listFolders(as, id) });
      if (!key && method === 'POST') return json(201, { folder: await store.createFolder(as, id, await readJson(request)) });
      if (key && method === 'PATCH') return json(200, { folder: await store.renameFolder(as, id, key, await readJson(request)) });
      if (key && method === 'DELETE') return json(200, await store.deleteFolder(as, id, key));
    } else if (sub === 'adr-categories') {
      // The tree of categories its decisions are in (MI-93), and each ADR's: { "name", "parent" }.
      if (!key && method === 'GET') return json(200, await store.listAdrCategories(as, id));
      if (!key && method === 'POST') return json(201, { category: await store.createAdrCategory(as, id, await readJson(request)) });
      if (key && method === 'PATCH') return json(200, { category: await store.updateAdrCategory(as, id, key, await readJson(request)) });
      if (key && method === 'DELETE') return json(200, await store.deleteAdrCategory(as, id, key));
    } else if (sub === 'adrs' && part === undefined) {
      if (!key && method === 'GET') return json(200, { adrs: await store.listAdrs(as, id) });
      if (!key && method === 'POST') return json(201, { adr: await store.createAdr(as, id, await readJson(request, 2 * ADR_MAX)) });
      // The owner confirms agents' advice on several at once.
      if (key === 'confirm' && method === 'POST') return json(200, await store.confirmAdvice(as, id, await readJson(request)));
      if (key && method === 'GET') return json(200, { adr: await store.getAdr(as, id, key) });
      if (key && method === 'PATCH') return json(200, { adr: await store.updateAdr(as, id, key, await readJson(request, 2 * ADR_MAX)) });
      if (key && method === 'DELETE') {
        await store.deleteAdr(as, id, key);
        return json(200, { ok: true });
      }
    } else if (sub === 'adrs') {
      if (part === 'decision' && method === 'POST') return json(200, { adr: await store.decideAdr(as, id, key, await readJson(request)) });
      // The category it is in, or null for none: no change of the decision (MI-93).
      if (part === 'category' && method === 'POST') return json(200, await store.setAdrCategory(as, id, key, await readJson(request)));
      if (part === 'cards' && method === 'POST') return json(200, { adr: await store.linkAdr(as, id, key, await readJson(request)) });
      if (part === 'advice' && method === 'POST') return json(200, { adr: await store.adviseAdr(as, id, key, await readJson(request)) });
      if (part === 'advice' && method === 'DELETE') return json(200, { adr: await store.setAdviceAside(as, id, key) });
      if (part === 'history' && method === 'GET') return json(200, { revisions: await store.adrHistory(as, id, key) });
      if (part === 'summary' && method === 'POST') return json(200, { document: await summarizeIntoMemory({ store, as, summarizer }, id, { kind: 'adr', number: key }) });
    } else if (sub === 'reviews' && part === undefined) {
      const blind = (r) => (as.via === 'cli' ? blindReview(r) : r);
      if (!key && method === 'GET') return json(200, { reviews: (await store.listReviews(as, id, { card: new URL(request.url).searchParams.get('card') })).map(blind) });
      if (!key && method === 'POST') return json(201, { review: blind(await recordReview({ store, as, jev }, id, await readJson(request, 2 * REVIEW_MAX))) });
      if (key && method === 'GET') return json(200, { review: blind(await store.getReview(as, id, key)) });
      if (key && method === 'DELETE') {
        await store.deleteReview(as, id, key);
        return json(200, { ok: true });
      }
    } else if (sub === 'reviews') {
      if (part === 'triage' && method === 'POST') return json(200, { review: await store.triageReview(as, id, key, await readJson(request)) });
      if (part === 'advice' && method === 'POST') {
        const review = await store.suggestTriage(as, id, key, await readJson(request));
        return json(200, { review: as.via === 'cli' ? blindReview(review) : review });
      }
      // Its findings weighed against the earlier ones again, after Jev failed (cloud/links.mjs).
      if (part === 'link' && method === 'POST') {
        if (!links) return json(404, { error: 'not_found' });
        const linked = await links.linkReview({ store, as, jev }, id, key);
        return json(200, { review: await store.getReview(as, id, key), linked });
      }
    } else if (sub === 'finding-links' && key && part === undefined) {
      // The owner, on the page, takes a link of the same findings away.
      if (method === 'DELETE') return json(200, await store.removeLink(as, id, key));
    } else if (sub === 'skills' && part === 'export') {
      // A skill as the Agent Skills format has it (MI-115): <name>/SKILL.md, its documents under <name>/references/.
      if (method === 'GET') {
        const { skill, documents } = await store.skillWithFiles(as, id, key);
        const taken = new Set();
        const files = documents.map((d) => {
          let file = referenceName(d.name);
          for (let n = 2; taken.has(file.toLowerCase()); n++) file = referenceName(`${d.name} ${n}`);
          taken.add(file.toLowerCase());
          return { name: d.name, path: `references/${file}`, body: d.body };
        });
        const data = zip(new Map([[`${skill.name}/SKILL.md`, skillMd(skill, files)], ...files.map((f) => [`${skill.name}/${f.path}`, f.body])]));
        return bytes(data, { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${skill.name}.zip"` });
      }
    } else if (sub === 'skills' && part === 'history') {
      if (method === 'GET') return json(200, { versions: await store.skillHistory(as, id, key) });
    } else if (sub === 'skills') {
      // A project's skills (ADR-9): everyone who sees it reads them; its owner writes them.
      if (!key && method === 'GET') return json(200, { skills: await store.listSkills(as, id) });
      if (!key && method === 'POST') return json(201, { skill: await store.createSkill(as, id, await readJson(request)) });
      if (key && method === 'GET') return json(200, { skill: await store.getSkill(as, id, key) });
      if (key && method === 'PATCH') return json(200, { skill: await store.updateSkill(as, id, key, await readJson(request)) });
      if (key && method === 'DELETE') return json(200, await store.deleteSkill(as, id, key));
    } else if (sub === 'skill-proposals' && part === 'decision') {
      // The owner, on the page, accepts a proposed skill or version, or rejects it (ADR-9).
      if (method === 'POST') return json(200, { proposal: await store.decideSkillProposal(as, id, key, await readJson(request)) });
    } else if (sub === 'skill-proposals' && !key) {
      // The skills and versions proposed for the owner to decide: those waiting unless ?status= (or all).
      if (method === 'GET') {
        const q = new URL(request.url).searchParams;
        const status = q.get('status') === 'all' ? null : (q.get('status') ?? 'proposed');
        return json(200, { proposals: await store.skillProposals(as, id, { status, skill: q.get('skill') }) });
      }
      if (method === 'POST') return json(201, { proposal: await store.proposeSkill(as, id, await readJson(request)) });
    } else if (sub === 'findings' && part === undefined) {
      // Every finding of the project's reviews (the Findings table), and the owner's triage of some at once.
      if (!key && method === 'GET') return json(200, { findings: await store.listFindings(as, id) });
      if (key === 'triage' && method === 'POST') return json(200, { findings: await store.triageFindings(as, id, await readJson(request)) });
    } else if (sub === 'repos') {
      if (!key && method === 'GET') return json(200, { repos: (await store.listRepos(as, id)).map((r) => ({ ...r, hook: hookUrl(r.id) })) });
      if (!key && method === 'POST') {
        const input = await readJson(request);
        if (input?.installation != null) {
          // Through the GitHub App: an installation of this person's that covers the repository.
          if (!githubApp) return json(404, { error: 'not_found' });
          const installation = Number(input.installation);
          if (!(await store.githubInstallations(as)).some((i) => i.id === installation)) return json(403, { error: 'not_your_installation' });
          if (!(await githubApp.covers(installation, String(input.repo ?? '').trim()))) return json(403, { error: 'repo_not_covered' });
          return json(201, { repo: await store.linkRepo(as, id, { repo: input.repo, installation }) });
        }
        const link = await store.linkRepo(as, id, input);
        return json(201, { repo: { ...link, hook: hookUrl(link.id) } });
      }
      if (key && method === 'POST') {
        const link = await store.newRepoSecret(as, id, key);
        return json(200, { repo: { ...link, hook: hookUrl(link.id) } });
      }
      if (key && method === 'DELETE') {
        await store.unlinkRepo(as, id, key);
        return json(200, { ok: true });
      }
    } else if (sub === 'cards' && part === 'links') {
      if (method === 'GET') return json(200, { links: await store.cardLinks(as, id, key) });
    } else if (sub === 'cards' && part === 'comments') {
      if (!partId && method === 'GET') return json(200, { comments: await store.cardComments(as, id, key) });
      if (!partId && method === 'POST') return json(201, { comment: await store.addComment(as, id, key, await readJson(request, 2 * COMMENT_BYTES)) });
      if (partId && method === 'DELETE') {
        await store.deleteComment(as, id, key, partId);
        return json(200, { ok: true });
      }
    } else if (sub === 'cards' && part === 'claim') {
      if (method === 'POST') return json(200, { claim: await store.claimCard(as, id, key, await readJson(request)) });
      if (method === 'DELETE') return json(200, await store.releaseCard(as, id, key));
    } else if (sub === 'cards' && part === 'seen') {
      // The user opened it (MI-73): the comments that mention them leave their queue.
      if (method === 'POST') return json(200, await store.cardSeen(as, id, key));
    } else if (sub === 'cards' && part === 'restore') {
      if (method === 'POST') return json(200, { card: await store.restoreCard(as, id, key) });
    } else if (sub === 'cards' && part === 'versions') {
      // Its versions, kept by Postgres (035_card_revisions.sql), a page at a time; one's text brought back.
      if (!partId && method === 'GET') return json(200, await store.cardVersions(as, id, key, { before: new URL(request.url).searchParams.get('before') }));
      if (partId && partAction === 'restore' && method === 'POST') return json(200, { card: await store.restoreCardVersion(as, id, key, partId) });
    } else if (sub === 'cards' && part === 'trail') {
      // What its agents' sessions changed elsewhere while they held it (MI-100, cloud/trail.mjs).
      if (method === 'GET') return json(200, await store.cardTrail(as, id, key));
    } else if (sub === 'cards' && part === 'blockers') {
      // The cards it waits on, the whole list: { "blockers": ["AE-3"] }.
      if (method === 'PUT') return json(200, { card: await store.setBlockers(as, id, key, (await readJson(request))?.blockers) });
    } else if (sub === 'deleted' && !key && method === 'GET') {
      return json(200, await store.listDeleted(as, id));
    } else if (sub === 'cards' && part === undefined) {
      if (!key && method === 'POST') return json(201, { card: await store.createCard(as, id, await readJson(request)) });
      if (key && method === 'PATCH') return json(200, { card: await store.updateCard(as, id, key, await readJson(request)) });
      if (key && method === 'DELETE') {
        await store.deleteCard(as, id, key);
        return json(200, { ok: true });
      }
    }
    return write ? json(405, { error: 'method_not_allowed' }) : json(404, { error: 'not_found' });
  }

  async function route(request) {
    const url = new URL(request.url);
    const method = request.method ?? 'GET';
    let parts;
    try {
      parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    } catch {
      return json(400, { error: 'bad_path' });
    }

    if (url.pathname === '/.well-known/oauth-protected-resource' || url.pathname === '/.well-known/oauth-protected-resource/mcp') {
      return json(200, {
        resource: mcpResource,
        authorization_servers: [authUrl],
        bearer_methods_supported: ['header'],
        scopes_supported: ['openid', 'profile', 'email', 'offline_access'],
        resource_name: 'Mem-Island',
      });
    }

    if (parts[0] === 'mcp' && parts.length === 1) {
      const who = await caller(request, { mcp: true });
      if (!who) {
        return json(401, { error: 'unauthorized' }, { 'WWW-Authenticate': `Bearer resource_metadata="${resourceMetadata}"` });
      }
      // A person in several workspaces reaches each through MCP (MI-30); a token, or a call that names
      // its workspace (X-Mem-Island-Tenant), stays in one.
      const bound = Boolean(who.tenantId) || request.headers.has('x-mem-island-tenant');
      const workspaces = bound ? null : () => who.session.tenants.map((t) => ({ slug: t.slug, as: () => boardUser(who, request, t.slug) }));
      return handleMcp(request, { store, as: () => boardUser(who, request), workspaces, readOnly: who.scope === 'read', jev });
    }

    // The daily trigger: its key in the path (a trigger's path takes no query), or as ?key=. The
    // path is the one it had when it backed up too; now it prunes.
    if (parts[0] === 'internal' && parts[1] === 'backup' && parts.length <= 3) {
      const key = parts[2] ?? url.searchParams.get('key') ?? '';
      if (!config.cronSecret || !config.daily || !sameSecret(key, config.cronSecret)) return json(404, { error: 'not_found' });
      return json(200, await config.daily());
    }

    // The notifications' job, which the Worker's cron calls; and the trials' ends with it (MI-35).
    if (parts[0] === 'internal' && parts[1] === 'notify' && parts.length === 3) {
      if (!config.cronSecret || !notify || !sameSecret(parts[2], config.cronSecret)) return json(404, { error: 'not_found' });
      const ended = trials ? await trials.run() : null;
      // A trial ended: its workspace's members' sessions say it is read only at once (MI-35).
      if (ended?.ended) sessions.clear();
      return json(200, { ...(await notify.run()), ...(ended ? { trials: ended } : {}) });
    }

    // A Team's seats, its active members (MI-32), which the Worker's cron calls too.
    if (parts[0] === 'internal' && parts[1] === 'billing' && parts.length === 3) {
      if (!config.cronSecret || !billing || !sameSecret(parts[2], config.cronSecret)) return json(404, { error: 'not_found' });
      return json(200, await billing.syncSeats());
    }

    // The memory's assistant (MI-23), which the Worker's cron calls too: what was queued, weighed.
    // The search by meaning's embeddings with it (cloud/meaning.mjs), each where it is here.
    if (parts[0] === 'internal' && parts[1] === 'assist' && parts.length === 3) {
      if (!config.cronSecret || !(assist || meaning) || !sameSecret(parts[2], config.cronSecret)) return json(404, { error: 'not_found' });
      return json(200, { ...(assist ? await assist.run() : {}), ...(meaning ? { meaning: await meaning.embed() } : {}) });
    }

    if (parts[0] !== 'api') return json(404, { error: 'not_found' });
    // /api/t/<tenant>/… names the tenant; /api/… is the first one the user belongs to.
    let tenantSlug;
    if (parts[1] === 't' && parts.length >= 3) {
      tenantSlug = parts[2];
      parts = ['api', ...parts.slice(3)];
    }
    // The longest: /api/projects/<id>/cards/<key>/versions/<n>/restore.
    if (parts.length > 8) return json(404, { error: 'not_found' });
    const [, resource, id, sub, key, ...rest] = parts;
    const write = method !== 'GET' && method !== 'HEAD';

    // `github`: people sign in with GitHub, through the Mem-Island GitHub App (MI-18).
    if (resource === 'health' && method === 'GET') return json(200, { ok: true, cloud: true, github: Boolean(githubApp) });

    // What the sign-up form says before anyone signs in (MI-76): whether sign-up is open, and the
    // trial's days. Apart from /api/health, which a release is judged by and which asks nothing of
    // the database.
    // Without the billing, no trial (ADR-27, MI-144).
    if (resource === 'service' && !id && method === 'GET') return json(200, { signup: await accounts.signup(), trialDays, plans: Boolean(plans) });

    // The Mem-Island GitHub App's webhook, for every repository linked through it: no page, no
    // token, signed with the App's secret (cloud/github-app.mjs).
    if (resource === 'github' && id === 'app' && !sub && method === 'POST') {
      if (!github || !githubApp) return json(404, { error: 'not_found' });
      const body = await readBody(request, HOOK_MAX);
      const delivery = { event: request.headers.get('x-github-event'), signature: request.headers.get('x-hub-signature-256'), body };
      return json(200, await github.appHook({ secret: githubApp.webhookSecret, ...delivery }));
    }
    // Stripe's webhooks (MI-32): no page, no token, signed with the endpoint's secret.
    if (resource === 'stripe' && id === 'webhook' && !sub && method === 'POST') {
      if (!billing) return json(404, { error: 'not_found' });
      const body = await readBody(request, HOOK_MAX);
      const applied = await billing.webhook(body.toString('utf8'), request.headers.get('stripe-signature'));
      // A workspace's plan and status changed: its members' sessions say so at once (MI-35).
      if (applied.applied) sessions.clear();
      return json(200, applied);
    }
    // GitHub's webhook for a repository linked the old way: signed with the link's secret.
    if (resource === 'github' && UUID.test(id ?? '') && !sub && method === 'POST') {
      if (!github) return json(404, { error: 'not_found' });
      const body = await readBody(request, HOOK_MAX);
      return json(200, await github.hook(id, { event: request.headers.get('x-github-event'), signature: request.headers.get('x-hub-signature-256'), body }));
    }

    if (write) {
      const origin = request.headers.get('origin');
      if (origin && appOrigin && origin !== appOrigin) return json(403, { error: 'bad_origin' });
      if (request.headers.get('x-mem-island') !== '1') return json(403, { error: 'missing_header' });
    }

    // EventSource cannot send headers: it may carry its token as ?token=.
    const token = resource === 'events' ? (bearer(request) ?? url.searchParams.get('token')) : bearer(request);
    const who = await caller(request, { token });
    if (!who) return json(401, { error: 'unauthorized' });
    if (write && who.scope === 'read') return json(403, { error: 'read_only_token' });

    if (resource === 'session' && !id && method === 'GET') {
      const { tenants } = who.session;
      // The operator, as MI-42 says who it is: the page shows the Console to it alone.
      const user = { ...who.session.user, isAdmin: isOperator(who) };
      // The workspace the page works in (MI-31): the one it names, else the first.
      const wanted = tenantSlug ?? request.headers.get('x-mem-island-tenant');
      const current = (wanted && tenants.find((t) => t.slug === wanted)) || tenants[0];
      return json(200, {
        user,
        tenants: tenants.map(({ id: _id, ...t }) => t),
        tenant: current ? { slug: current.slug, name: current.name, role: current.role, plan: current.plan, status: current.status, ...(current.trialEnds ? { trialEnds: current.trialEnds } : {}) } : null,
        // The address agents add as the board's MCP server.
        mcp: mcpResource,
        // A model summarizes documents and ADRs into a project's memory (cloud/summary.mjs).
        summaries: summarizer ? { model: summarizer.model, provider: summarizer.provider } : null,
        // The GitHub App a person installs to link GitHub (cloud/github-app.mjs): none, the old way.
        github: githubApp ? { installUrl: githubApp.installUrl, clientId: githubApp.clientId } : null,
        // The parts of Mem-Island that are here (cloud/parts.mjs, MI-144): the page shows the Console, the
        // plans and checkout only where they are.
        parts: { billing: Boolean(billing), console: Boolean(operatorConsole) },
        // The operator's announcement to everyone (MI-43), a banner on the page.
        announcement: await accounts.announcement(),
        // A read-only workspace's admins, whom its other members ask (MI-35).
        ...(current?.status === 'read_only' && current.role !== 'admin' ? { admins: await store.workspaceAdmins(boardUser(who, request, current.slug)) } : {}),
      });
    }
    // The page's colours the account chose: the page's alone. The session read next has them.
    if (resource === 'session' && id === 'theme' && method === 'PUT') {
      if (who.via !== 'page') return json(403, { error: 'page_only' });
      const result = await accounts.setTheme(who.userId, (await readJson(request))?.theme);
      sessions.delete(who.userId);
      return json(200, result);
    }
    // Tokens, the admin and linking GitHub are the signed-in page's alone: a token makes no other token.
    if ((resource === 'tokens' || resource === 'admin' || resource === 'github') && who.via !== 'page') return json(403, { error: 'page_only' });
    if (resource === 'tokens') {
      if (!id && method === 'GET') return json(200, { tokens: await accounts.listTokens(who.userId) });
      if (!id && method === 'POST') {
        const as = boardUser(who, request, tenantSlug);
        return json(201, { token: await accounts.createToken(who.userId, as.tenantId, await readJson(request)) });
      }
      if (id && UUID.test(id) && method === 'DELETE') {
        await accounts.deleteToken(who.userId, id);
        return json(200, { ok: true });
      }
      return json(404, { error: 'not_found' });
    }
    if (resource === 'admin') return admin ? admin(request, who, method, id, sub, key) : json(404, { error: 'not_found' });
    // A new workspace of one's own (MI-31), on the page: its trial if the account had none.
    if (resource === 'workspaces' && !id && method === 'POST') {
      if (who.via !== 'page') return json(403, { error: 'page_only' });
      const workspace = await accounts.createWorkspace(who.userId, await readJson(request));
      sessions.delete(who.userId);
      return json(201, { workspace });
    }

    const as = boardUser(who, request, tenantSlug);
    // A read-only workspace's board changes nothing (MI-28), before any model is asked. A person's
    // notifications are their own, its admin pays to make it whole or makes it fit a plan (MI-34), and
    // a project's owner may still erase it (MI-40).
    const erase = resource === 'projects' && id && !sub && method === 'DELETE';
    if (write && as.workspaceReadOnly && !['notify', 'billing', 'workspace'].includes(resource) && !erase) return json(403, { error: 'workspace_read_only' });
    if (resource === 'workspace' && workspace) {
      // The workspace's settings (MI-34), its admins', on the page: its name, members and invitations.
      if (who.via !== 'page') return json(403, { error: 'page_only' });
      if (!id && method === 'GET') return json(200, { workspace: await workspace.get(as) });
      if (!id && method === 'PATCH') {
        const settings = await workspace.rename(as, await readJson(request));
        // Every member's session names it.
        sessions.clear();
        return json(200, { workspace: settings });
      }
      if (id === 'invitations' && !sub && method === 'POST') return json(201, { workspace: await workspace.invite(as, await readJson(request), who.session.user) });
      if (id === 'invitations' && sub && !key && method === 'DELETE') return json(200, { workspace: await workspace.withdraw(as, sub) });
      if (id === 'members' && sub && !key && (method === 'PATCH' || method === 'DELETE')) {
        const settings = method === 'PATCH' ? await workspace.setRole(as, sub, await readJson(request)) : await workspace.remove(as, sub);
        sessions.delete(sub);
        return json(200, { workspace: settings });
      }
      return json(404, { error: 'not_found' });
    }
    if (resource === 'billing' && billing) {
      // The workspace's plan and billing (MI-32), its admin's, on the page: Checkout and the Customer Portal by redirect.
      if (who.via !== 'page') return json(403, { error: 'page_only' });
      if (!id && method === 'GET') return json(200, { billing: await billing.billing(as) });
      if (id === 'checkout' && !sub && method === 'POST') return json(200, await billing.checkout(as, await readJson(request)));
      if (id === 'portal' && !sub && method === 'POST') return json(200, await billing.portal(as));
      return json(404, { error: 'not_found' });
    }
    // What every project holds, by everyone: the page's (MI-165). A token reads one project at a time, as an agent does.
    if (who.via === 'cli' && ['events', 'search', 'agents'].includes(resource)) return json(403, { error: 'page_only' });
    if (resource === 'events' && method === 'GET') return events(as, who.expires);
    if (resource === 'inbox' && !id && method === 'GET') return json(200, { inbox: await store.inbox(as) });
    if (resource === 'agents' && !id && method === 'GET') {
      // Every project the person sees, or one of them when the page picks one (MI-172): ?project=.
      return json(200, { agents: await store.agents(as, { project: url.searchParams.get('project') || null }) });
    }
    if (resource === 'agents' && id === 'trail' && !sub && method === 'GET') {
      // One session's signed changes, in order (MI-103, cloud/trail.mjs): ?harness=&model=&session=&project=.
      const named = Object.fromEntries(['harness', 'model', 'session'].map((k) => [k, url.searchParams.get(k) ?? '']));
      return json(200, await store.agentTrail(as, named, { project: url.searchParams.get('project') || null }));
    }
    if (resource === 'search' && !id && method === 'GET') {
      // The page's search through every project the person sees (MI-52), as MCP's search without a project: each with what it found.
      const q = url.searchParams.get('q') ?? '';
      const found = [];
      for (const p of await store.listProjects(as)) {
        const { words, groups } = await store.search(as, p.id, q);
        if (!words.length) return json(200, { words, projects: [] });
        if (Object.keys(groups).length) found.push({ project: p.id, name: p.name, columns: p.columns, groups });
      }
      return json(200, { words: queryWords(q), projects: found });
    }
    if (resource === 'github' && githubApp && !sub) {
      // The GitHub App's installations this person may use: what GitHub says, once it sent them
      // back to the page with a code ({ code }), and the repositories each covers.
      if (id === 'installations' && method === 'GET') return json(200, { installations: await store.githubInstallations(as) });
      if (id === 'installations' && method === 'POST') {
        const code = (await readJson(request))?.code;
        return json(200, { installations: await store.setGithubInstallations(as, await githubApp.installationsFor(code)) });
      }
      if (id === 'repositories' && method === 'GET') {
        const accounts = [];
        for (const i of await store.githubInstallations(as)) {
          try {
            accounts.push({ installation: i.id, account: i.account, type: i.type, repos: await githubApp.repositories(i.id) });
          } catch (err) {
            accounts.push({ installation: i.id, account: i.account, type: i.type, repos: [], error: err.message });
          }
        }
        return json(200, { accounts });
      }
      return json(404, { error: 'not_found' });
    }
    if (resource === 'notify' && notify) {
      // The user's own notifications: settings, devices (web push), and a test message.
      if (!id && method === 'GET') return json(200, await notify.settings(as));
      if (!id && method === 'PUT') return json(200, { settings: await notify.saveSettings(as, await readJson(request)) });
      if (id === 'subscriptions' && !sub && method === 'POST') return json(201, { device: await notify.subscribe(as, await readJson(request)) });
      if (id === 'subscriptions' && UUID.test(sub ?? '') && method === 'DELETE') return json(200, await notify.unsubscribe(as, sub));
      if (id === 'test' && !sub && method === 'POST') return json(200, await notify.test(as));
      return json(404, { error: 'not_found' });
    }
    if (resource === 'skill-templates' && !sub) {
      // Mem-Island's skill templates and the account's own, which it writes on the page.
      if (!id && method === 'GET') return json(200, await store.listTemplates(as));
      if (!id && method === 'POST') return json(201, { template: await store.createTemplate(as, await readJson(request)) });
      if (id && method === 'PATCH') return json(200, { template: await store.updateTemplate(as, id, await readJson(request)) });
      if (id && method === 'DELETE') return json(200, await store.deleteTemplate(as, id));
      return json(404, { error: 'not_found' });
    }
    // A project from its export's .zip (MI-41): the page alone, into the open workspace; ?check=1
    // says what it would bring, ?id= and ?name= give it another id and name.
    if (resource === 'projects' && id === 'import' && !sub && method === 'POST' && importer) {
      if (who.via !== 'page') return json(403, { error: 'page_only' });
      const params = new URL(request.url).searchParams;
      const options = { id: params.get('id') ?? '', name: params.get('name') ?? '', check: params.get('check') === '1' };
      const result = await importer(as, await readBody(request, IMPORT_LIMITS.zip), options);
      return json(options.check ? 200 : 201, { import: result });
    }
    if (resource === 'projects') return projects(request, as, method, id, sub, key, write, rest);
    return json(404, { error: 'not_found' });
  }

  return {
    async fetch(request) {
      try {
        return await route(request);
      } catch (err) {
        if (err instanceof HttpError) return json(err.status, { error: err.code, ...(err.details ?? {}) });
        log(`error: ${err?.stack ?? err}`);
        return json(500, { error: 'internal_error' });
      }
    },
  };
}
