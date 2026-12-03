-- Cards and decisions name the entities they are about (ADR-7 point 4, MI-87), as cards name the
-- ADRs they carry out (app.adr_cards): entities of the same project, each row signed. An entity
-- shows its cards and its decisions from these rows, and a card brings its entities to the agent
-- that takes it. A card or an entity deleted from the page keeps its rows, and is back with them.

create table app.card_entities (
  tenant_id uuid not null,
  project_id uuid not null,
  card integer not null,
  entity uuid not null,
  linked_by uuid,
  via text not null,
  at timestamptz not null default now(),
  signature jsonb check (octet_length(signature::text) <= 8000),
  primary key (project_id, card, entity),
  foreign key (tenant_id, project_id) references app.projects (tenant_id, id) on delete cascade,
  foreign key (project_id, card) references app.cards (project_id, number) on delete cascade,
  foreign key (project_id, entity) references app.entities (project_id, id) on delete cascade
);
create index card_entities_entity on app.card_entities (project_id, entity);

create table app.adr_entities (
  tenant_id uuid not null,
  project_id uuid not null,
  adr integer not null,
  entity uuid not null,
  linked_by uuid,
  via text not null,
  at timestamptz not null default now(),
  signature jsonb check (octet_length(signature::text) <= 8000),
  primary key (project_id, adr, entity),
  foreign key (tenant_id, project_id) references app.projects (tenant_id, id) on delete cascade,
  foreign key (project_id, adr) references app.adrs (project_id, number) on delete cascade,
  foreign key (project_id, entity) references app.entities (project_id, id) on delete cascade
);
create index adr_entities_entity on app.adr_entities (project_id, entity);

-- A card's version keeps its entities, by their ids in order, as it keeps its other fields
-- (035_card_revisions.sql): the same function, with them.
create or replace function app.card_state(c app.cards) returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object(
    'title', c.title, 'status', c.status, 'tag', c.tag, 'group', c.card_group, 'order', c.ord,
    'created', c.created, 'started', c.started, 'updated', c.updated, 'done', c.done, 'due', c.due,
    'repeat', c.repeat, 'criteria', c.criteria, 'body', c.body,
    'follows', case when c.follows is null then '' else (select p.prefix from app.projects p where p.id = c.project_id) || '-' || c.follows end,
    'entities', coalesce((select jsonb_agg(x.entity order by x.entity) from app.card_entities x where x.project_id = c.project_id and x.card = c.number), '[]'::jsonb),
    'deleted', c.deleted_at is not null)
$$;

-- A change of a card's entities is a version of the card. It runs as the transaction ends, so
-- that several rows are one version: where the card itself changed in the same transaction, its
-- version has them already, or takes them; a change of its entities alone is a version of its own.
create function app.card_entities_revision() returns trigger
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  p uuid;
  n integer;
  c app.cards;
  state jsonb;
  latest app.card_revisions;
begin
  if tg_op = 'DELETE' then
    p := old.project_id;
    n := old.card;
  else
    p := new.project_id;
    n := new.card;
  end if;
  select * into c from app.cards x where x.project_id = p and x.number = n;
  -- Gone with its project.
  if not found then
    return null;
  end if;
  state := app.card_state(c);
  select * into latest from app.card_revisions r where r.project_id = p and r.number = n order by r.id desc limit 1;
  if found then
    -- As its latest version has them: nothing changed, or this transaction's version is written already.
    if coalesce(latest.card -> 'entities', '[]'::jsonb) = state -> 'entities' then
      return null;
    end if;
    -- This transaction's version of the card (now() is the transaction's start): its entities with it.
    if latest.at = now() then
      update app.card_revisions r set card = r.card || jsonb_build_object('entities', state -> 'entities') where r.id = latest.id;
      return null;
    end if;
  end if;
  insert into app.card_revisions (tenant_id, project_id, number, actor, via, card)
  values (c.tenant_id, p, n, app.uid(), coalesce(nullif(app.via(), ''), 'owner'), state);
  return null;
end
$$;

create constraint trigger card_entities_revision after insert or delete on app.card_entities
  deferrable initially deferred for each row execute function app.card_entities_revision();

-- Taking an entity off a decided ADR changes what the decision is said to be about: only the
-- owner, on the page, as with its cards (app.adr_cards_guard).
create function app.adr_entities_guard() returns trigger language plpgsql as $$
begin
  if current_user <> 'mem_island_app' then
    return old;
  end if;
  if exists (select 1 from app.adrs a where a.project_id = old.project_id and a.number = old.adr and a.status <> 'proposed')
     and not app.decides(old.project_id) then
    raise exception 'only the project owner takes an entity off a decided ADR, on the page' using errcode = '42501';
  end if;
  return old;
end
$$;

create trigger adr_entities_guard before delete on app.adr_entities
  for each row execute function app.adr_entities_guard();

-- Signed (011_signatures.sql), and the page hears of them.
create trigger card_entities_sign before insert on app.card_entities
  for each row execute function app.sign();
create trigger adr_entities_sign before insert on app.adr_entities
  for each row execute function app.sign();
create trigger card_entities_changed after insert or delete on app.card_entities
  for each row execute function app.note_change();
create trigger adr_entities_changed after insert or delete on app.adr_entities
  for each row execute function app.note_change();

-- Row-level security, as for a card's ADRs and blockers: who reads the project reads them, who
-- writes it adds and takes away, under their own name and the way they came.
alter table app.card_entities enable row level security;
alter table app.adr_entities enable row level security;
create policy card_entities_read on app.card_entities for select to mem_island_app using (app.can_read(project_id));
create policy card_entities_add on app.card_entities for insert to mem_island_app
  with check (tenant_id = app.tid() and linked_by = app.uid() and via = app.via() and app.can_write(project_id));
create policy card_entities_remove on app.card_entities for delete to mem_island_app using (app.can_write(project_id));
create policy adr_entities_read on app.adr_entities for select to mem_island_app using (app.can_read(project_id));
create policy adr_entities_add on app.adr_entities for insert to mem_island_app
  with check (tenant_id = app.tid() and linked_by = app.uid() and via = app.via() and app.can_write(project_id));
create policy adr_entities_remove on app.adr_entities for delete to mem_island_app using (app.can_write(project_id));
grant select, insert, delete on app.card_entities, app.adr_entities to mem_island_app;
