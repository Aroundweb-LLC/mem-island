-- The first hour (MI-46): a project's Get started checklist on its Dashboard ticks itself from what
-- the board knows (an MCP call, init or a linked repository, Current state written, a card an agent
-- took) and goes once they are done; its owners may close it before. Here, whether they did:
-- { "closed": <when>, "by": <who> }, or {} while it shows.
alter table app.projects add column get_started jsonb not null default '{}'::jsonb
  constraint projects_get_started_object check (jsonb_typeof(get_started) = 'object');
