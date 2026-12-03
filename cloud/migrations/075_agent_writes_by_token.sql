-- An agent's write is one through MCP or with a token on the API (MI-165, CR-6 #1): the memory's
-- assistant checks both (039_memory_assist.sql, 058_entity_assist.sql), where it checked MCP's
-- alone, so that an agent calling the API itself is checked as one. Otherwise as they were.

create or replace function app.assist_memory_write() returns trigger
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if app.via() in ('mcp', 'cli') and new.deleted_at is null and new.summary_of is null
     and app.is_memory_folder(new.project_id, new.folder)
     and (tg_op = 'INSERT' or new.body is distinct from old.body or new.folder is distinct from old.folder) then
    perform app.queue_assist(new.tenant_id, new.project_id, 'checks', jsonb_build_object('kind', 'document', 'id', new.id));
  end if;
  return null;
end
$$;

create or replace function app.assist_entity_write() returns trigger
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if app.via() in ('mcp', 'cli') and new.deleted_at is null
     and (tg_op = 'INSERT' or (new.name, new.kind, new.line, new.body, new.updated) is distinct from (old.name, old.kind, old.line, old.body, old.updated))
     and not exists (select 1 from app.assist_events e
                     where e.project_id = new.project_id and e.piece = 'checks' and e.source @> jsonb_build_object('kind', 'entity', 'id', new.id)) then
    perform app.queue_assist(new.tenant_id, new.project_id, 'checks', jsonb_build_object('kind', 'entity', 'id', new.id));
  end if;
  return null;
end
$$;
