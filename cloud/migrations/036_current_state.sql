-- The memory's brief (MI-12): every new project starts with a document "Current state" in its
-- folder Memory, what matters now, which agents read first and keep up to date. The Memory page
-- shows it open above the rest, and get_project gives it first unless its owners order it
-- otherwise (cloud/mcp.mjs, memoryItems). Projects made before keep what they have: the page
-- offers to make theirs.

-- What a new "Current state" holds: the page's Create Current state writes the same (CURRENT_STATE
-- in core/board.mjs).
create function app.current_state_template() returns text language sql immutable as $$
  select E'What matters now, in a few lines: what is in progress, what was just decided, and what waits on whom. Every session reads it first; keep it short and up to date.\n\n## Now\n\n## Next\n\n## Waiting on\n'
$$;

create or replace function app.project_memory_folder() returns trigger
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  folder uuid := gen_random_uuid();
  stamp text := to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
begin
  insert into app.document_folders (tenant_id, project_id, id, name) values (new.tenant_id, new.id, folder, 'Memory');
  insert into app.documents (tenant_id, project_id, id, name, body, created, updated, folder)
  values (new.tenant_id, new.id, gen_random_uuid(), 'Current state', app.current_state_template(), stamp, stamp, folder);
  return null;
end
$$;
