-- An invitation into a project names one of a project's roles (MI-165, CR-6 #5): an import could
-- write one as `admin`, which sign-in then failed to take, every time, so that the account was
-- locked out. Those already written go; the import and sign-in check it too.

delete from app.invitations where project_id is not null and role not in ('owner', 'editor', 'viewer');

alter table app.invitations add constraint invitations_project_role
  check (project_id is null or role in ('owner', 'editor', 'viewer'));
