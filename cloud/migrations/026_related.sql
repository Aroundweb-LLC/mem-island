-- Related: an agent asks for everything on a project's board about a subject (the related tool),
-- and Jev judges which of its ADRs, cards, findings, documents and playbooks are (cloud/related.mjs).
-- Their text goes to Jev's provider, so a project's owners turn it on: { "on": true,
-- "threshold": 0.6 }; what it does not name is the default (off, 0.5: core/board.mjs, RELATED).
-- Only its owners change it, as the rest of the project.
alter table app.projects add column related jsonb not null default '{}'::jsonb
  constraint projects_related_object check (jsonb_typeof(related) = 'object');
