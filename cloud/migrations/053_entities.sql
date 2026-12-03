-- Entities (ADR-7, MI-84): a project's concepts, each with a name, a kind, a line that says what it
-- is, a Markdown text, fields and links to other entities of the project. An entity carries
-- requirements: what the concept must be and why, built or not; it says the least that holds, and
-- does not mirror the code. A field is a record of its own (a name and a text, in an order), so
-- that a card can say later which ones it carries out; a link goes from one entity to another, with
-- a label and a line of explanation.
--
-- People and agents both write them, and what an agent writes holds at once, as in the memory: so
-- every change is signed (011_signatures.sql), and each version of an entity is kept whole, its
-- fields and links with it, by a trigger (ADR-1).

create table app.entities (
  tenant_id uuid not null,
  project_id uuid not null,
  id uuid not null,
  name text not null check (char_length(name) between 1 and 120),
  -- A short label, free text: Entity, Module, Service. For grouping and filtering, no more.
  kind text not null default '' check (char_length(kind) <= 40),
  line text not null default '' check (char_length(line) <= 200),
  body text not null default '' check (octet_length(body) <= 200000),
  created text not null,
  updated text not null,
  deleted_at timestamptz,
  -- Its last change's, as a document's: the versions keep each one's.
  signature jsonb check (octet_length(signature::text) <= 8000),
  primary key (project_id, id),
  foreign key (tenant_id, project_id) references app.projects (tenant_id, id) on delete cascade
);
-- One name once in a project, whatever its case; a deleted entity gives its name up.
create unique index entities_name on app.entities (project_id, lower(name)) where deleted_at is null;

create table app.entity_fields (
  tenant_id uuid not null,
  project_id uuid not null,
  id uuid not null,
  entity uuid not null,
  name text not null check (char_length(name) between 1 and 120),
  name_key text generated always as (lower(name)) stored,
  -- The requirement or the rule; for a thing such as a server, its value. No type.
  body text not null default '' check (char_length(body) <= 2000),
  position integer not null default 0,
  created_at timestamptz not null default now(),
  primary key (project_id, id),
  foreign key (tenant_id, project_id) references app.projects (tenant_id, id) on delete cascade,
  foreign key (project_id, entity) references app.entities (project_id, id) on delete cascade,
  -- A name once within its entity, whatever its case. Checked as a statement ends, so that one
  -- statement may swap two fields' names (a version brought back).
  constraint entity_fields_name unique (project_id, entity, name_key) deferrable initially immediate
);
create index entity_fields_entity on app.entity_fields (project_id, entity, position);

create table app.entity_links (
  tenant_id uuid not null,
  project_id uuid not null,
  id uuid not null,
  from_entity uuid not null,
  to_entity uuid not null,
  label text not null default '' check (char_length(label) <= 80),
  note text not null default '' check (char_length(note) <= 300),
  position integer not null default 0,
  created_at timestamptz not null default now(),
  primary key (project_id, id),
  foreign key (tenant_id, project_id) references app.projects (tenant_id, id) on delete cascade,
  -- Both of the link's own project.
  foreign key (project_id, from_entity) references app.entities (project_id, id) on delete cascade,
  foreign key (project_id, to_entity) references app.entities (project_id, id) on delete cascade,
  constraint entity_links_not_itself check (from_entity <> to_entity)
);
-- The same pair with the same label once.
create unique index entity_links_once on app.entity_links (project_id, from_entity, to_entity, lower(label));
create index entity_links_to on app.entity_links (project_id, to_entity);

-- An entity's versions: each the entity whole as it became, { name, kind, line, body, deleted,
-- fields: [{ id, name, text }], links: [{ id, to, label, note }] }, with who made it, through what,
-- and its signature. The one before it says how it was.
create table app.entity_revisions (
  id bigserial primary key,
  tenant_id uuid not null,
  project_id uuid not null,
  entity uuid not null,
  first_at timestamptz not null default now(),
  at timestamptz not null default now(),
  actor uuid,
  via text not null,
  state jsonb not null,
  signature jsonb check (octet_length(signature::text) <= 8000),
  foreign key (tenant_id, project_id) references app.projects (tenant_id, id) on delete cascade,
  foreign key (project_id, entity) references app.entities (project_id, id) on delete cascade
);
create index entity_revisions_entity on app.entity_revisions (project_id, entity, id desc);
create index entity_revisions_project on app.entity_revisions (project_id, at desc);

-- An entity whole, as its versions keep it: its fields in their order, and the links that go from
-- it, in the order they were made. Null when there is no such entity. It reads as its caller does: row-level security holds.
create function app.entity_state(p uuid, e uuid) returns jsonb language sql stable as $$
  select jsonb_build_object(
    'name', x.name, 'kind', x.kind, 'line', x.line, 'body', x.body, 'deleted', x.deleted_at is not null,
    'fields', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name, 'text', f.body) order by f.position, f.created_at, f.id)
                        from app.entity_fields f where f.project_id = x.project_id and f.entity = x.id), '[]'::jsonb),
    'links', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'to', l.to_entity, 'label', l.label, 'note', l.note) order by l.position, l.created_at, l.id)
                       from app.entity_links l where l.project_id = x.project_id and l.from_entity = x.id), '[]'::jsonb))
  from app.entities x where x.project_id = p and x.id = e
$$;

