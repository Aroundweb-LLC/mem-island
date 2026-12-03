-- Other models' word on a review's findings. When several harnesses review the same code, each
-- after its own review weighs the findings the others left untriaged: it agrees (it found the
-- same in its own review, `found_too`, or checked it and it holds) or disagrees and says why,
-- instead of raising the finding again. The owner triages with them in sight: a finding that two
-- models found on their own is most likely real. A model has one word on each finding, and a
-- newer one replaces it; the model that made a review does not second its own findings, and a
-- triaged finding is no longer weighed. Nobody but an agent's own signature writes who said it.

create table app.finding_opinions (
  tenant_id uuid not null,
  project_id uuid not null,
  review integer not null,
  finding integer not null,
  harness text not null check (char_length(harness) between 1 and 40),
  model text not null check (char_length(model) between 1 and 80),
  verdict text not null check (verdict in ('agree', 'disagree')),
  -- It found the same in its own review, before it read this one.
  found_too boolean not null default false,
  reason text not null default '' check (char_length(reason) <= 2000),
  created_by uuid,
  via text not null check (via in ('page', 'mcp', 'cli')),
  at timestamptz not null default now(),
  signature jsonb check (octet_length(signature::text) <= 8000),
  foreign key (tenant_id, project_id) references app.projects (tenant_id, id) on delete cascade,
  foreign key (project_id, review, finding) references app.review_findings (project_id, review, number) on delete cascade,
  check (verdict <> 'disagree' or btrim(reason) <> ''),
  check (verdict = 'agree' or not found_too)
);
create unique index finding_opinions_model on app.finding_opinions (project_id, review, finding, lower(model));

-- A finding is weighed while it waits for its triage, and by another model than its review's.
-- KB411: the API answers 409 finding_triaged; KB412: 409 same_model.
create function app.finding_opinions_guard() returns trigger language plpgsql as $$
declare
  state text;
  reviewer text;
begin
  if current_user <> 'kanban_app' then
    return new;
  end if;
  select f.state, r.model into state, reviewer
  from app.review_findings f join app.reviews r on r.project_id = f.project_id and r.number = f.review and r.deleted_at is null
  where f.project_id = new.project_id and f.review = new.review and f.number = new.finding;
  if state is null then
    raise exception 'no such finding' using errcode = '42501';
  end if;
  if state <> 'untriaged' then
    raise exception 'a finding is weighed before its triage' using errcode = 'KB411';
  end if;
  if lower(reviewer) = lower(new.model) then
    raise exception 'a model does not second its own review' using errcode = 'KB412';
  end if;
  new.at := now();
  return new;
end
$$;

create trigger finding_opinions_guard before insert or update on app.finding_opinions
  for each row execute function app.finding_opinions_guard();
create trigger finding_opinions_sign before insert or update on app.finding_opinions
  for each row execute function app.sign();
create trigger finding_opinions_changed after insert or update or delete on app.finding_opinions
  for each row execute function app.note_change();

alter table app.finding_opinions enable row level security;
create policy finding_opinions_read on app.finding_opinions for select to kanban_app using (app.can_read(project_id));
create policy finding_opinions_add on app.finding_opinions for insert to kanban_app
  with check (tenant_id = app.tid() and created_by = app.uid() and via = app.via() and app.can_write(project_id));
create policy finding_opinions_change on app.finding_opinions for update to kanban_app
  using (app.can_write(project_id)) with check (tenant_id = app.tid() and created_by = app.uid() and via = app.via() and app.can_write(project_id));
grant select, insert, update on app.finding_opinions to kanban_app;
