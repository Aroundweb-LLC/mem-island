-- How a project's release notes go, a setting of its agents: { "by": "day", "month": "YYYY-MM",
-- "day": "D MMM YYYY" }; what it does not name is the default (a release a month, named YY.MM,
-- or YY.MM.DD a day: core/board.mjs, RELEASE_NOTES). Only its owners change it, as the rest of
-- the project.
alter table app.projects add column release_notes jsonb not null default '{}'::jsonb
  constraint projects_release_notes_object check (jsonb_typeof(release_notes) = 'object');
