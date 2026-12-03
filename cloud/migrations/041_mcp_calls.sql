-- The calls of MCP's tools on a project (MI-25): which tool, who made it (the account and the
-- credential it came through), when, and the harness, model and session of the agent when the call
-- names one; never its arguments, never its text. Insights (cloud/insights.mjs) read from it
-- whether the session that took a card read the memory first. The MCP server writes a row as the
-- user after each call that named a project (cloud/mcp.mjs); the daily job keeps a year of them
-- (cloud/accounts.mjs, pruneCalls). No change of the board: pages that follow it hear nothing.
create table app.mcp_calls (
  id bigserial primary key,
  tenant_id uuid not null,
  project_id uuid not null,
  tool text not null check (char_length(tool) between 1 and 40),
  user_id uuid not null,
  credential jsonb check (credential is null or octet_length(credential::text) <= 2000),
  harness text not null default '' check (char_length(harness) <= 40),
  model text not null default '' check (char_length(model) <= 80),
  session text not null default '' check (char_length(session) <= 80),
  at timestamptz not null default now(),
  foreign key (tenant_id, project_id) references app.projects (tenant_id, id) on delete cascade
);
create index mcp_calls_project on app.mcp_calls (project_id, at);
create index mcp_calls_at on app.mcp_calls (at);

alter table app.mcp_calls enable row level security;
create policy mcp_calls_read on app.mcp_calls for select to mem_island_app using (app.can_read(project_id));
-- A call is written by whoever made it, on a project they read.
create policy mcp_calls_add on app.mcp_calls for insert to mem_island_app
  with check (tenant_id = app.tid() and user_id = app.uid() and app.can_read(project_id));
grant select, insert on app.mcp_calls to mem_island_app;
grant usage on sequence app.mcp_calls_id_seq to mem_island_app;
