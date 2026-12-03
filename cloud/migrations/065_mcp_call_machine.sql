-- The machine and the hooks behind an MCP call (MI-120). Mem-Island's hooks (hooks/<harness>/) put in
-- each call's `agent`, written by the harness and not the model: the machine, as a digest of a random
-- id the hooks keep in the person's home with the project (never anything read from the machine
-- itself), the name the person gave it, its OS, and the hooks' harness and version. A report, never a
-- credential: anyone can send it, so it is shown and counted, and grants nothing. Insights count the
-- sessions that ran hooks, and the Dashboard's Working now names the machine of a held card.
alter table app.mcp_calls
  add column machine text not null default '' check (char_length(machine) <= 32),
  add column machine_name text not null default '' check (char_length(machine_name) <= 40),
  add column os text not null default '' check (char_length(os) <= 20),
  add column hooks text not null default '' check (char_length(hooks) <= 80);
create index mcp_calls_session on app.mcp_calls (project_id, session, at) where session <> '';
