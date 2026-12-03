-- A project's documents (the page's Files): Markdown, kept as written. Not the vault's files:
-- these are the project's notes, plans and guides, readable by everyone who sees the project.
create table app.documents (
  tenant_id uuid not null,
  project_id uuid not null,
  id uuid not null,
  name text not null check (char_length(name) between 1 and 120),
  body text not null default '',
  created text not null,
  updated text not null,
  deleted_at timestamptz,
  primary key (project_id, id),
  foreign key (tenant_id, project_id) references app.projects (tenant_id, id) on delete cascade
);
-- One name once in a project, whatever its case; a deleted document gives its name up.
create unique index documents_name on app.documents (project_id, lower(name)) where deleted_at is null;

create trigger documents_changed after insert or update or delete on app.documents
  for each row execute function app.note_change();

alter table app.documents enable row level security;
create policy documents_read on app.documents for select to kanban_app using (app.can_read(project_id));
create policy documents_add on app.documents for insert to kanban_app
  with check (tenant_id = app.tid() and app.can_write(project_id));
create policy documents_change on app.documents for update to kanban_app
  using (app.can_write(project_id)) with check (tenant_id = app.tid() and app.can_write(project_id));
grant select, insert, update on app.documents to kanban_app;
