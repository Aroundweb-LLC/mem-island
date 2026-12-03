-- A project's language (MI-21): what agents write on its board (cards, comments, documents of
-- Memory, summaries, ADRs, reviews) is written in it, so that a team's board is in one language
-- whatever harness each of its people uses. A BCP 47 tag (en, el, pt-BR); the projects made
-- before it was asked hold English, which is what their boards hold. What people write stays as
-- they wrote it, and changing it translates nothing. Only its owners change it, as the rest of
-- the project (projects_change).
alter table app.projects add column language text not null default 'en'
  constraint projects_language check (language ~ '^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8}){0,3}$');