-- The version a change makes. It runs as the transaction ends (the triggers below are deferred),
-- so that a change of an entity with several of its fields and links is one version, whichever way
-- it comes: the page, MCP, an import, SQL. One author's changes one after another within half an
-- hour are one version too, as a document's are (034_document_revisions.sql): the same account,
-- through the same channel, and for an agent the same session; a deletion or its restore starts
-- one of its own.
create function app.entity_revision() returns trigger
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  p uuid;
  e uuid;
  t uuid;
  now_state jsonb;
  before_state jsonb;
  who text := coalesce(nullif(app.via(), ''), 'owner');
  s jsonb := app.signature();
  latest app.entity_revisions;
begin
  if tg_table_name = 'entities' then
    p := new.project_id;
    e := new.id;
  elsif tg_table_name = 'entity_links' then
    if tg_op = 'DELETE' then
      p := old.project_id;
      e := old.from_entity;
    else
      p := new.project_id;
      e := new.from_entity;
    end if;
  else
    if tg_op = 'DELETE' then
      p := old.project_id;
      e := old.entity;
    else
      p := new.project_id;
      e := new.entity;
    end if;
  end if;
  now_state := app.entity_state(p, e);
  -- Gone with its project.
  if now_state is null then
    return null;
  end if;
  select * into latest from app.entity_revisions r where r.project_id = p and r.entity = e order by r.id desc limit 1;
  if found then
    -- As its latest version has it: nothing changed, or this transaction's version is written already.
    if latest.state = now_state then
      return null;
    end if;
    -- The same author going on with it: one version.
    if latest.actor is not distinct from app.uid() and latest.via = who
       and coalesce(latest.signature #>> '{agent,session}', '') = coalesce(s #>> '{agent,session}', '')
       and latest.at > now() - interval '30 minutes' and latest.state -> 'deleted' = now_state -> 'deleted' then
      select r.state into before_state from app.entity_revisions r where r.project_id = p and r.entity = e and r.id < latest.id order by r.id desc limit 1;
      if before_state = now_state then
        -- Back as it was: no change at all.
        delete from app.entity_revisions r where r.id = latest.id;
      else
        update app.entity_revisions r set state = now_state, at = now(), signature = s where r.id = latest.id;
      end if;
      return null;
    end if;
  end if;
  select x.tenant_id into t from app.entities x where x.project_id = p and x.id = e;
  insert into app.entity_revisions (tenant_id, project_id, entity, actor, via, state, signature)
  values (t, p, e, app.uid(), who, now_state, s);
  return null;
end
$$;

create constraint trigger entities_revision after insert or update on app.entities
  deferrable initially deferred for each row execute function app.entity_revision();
create constraint trigger entity_fields_revision after insert or update or delete on app.entity_fields
  deferrable initially deferred for each row execute function app.entity_revision();
create constraint trigger entity_links_revision after insert or update or delete on app.entity_links
  deferrable initially deferred for each row execute function app.entity_revision();

-- Signed: the entity by its last change, each version by the change that made it. An agent's
-- change through MCP without its signature is refused (app.sign).
create trigger entities_sign before insert or update on app.entities
  for each row execute function app.sign();
create trigger entity_revisions_sign before insert or update on app.entity_revisions
  for each row execute function app.sign();

-- The pages that follow the project live hear of them.
create trigger entities_changed after insert or update or delete on app.entities
  for each row execute function app.note_change();
create trigger entity_fields_changed after insert or update or delete on app.entity_fields
  for each row execute function app.note_change();
create trigger entity_links_changed after insert or update or delete on app.entity_links
  for each row execute function app.note_change();

-- Row-level security, as for documents: who reads the project reads them, who writes it writes
-- them. An entity is kept, marked deleted, as a document is; its versions are the trigger's alone.
alter table app.entities enable row level security;
alter table app.entity_fields enable row level security;
alter table app.entity_links enable row level security;
alter table app.entity_revisions enable row level security;

create policy entities_read on app.entities for select to mem_island_app using (app.can_read(project_id));
create policy entities_add on app.entities for insert to mem_island_app
  with check (tenant_id = app.tid() and app.can_write(project_id));
create policy entities_change on app.entities for update to mem_island_app
  using (app.can_write(project_id)) with check (tenant_id = app.tid() and app.can_write(project_id));

create policy entity_fields_read on app.entity_fields for select to mem_island_app using (app.can_read(project_id));
create policy entity_fields_add on app.entity_fields for insert to mem_island_app
  with check (tenant_id = app.tid() and app.can_write(project_id));
create policy entity_fields_change on app.entity_fields for update to mem_island_app
  using (app.can_write(project_id)) with check (tenant_id = app.tid() and app.can_write(project_id));
create policy entity_fields_remove on app.entity_fields for delete to mem_island_app using (app.can_write(project_id));

create policy entity_links_read on app.entity_links for select to mem_island_app using (app.can_read(project_id));
create policy entity_links_add on app.entity_links for insert to mem_island_app
  with check (tenant_id = app.tid() and app.can_write(project_id));
create policy entity_links_change on app.entity_links for update to mem_island_app
  using (app.can_write(project_id)) with check (tenant_id = app.tid() and app.can_write(project_id));
create policy entity_links_remove on app.entity_links for delete to mem_island_app using (app.can_write(project_id));

create policy entity_revisions_read on app.entity_revisions for select to mem_island_app using (app.can_read(project_id));

grant select, insert, update on app.entities to mem_island_app;
grant select, insert, update, delete on app.entity_fields, app.entity_links to mem_island_app;
grant select on app.entity_revisions to mem_island_app;
grant execute on function app.entity_state(uuid, uuid) to mem_island_app;
