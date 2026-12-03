-- The changes of a project's entities, for the page (ADR-7, MI-86): an agent's change of an entity
-- holds at once, so its people see what was written since they last looked, and undo a change. A
-- change is a version of an entity (053_entities.sql); here, up to when each person has looked at
-- them, and which change an undo undid, as the memory's changes have both (029, 034).

-- The change this one undid, on the page (cloud/entities.mjs, undoEntityChange).
alter table app.entity_revisions add column undoes bigint references app.entity_revisions (id) on delete set null;
create index entity_revisions_undoes on app.entity_revisions (undoes) where undoes is not null;

-- Up to when each person has looked at a project's changes of its entities (the Entities page's Changes).
create table app.entity_seen (
  tenant_id uuid not null,
  project_id uuid not null,
  user_id uuid not null references app.users on delete cascade,
  at timestamptz not null,
  primary key (project_id, user_id),
  foreign key (tenant_id, project_id) references app.projects (tenant_id, id) on delete cascade
);
alter table app.entity_seen enable row level security;
create policy entity_seen_own on app.entity_seen for all to mem_island_app
  using (user_id = app.uid() and app.can_read(project_id)) with check (tenant_id = app.tid() and user_id = app.uid() and app.can_read(project_id));
grant select, insert, update on app.entity_seen to mem_island_app;

-- The version a change makes, as 053 wrote it, and now: an undo (app.undoing names the change it
-- undoes) is a version of its own, which says so, and nobody's later changes go on with it.
create or replace function app.entity_revision() returns trigger
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  p uuid;
  e uuid;
  t uuid;
  now_state jsonb;
  before_state jsonb;
  who text := coalesce(nullif(app.via(), ''), 'owner');
  s jsonb := app.signature();
  undoing bigint := nullif(current_setting('app.undoing', true), '')::bigint;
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
    -- The same author going on with it: one version. Not an undo, and not after one.
    if undoing is null and latest.undoes is null and latest.actor is not distinct from app.uid() and latest.via = who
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
  insert into app.entity_revisions (tenant_id, project_id, entity, actor, via, state, signature, undoes)
  values (t, p, e, app.uid(), who, now_state, s, undoing);
  return null;
end
$$;
