-- A project's owner deletes it, on the page alone (MI-40), and everything of it goes: every table
-- that names a project cascades from app.projects, its Memory folder too (031). The function runs as
-- the tables' owner, so that the guards that hold the API's role (ADRs, reviews) let the cascade
-- through; app.decides is the check, a page session of one of its owners.
create function app.delete_project(p uuid) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if not app.decides(p) then
    raise exception 'only an owner of the project deletes it, on the page' using errcode = '42501';
  end if;
  -- A token bound to it alone would be left with no project, and none is every project (010): it
  -- goes. The others keep their other projects.
  delete from app.api_tokens where p = any (projects) and cardinality(array_remove(projects, p)) = 0;
  update app.api_tokens set projects = array_remove(projects, p) where p = any (projects);
  delete from app.projects where id = p;
  -- What changed in it, for the pages that followed it (no foreign key: the cascade wrote some too).
  delete from app.changes where project_id = p;
end
$$;
revoke all on function app.delete_project(uuid) from public;
grant execute on function app.delete_project(uuid) to mem_island_app;

-- How many projects the caller sees, for the pages that follow the board live: when it falls, one
-- was deleted or the caller taken off it, and the page leaves it (cloud/api.mjs, events).
create function app.projects_seen() returns integer
language sql stable security definer set search_path = app, pg_temp as $$
  select count(*)::int from app.project_members m
  join app.tenant_members t on t.tenant_id = m.tenant_id and t.user_id = m.user_id and t.status = 'active'
  where m.user_id = app.uid() and m.tenant_id = app.tid() and app.in_scope(m.project_id)
$$;
