-- Memory is a reserved name: the folder of a project's memory (MEMORY_FOLDER in core/board.mjs,
-- whose documents get_project gives every session). Every project has it from the start; it
-- keeps its name, and goes only with its project; no other folder takes the name, in any case.
-- So no folder moves into or out of the memory by a new name (029_memory_changes.sql).

-- A folder of the name in another case is the memory already, as the board read it so far.
update app.document_folders set name = 'Memory' where lower(name) = 'memory' and name <> 'Memory';
insert into app.document_folders (tenant_id, project_id, id, name)
  select p.tenant_id, p.id, gen_random_uuid(), 'Memory' from app.projects p
  where not exists (select 1 from app.document_folders f where f.project_id = p.id and lower(f.name) = 'memory');

create function app.memory_folder_guard() returns trigger
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if tg_op = 'DELETE' then
    -- Its project, deleted, takes it along.
    if lower(old.name) = 'memory' and exists (select 1 from app.projects where id = old.project_id) then
      raise exception 'Memory is the project''s memory: it is not deleted' using errcode = 'KB414';
    end if;
    return old;
  end if;
  if tg_op = 'UPDATE' and lower(old.name) = 'memory' then
    if new.name <> old.name then
      raise exception 'Memory is the project''s memory: it keeps its name' using errcode = 'KB414';
    end if;
  elsif lower(new.name) = 'memory' and (tg_op = 'UPDATE' or new.name <> 'Memory') then
    raise exception 'Memory is the project''s memory: no other folder takes its name' using errcode = 'KB414';
  end if;
  return new;
end
$$;

-- A new project's Memory: made here, before its owner is a member, so past its row-level security.
create function app.project_memory_folder() returns trigger
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  insert into app.document_folders (tenant_id, project_id, id, name) values (new.tenant_id, new.id, gen_random_uuid(), 'Memory');
  return null;
end
$$;

create trigger document_folders_memory before insert or update or delete on app.document_folders
  for each row execute function app.memory_folder_guard();
create trigger projects_memory_folder after insert on app.projects
  for each row execute function app.project_memory_folder();
