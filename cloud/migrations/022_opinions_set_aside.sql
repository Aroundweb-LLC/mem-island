-- The owner may say that a model's word on a finding is not about it: most often a "found it
-- too" that matched another problem. The word is set aside, on the page, and kept, so that the
-- model does not give it again on that finding (KB413: the API answers 409 opinion_dismissed) and
-- records the problem as a finding of its own review instead. Only the project's owner, on the
-- page, sets a word aside or takes that back, and doing so changes nothing else of it; the word
-- keeps its model's signature.

alter table app.finding_opinions add column dismissed_at timestamptz, add column dismissed_by uuid;

create or replace function app.finding_opinions_guard() returns trigger language plpgsql as $$
declare
  state text;
  reviewer text;
begin
  if current_user <> 'kanban_app' then
    return new;
  end if;
  -- The owner's word on it: set aside, or taken back.
  if tg_op = 'UPDATE' and (new.dismissed_at, new.dismissed_by) is distinct from (old.dismissed_at, old.dismissed_by) then
    if not app.decides(new.project_id) then
      raise exception 'only the project owner sets a word aside, on the page' using errcode = '42501';
    end if;
    if (to_jsonb(new) - 'dismissed_at' - 'dismissed_by') is distinct from (to_jsonb(old) - 'dismissed_at' - 'dismissed_by') then
      raise exception 'setting a word aside changes nothing else of it' using errcode = '42501';
    end if;
    new.dismissed_at := case when new.dismissed_at is null then null else now() end;
    new.dismissed_by := case when new.dismissed_at is null then null else app.uid() end;
    return new;
  end if;
  if tg_op = 'INSERT' and (new.dismissed_at is not null or new.dismissed_by is not null) then
    raise exception 'a word starts as its model gives it' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and old.dismissed_at is not null then
    raise exception 'the owner set this word aside' using errcode = 'KB413';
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

-- The signature is the model's word's: setting it aside does not sign it again.
drop trigger finding_opinions_sign on app.finding_opinions;
create trigger finding_opinions_sign before insert or update of harness, model, verdict, found_too, reason on app.finding_opinions
  for each row execute function app.sign();

-- The owner, on the page, changes a word that another account's agent gave.
drop policy finding_opinions_change on app.finding_opinions;
create policy finding_opinions_change on app.finding_opinions for update to kanban_app
  using (app.can_write(project_id))
  with check (tenant_id = app.tid() and app.can_write(project_id) and (app.decides(project_id) or (created_by = app.uid() and via = app.via())));
