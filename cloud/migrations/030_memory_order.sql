-- A project's memory in its owners' order and within their budget (get_project, cloud/mcp.mjs):
-- { "order": ["<a document's id>", "ADR-3"], "budget": 50000 }; what it does not name is the
-- default (by name, 100,000 characters: core/board.mjs, MEMORY). Only its owners change it, as
-- the rest of the project.
alter table app.projects add column memory jsonb not null default '{}'::jsonb
  constraint projects_memory_object check (jsonb_typeof(memory) = 'object');
