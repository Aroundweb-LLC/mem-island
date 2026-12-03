-- What a project's agents read through MCP: {"reviews": false} keeps its Reviews from them. The
-- page always shows every part; a part this does not name is open to agents (core/board.mjs,
-- AGENT_PARTS: tasks, decisions, reviews), so one added later is open everywhere. Only the
-- project's owners change it, as the rest of the project (projects_change).
alter table app.projects add column agent_access jsonb not null default '{}'::jsonb
  constraint projects_agent_access_object check (jsonb_typeof(agent_access) = 'object');
