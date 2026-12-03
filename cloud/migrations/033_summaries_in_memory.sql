-- A summary is a document of the folder Memory (028_memory_summaries.sql). One that leaves the
-- folder is a document like any other and no longer names its source: the source offers Summarize
-- again, and its next summary goes into Memory. Caught on every way in: the page, MCP, an import,
-- SQL.
create function app.summary_in_memory() returns trigger
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if new.summary_of is not null and not app.is_memory_folder(new.project_id, new.folder) then
    new.summary_of := null;
  end if;
  return new;
end
$$;

create trigger documents_summary_in_memory before insert or update of summary_of, folder on app.documents
  for each row execute function app.summary_in_memory();

-- Those that left it so far.
update app.documents set summary_of = null where summary_of is not null and not app.is_memory_folder(project_id, folder);
