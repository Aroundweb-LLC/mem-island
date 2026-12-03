-- Inviting an address again changes the role of its invitation (INSERT … ON CONFLICT DO
-- UPDATE), which needs an update policy of its own.
create policy invitations_change on app.invitations for update to kanban_app
  using (tenant_id = app.tid() and (app.tenant_role() = 'admin' or (project_id is not null and app.is_owner(project_id))))
  with check (tenant_id = app.tid() and (app.tenant_role() = 'admin' or (project_id is not null and app.is_owner(project_id))));
grant update on app.invitations to kanban_app;
