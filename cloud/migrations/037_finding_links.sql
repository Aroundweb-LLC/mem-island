-- Reviews locked (MI-22): no agent reads another review's findings, before its own review or
-- after; it records its own. Mem-Island then links a new finding to an earlier one of the project
-- that is the same problem, as Jev judges it (cloud/links.mjs), so that the owner sees where
-- reviews found the same thing on their own. `review`/`finding` is the earlier finding; `by_review`
-- /`by_finding` the later one that is the same, and `model` the model that found it again, with
-- Jev's probability (`score`). A model's word that it found a finding too (021_finding_opinions.sql,
-- `found_too`) becomes a link of its own: the model, with no finding, since its review left it out.
-- A link is not a triage (008_reviews.sql keeps that the owner's); only the owner, on the page,
-- takes one away.

create table app.finding_links (
  id bigserial primary key,
  tenant_id uuid not null,
  project_id uuid not null,
  review integer not null,
  finding integer not null,
  by_review integer,
  by_finding integer,
  model text not null check (char_length(model) between 1 and 80),
  score real check (score is null or (score >= 0 and score <= 1)),
  via text not null check (via in ('jev', 'opinion')),
  at timestamptz not null default now(),
  foreign key (tenant_id, project_id) references app.projects (tenant_id, id) on delete cascade,
  foreign key (project_id, review, finding) references app.review_findings (project_id, review, number) on delete cascade,
  foreign key (project_id, by_review, by_finding) references app.review_findings (project_id, review, number) on delete cascade,
  check ((via = 'jev') = (by_review is not null and by_finding is not null and score is not null)),
  check (by_review is null or by_review > review)
);
create unique index finding_links_jev on app.finding_links (project_id, by_review, by_finding) where via = 'jev';
create unique index finding_links_opinion on app.finding_links (project_id, review, finding, lower(model)) where via = 'opinion';
create index finding_links_finding on app.finding_links (project_id, review, finding);

-- When a review was linked (its findings weighed against the earlier ones), whatever came of it:
-- null while it was not, so that the page offers to link it (again).
alter table app.reviews add column linked_at timestamptz;

-- Whether a project links the same findings, and how sure Jev must be: { "on": true,
-- "threshold": 0.85 }; what it does not name is the default (off, 0.85: core/board.mjs,
-- REVIEW_LINKS). Off unless its owners turn it on, since the findings' text goes to Jev's provider.
alter table app.projects add column review_links jsonb not null default '{}'::jsonb
  constraint projects_review_links_object check (jsonb_typeof(review_links) = 'object');

-- The opinions models left so far: a found-too is a link; a plain agree or disagree stays on the
-- page as history, read only, and none comes any more.
insert into app.finding_links (tenant_id, project_id, review, finding, model, via, at)
  select o.tenant_id, o.project_id, o.review, o.finding, o.model, 'opinion', o.at
  from app.finding_opinions o where o.verdict = 'agree' and o.found_too and o.dismissed_at is null
  on conflict do nothing;
drop policy finding_opinions_add on app.finding_opinions;
revoke insert on app.finding_opinions from mem_island_app;

alter table app.finding_links enable row level security;
create policy finding_links_read on app.finding_links for select to mem_island_app using (app.can_read(project_id));
-- Mem-Island writes them as the user whose review it links, Jev's alone.
create policy finding_links_add on app.finding_links for insert to mem_island_app
  with check (tenant_id = app.tid() and app.can_write(project_id) and via = 'jev');
-- Only the owner, on the page, takes one away.
create policy finding_links_remove on app.finding_links for delete to mem_island_app using (app.decides(project_id));
grant select, insert, delete on app.finding_links to mem_island_app;
grant usage on sequence app.finding_links_id_seq to mem_island_app;

-- A review does not change once recorded, but for its deletion (the owner's) and when it was linked.
create or replace function app.reviews_guard() returns trigger language plpgsql as $$
begin
  if current_user <> 'mem_island_app' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.deleted_at is not null or new.linked_at is not null then
      raise exception 'a review starts as it is' using errcode = '42501';
    end if;
    new.created := now();
    return new;
  end if;
  if (to_jsonb(new) - 'deleted_at' - 'linked_at') is distinct from (to_jsonb(old) - 'deleted_at' - 'linked_at') then
    raise exception 'a review does not change once recorded' using errcode = '42501';
  end if;
  if new.deleted_at is distinct from old.deleted_at and not app.decides(new.project_id) then
    raise exception 'only the project owner deletes a review, on the page' using errcode = '42501';
  end if;
  return new;
end
$$;
