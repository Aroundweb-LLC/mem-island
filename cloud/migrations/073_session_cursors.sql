-- What changed while an agent works (ADR-29, MI-155): for each session of an account on a project
-- (its `agent.session`), the moment up to which the board has told it what changed. A response of
-- MCP's (MI-156) tells what concerns the session since then, and moves it on to the last change it
-- told. Kept a year, as the session's calls are (app.mcp_calls). Not board content: not signed.
create table app.session_cursors (
  tenant_id uuid not null,
  project_id uuid not null,
  user_id uuid not null references app.users on delete cascade,
  session text not null check (char_length(session) between 1 and 80),
  told_at timestamptz not null default now(),
  updated timestamptz not null default now(),
  primary key (project_id, user_id, session),
  foreign key (tenant_id, project_id) references app.projects (tenant_id, id) on delete cascade
);

-- Each account its own cursors, on the projects it reads.
alter table app.session_cursors enable row level security;
create policy session_cursors_own on app.session_cursors for all to mem_island_app
  using (user_id = app.uid() and app.can_read(project_id))
  with check (tenant_id = app.tid() and user_id = app.uid() and app.can_read(project_id));
grant select, insert, update on app.session_cursors to mem_island_app;
