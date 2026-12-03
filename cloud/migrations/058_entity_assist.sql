-- The memory's assistant covers entities (ADR-7, MI-90): ADR-7's two risks, an entity that falls
-- behind the work and two homes for one fact, given to it (039_memory_assist.sql). Advice to the
-- project's owners, never an action, each piece off until they turn it on.

-- An advice is about a Memory document or about an entity: the one that may be out of date, or
-- that an agent wrote. `source` names the other place, an entity as { "kind": "entity", "id",
-- "name" }. A decision in a comment is about neither.
alter table app.memory_advice add column entity uuid;
alter table app.memory_advice add constraint memory_advice_entity
  foreign key (project_id, entity) references app.entities (project_id, id) on delete cascade;
alter table app.memory_advice drop constraint memory_advice_check1;
alter table app.memory_advice add constraint memory_advice_about
  check (num_nonnulls(document, entity) = case when kind = 'decision' then 0 else 1 end);
create index memory_advice_of_entity on app.memory_advice (project_id, entity) where closed_at is null;

-- An entity an agent wrote, through MCP: its name, kind, line or text, or one of its fields or
-- links, which touch its `updated` (cloud/entities.mjs). An agent writes its fields one by one,
-- so one event an entity while it waits. `source`: { "kind": "entity", "id" }.
create function app.assist_entity_write() returns trigger
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if app.via() = 'mcp' and new.deleted_at is null
     and (tg_op = 'INSERT' or (new.name, new.kind, new.line, new.body, new.updated) is distinct from (old.name, old.kind, old.line, old.body, old.updated))
     and not exists (select 1 from app.assist_events e
                     where e.project_id = new.project_id and e.piece = 'checks' and e.source @> jsonb_build_object('kind', 'entity', 'id', new.id)) then
    perform app.queue_assist(new.tenant_id, new.project_id, 'checks', jsonb_build_object('kind', 'entity', 'id', new.id));
  end if;
  return null;
end
$$;
create trigger entities_assist after insert or update on app.entities
  for each row execute function app.assist_entity_write();

-- A change of an entity closes what the assistant said of it, as a change of a Memory document's
-- text does: it may be out of date no longer, or say other things now.
create function app.entity_advice_updated() returns trigger
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if (new.name, new.kind, new.line, new.body, new.updated) is distinct from (old.name, old.kind, old.line, old.body, old.updated) then
    update app.memory_advice set closed_at = now(), closed_by = app.uid(), closed_as = 'updated'
    where project_id = new.project_id and entity = new.id and closed_at is null;
  end if;
  return null;
end
$$;
create trigger entities_advice_updated after update on app.entities
  for each row execute function app.entity_advice_updated();
