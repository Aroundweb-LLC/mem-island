-- A project's Files in folders, one level: a folder holds documents, none inside another. A
-- folder is a thing of its own, so it may stay empty; deleting one (the store) moves its
-- documents out of it first. A document's name is once within its folder (or among those in
-- none), whatever its case.
create table app.document_folders (
  tenant_id uuid not null,
  project_id uuid not null,
  id uuid not null,
  name text not null check (char_length(name) between 1 and 80),
  created timestamptz not null default now(),
  signature jsonb check (octet_length(signature::text) <= 8000),
  primary key (project_id, id),
  foreign key (tenant_id, project_id) references app.projects (tenant_id, id) on delete cascade
);
create unique index document_folders_name on app.document_folders (project_id, lower(name));

alter table app.documents add column folder uuid;
alter table app.documents add constraint documents_folder foreign key (project_id, folder) references app.document_folders (project_id, id);
drop index app.documents_name;
create unique index documents_name on app.documents (project_id, coalesce(folder, '00000000-0000-0000-0000-000000000000'::uuid), lower(name))
  where deleted_at is null;

create trigger document_folders_sign before insert or update on app.document_folders
  for each row execute function app.sign();
create trigger document_folders_changed after insert or update or delete on app.document_folders
  for each row execute function app.note_change();

alter table app.document_folders enable row level security;
create policy document_folders_read on app.document_folders for select to kanban_app using (app.can_read(project_id));
create policy document_folders_add on app.document_folders for insert to kanban_app
  with check (tenant_id = app.tid() and app.can_write(project_id));
create policy document_folders_change on app.document_folders for update to kanban_app
  using (app.can_write(project_id)) with check (tenant_id = app.tid() and app.can_write(project_id));
create policy document_folders_remove on app.document_folders for delete to kanban_app using (app.can_write(project_id));
grant select, insert, update, delete on app.document_folders to kanban_app;
