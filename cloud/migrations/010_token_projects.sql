-- A token may reach only some of its user's projects. The API names them in app.projects for
-- the request's transaction, and project_role, under every policy and trigger, sees no other:
-- the project is not there. Empty, as on the page or through OAuth, it is every project. A
-- token limited so makes no project and, from a tenant's admin, invites to no other one. (A
-- read-only token's transaction is read only: cloud/db.mjs.)
alter table app.api_tokens add column projects uuid[]
  check (projects is null or cardinality(projects) between 1 and 100);

create function app.unscoped() returns boolean language sql stable as $$
  select coalesce(current_setting('app.projects', true), '') = ''
$$;

create function app.in_scope(p uuid) returns boolean language sql stable as $$
  select app.unscoped() or p = any (string_to_array(current_setting('app.projects', true), ',')::uuid[])
$$;

grant execute on function app.unscoped(), app.in_scope(uuid) to kanban_app;

create or replace function app.project_role(p uuid) returns text
language sql stable security definer set search_path = app, pg_temp as $$
  select m.role from app.project_members m
  join app.tenant_members t on t.tenant_id = m.tenant_id and t.user_id = m.user_id and t.status = 'active'
  join app.users u on u.id = m.user_id and u.status = 'active'
  where m.project_id = p and m.user_id = app.uid() and m.tenant_id = app.tid() and app.in_scope(p)
$$;

drop policy projects_create on app.projects;
create policy projects_create on app.projects for insert to kanban_app
  with check (tenant_id = app.tid() and app.tenant_role() is not null and app.unscoped());

drop policy invitations_read on app.invitations;
drop policy invitations_add on app.invitations;
drop policy invitations_change on app.invitations;
drop policy invitations_remove on app.invitations;
create policy invitations_read on app.invitations for select to kanban_app
  using (tenant_id = app.tid() and ((app.tenant_role() = 'admin' and app.unscoped()) or (project_id is not null and app.is_owner(project_id))));
create policy invitations_add on app.invitations for insert to kanban_app
  with check (tenant_id = app.tid() and ((app.tenant_role() = 'admin' and app.unscoped()) or (project_id is not null and app.is_owner(project_id))));
create policy invitations_change on app.invitations for update to kanban_app
  using (tenant_id = app.tid() and ((app.tenant_role() = 'admin' and app.unscoped()) or (project_id is not null and app.is_owner(project_id))))
  with check (tenant_id = app.tid() and ((app.tenant_role() = 'admin' and app.unscoped()) or (project_id is not null and app.is_owner(project_id))));
create policy invitations_remove on app.invitations for delete to kanban_app
  using (tenant_id = app.tid() and ((app.tenant_role() = 'admin' and app.unscoped()) or (project_id is not null and app.is_owner(project_id))));
