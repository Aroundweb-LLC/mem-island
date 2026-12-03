// The search by meaning's embeddings (MI-23, MI-58): those of every card, document, ADR and entity
// agents may read, in the projects whose owners turned `meaning` on (core/board.mjs, MEMORY_ASSIST),
// kept up to date as they change (app.embeddings, migrations 040 and 056). The Worker's cron runs
// `embed` with the memory's assistant (/internal/assist). Part of the core: it asks no model but the
// embedder (cloud/embed.mjs, EMBED_URL), and without one it does nothing (ADR-27, MI-144).
import { createHash } from 'node:crypto';
import { normalizeProject } from '../core/board.mjs';
import { vectorText } from './embed.mjs';

// The items one run embeds at most, all projects together, and how much of each it reads.
const EMBED_MAX = 400;
const EMBED_CUT = 6000;

const cut = (text, max) => {
  const clean = String(text ?? '').replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
};

/** The embeddings' job: `embed` brings them up to date, as the owner. */
export function createMeaning(db, { embedder = null, log = () => {} } = {}) {
  /** The project's access and settings, as the store reads them. */
  async function projectOf(c, id) {
    const { rows } = await c.query('select * from app.projects where id = $1', [id]);
    const row = rows[0];
    if (!row) return null;
    const p = normalizeProject(row.slug, { name: row.name, prefix: row.prefix, agentAccess: row.agent_access, memoryAssist: row.memory_assist });
    return { uuid: row.id, tenantId: row.tenant_id, prefix: p.prefix, access: p.agentAccess, assist: p.memoryAssist };
  }

  /** What of a project is embedded: each card, document, ADR and entity its agents may read, as `kind`, `ref` and `text`. */
  async function embeddable(c, project) {
    const items = [];
    const { access, uuid } = project;
    if (access.tasks !== false) {
      const { rows } = await c.query('select number, title, card_group, body from app.cards where project_id = $1 and deleted_at is null', [uuid]);
      for (const k of rows) items.push({ kind: 'card', ref: String(k.number), text: `${project.prefix}-${k.number} ${k.title}${k.card_group ? ` (${k.card_group})` : ''}\n${k.body}` });
    }
    if (access.decisions !== false) {
      const { rows } = await c.query('select number, title, status, body from app.adrs where project_id = $1 and deleted_at is null', [uuid]);
      for (const a of rows) items.push({ kind: 'adr', ref: String(a.number), text: `ADR-${a.number} ${a.title} (${a.status})\n${a.body}` });
    }
    const { rows: documents } = await c.query(
      'select id, name, body, summary_of, app.is_memory_folder(project_id, folder) as in_memory from app.documents where project_id = $1 and deleted_at is null',
      [uuid],
    );
    for (const d of documents) {
      if (access[d.in_memory ? 'memory' : 'files'] === false) continue;
      // A summary of a part kept from agents is that part.
      if (d.summary_of && access[d.summary_of.kind === 'adr' ? 'decisions' : 'files'] === false) continue;
      items.push({ kind: 'document', ref: d.id, text: `${d.name}\n${d.body}` });
    }
    // An entity by its name, kind and line, its fields and its text (MI-88): a field changed is embedded again.
    if (access.entities !== false) {
      const { rows } = await c.query(
        `select e.id, e.name, e.kind, e.line, e.body,
           (select coalesce(string_agg('- ' || f.name || ': ' || f.body, E'\\n' order by f.position, f.created_at, f.id), '') from app.entity_fields f
              where f.project_id = e.project_id and f.entity = e.id) as fields
         from app.entities e where e.project_id = $1 and e.deleted_at is null`,
        [uuid],
      );
      for (const e of rows) {
        items.push({ kind: 'entity', ref: e.id, text: [`${e.name}${e.kind ? ` (${e.kind})` : ''}${e.line ? `: ${e.line}` : ''}`, e.fields, e.body].filter(Boolean).join('\n') });
      }
    }
    return items.map((i) => ({ ...i, text: cut(i.text, EMBED_CUT) }));
  }

  /** Brings a project's embeddings up to date, at most `room` of them: how many it embedded and took away. */
  async function embedProject(c, project, room) {
    if (!project.assist.meaning.on) {
      const { rowCount } = await c.query('delete from app.embeddings where project_id = $1', [project.uuid]);
      return { embedded: 0, dropped: rowCount };
    }
    const hash = (text) => createHash('sha256').update(`${embedder.model}\n${text}`).digest('hex');
    const want = new Map((await embeddable(c, project)).map((i) => [`${i.kind}:${i.ref}`, { ...i, hash: hash(i.text) }]));
    const { rows: have } = await c.query('select kind, ref, hash from app.embeddings where project_id = $1', [project.uuid]);
    const kept = new Map(have.map((h) => [`${h.kind}:${h.ref}`, h.hash]));
    let dropped = 0;
    for (const h of have) {
      if (want.has(`${h.kind}:${h.ref}`)) continue;
      dropped += (await c.query('delete from app.embeddings where project_id = $1 and kind = $2 and ref = $3', [project.uuid, h.kind, h.ref])).rowCount;
    }
    const fresh = [...want.entries()].filter(([k, i]) => kept.get(k) !== i.hash).map(([, i]) => i).slice(0, room);
    if (fresh.length) {
      const vectors = await embedder.embed(fresh.map((i) => i.text), { tenant: project.tenantId });
      for (const [n, i] of fresh.entries()) {
        await c.query(
          `insert into app.embeddings (tenant_id, project_id, kind, ref, hash, model, embedding) values ($1, $2, $3, $4, $5, $6, $7::vector)
           on conflict (project_id, kind, ref) do update set hash = excluded.hash, model = excluded.model, embedding = excluded.embedding, at = now()`,
          [project.tenantId, project.uuid, i.kind, i.ref, i.hash, embedder.model, vectorText(vectors[n])],
        );
      }
    }
    return { embedded: fresh.length, dropped };
  }

  return {
    /**
     * The search by meaning's embeddings, up to date: those of the projects that have it on, as their
     * items change, EMBED_MAX a run, and none of those that turned it off. A project that fails
     * waits for the next run, and a read-only workspace's until it is whole again (MI-28).
     */
    async embed() {
      if (!embedder) return { skipped: 'embeddings_not_configured' };
      const { rows: projects } = await db.asOwner((c) =>
        c.query(
          `select p.id from app.projects p join app.tenants t on t.id = p.tenant_id
           where t.status <> 'read_only'
             and (p.memory_assist -> 'meaning' ->> 'on' = 'true' or exists (select 1 from app.embeddings e where e.project_id = p.id))
           order by p.id`,
        ),
      );
      let embedded = 0;
      let dropped = 0;
      let failed = 0;
      for (const { id } of projects) {
        if (embedded >= EMBED_MAX) break;
        try {
          const done = await db.asOwner(async (c) => embedProject(c, await projectOf(c, id), EMBED_MAX - embedded));
          embedded += done.embedded;
          dropped += done.dropped;
        } catch (err) {
          failed += 1;
          log(`meaning: embeddings of ${id}: ${err.code ?? ''} ${err.message}`);
        }
      }
      return { projects: projects.length, embedded, dropped, failed };
    },
  };
}
