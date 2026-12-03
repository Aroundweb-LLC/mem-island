-- A project's code reviews, numbered on their own (CR-7): what was reviewed (cards, a pull
-- request or a branch, at a commit), by which harness and model, and each finding on its own.
-- The project's owner triages every finding, on the page: into a card, or rejected with a
-- reason. An agent records a review and may suggest its triage; the triggers here refuse it the
-- triage itself, and any change to a review once it is recorded. A card that was reviewed does
-- not go to Done while its review has findings not triaged yet.

alter table app.projects add column next_review_number integer not null default 1;

create table app.reviews (
  tenant_id uuid not null,
  project_id uuid not null,
  number integer not null check (number > 0),
  title text not null check (char_length(title) between 1 and 200),
  summary text not null default '' check (octet_length(summary) <= 100000),
  repo text not null default '' check (repo = '' or repo ~ '^[a-z0-9_.-]{1,100}/[a-z0-9_.-]{1,100}$'),
  pr integer check (pr > 0),
  branch text not null default '' check (char_length(branch) <= 200),
  -- The commit reviewed: the findings are about the code as it was then.
  commit_sha text not null check (commit_sha ~ '^[0-9a-f]{7,40}$'),
  -- Who reviewed it, as the agent says: MCP does not tell a tool which client calls it.
  harness text not null check (char_length(harness) between 1 and 40),
  model text not null check (char_length(model) between 1 and 80),
  created_by uuid,
  via text not null check (via in ('page', 'mcp', 'cli')),
  created timestamptz not null default now(),
  deleted_at timestamptz,
  primary key (project_id, number),
  foreign key (tenant_id, project_id) references app.projects (tenant_id, id) on delete cascade
);

-- The cards a review looked at.
create table app.review_cards (
  tenant_id uuid not null,
  project_id uuid not null,
  review integer not null,
  card integer not null,
  primary key (project_id, review, card),
  foreign key (tenant_id, project_id) references app.projects (tenant_id, id) on delete cascade,
  foreign key (project_id, review) references app.reviews (project_id, number) on delete cascade,
  foreign key (project_id, card) references app.cards (project_id, number) on delete cascade
);
create index review_cards_card on app.review_cards (project_id, card);

create table app.review_findings (
  tenant_id uuid not null,
  project_id uuid not null,
  review integer not null,
  number integer not null check (number > 0),
  severity text not null check (severity in ('critical', 'high', 'medium', 'low')),
  category text not null default '' check (char_length(category) <= 40),
  file text not null default '' check (char_length(file) <= 300),
  line integer check (line > 0),
  end_line integer check (end_line >= line),
  title text not null check (char_length(title) between 1 and 300),
  body text not null default '' check (octet_length(body) <= 20000),
  -- Which input breaks the code, and how: needed for a critical or high one.
  scenario text not null default '' check (octet_length(scenario) <= 5000),
  -- The owner's triage: a card it goes into, or the reason it is rejected.
  state text not null default 'untriaged' check (state in ('untriaged', 'accepted', 'rejected')),
  reason text not null default '' check (char_length(reason) <= 2000),
  card integer,
  triaged_by uuid,
  triaged_at timestamptz,
  -- An agent's suggestion, until the owner triages it: { action, card, title, reason, group, by, via, at }.
  advice jsonb,
  primary key (project_id, review, number),
  foreign key (tenant_id, project_id) references app.projects (tenant_id, id) on delete cascade,
  foreign key (project_id, review) references app.reviews (project_id, number) on delete cascade,
  foreign key (project_id, card) references app.cards (project_id, number),
  check ((state = 'accepted') = (card is not null)),
  check (state <> 'rejected' or btrim(reason) <> ''),
  check (severity not in ('critical', 'high') or btrim(scenario) <> '')
);
create index review_findings_card on app.review_findings (project_id, card) where card is not null;

-- The next review number of a project, for someone who may write in it.
create function app.next_review_number(p uuid) returns integer
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  n integer;
begin
  if not app.can_write(p) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update app.projects set next_review_number = next_review_number + 1 where id = p returning next_review_number - 1 into n;
  return n;
end
$$;

-- A review is recorded once, with its cards and findings in the same transaction; after that
-- only its owner deletes it, on the page. The database's owner (imports) is not held by it.
create function app.reviews_guard() returns trigger language plpgsql as $$
begin
  if current_user <> 'kanban_app' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.deleted_at is not null then
      raise exception 'a review starts as it is' using errcode = '42501';
    end if;
    new.created := now();
    return new;
  end if;
  if (to_jsonb(new) - 'deleted_at') is distinct from (to_jsonb(old) - 'deleted_at') then
    raise exception 'a review does not change once recorded' using errcode = '42501';
  end if;
  if new.deleted_at is distinct from old.deleted_at and not app.decides(new.project_id) then
    raise exception 'only the project owner deletes a review, on the page' using errcode = '42501';
  end if;
  return new;
end
$$;

-- A review's cards and findings go in with the review itself, in its transaction.
create function app.recorded_now(p uuid, r integer) returns boolean language sql stable as $$
  select exists (select 1 from app.reviews where project_id = p and number = r and created = now())
$$;

create function app.review_cards_guard() returns trigger language plpgsql as $$
begin
  if current_user = 'kanban_app' and not app.recorded_now(new.project_id, new.review) then
    raise exception 'a review does not change once recorded' using errcode = '42501';
  end if;
  return new;
end
$$;

-- A finding's text never changes; its triage is the owner's, on the page, and stamped here.
create function app.review_findings_guard() returns trigger language plpgsql as $$
begin
  if current_user <> 'kanban_app' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if not app.recorded_now(new.project_id, new.review) then
      raise exception 'a review does not change once recorded' using errcode = '42501';
    end if;
    if new.state <> 'untriaged' or new.card is not null or new.reason <> '' or new.triaged_by is not null then
      raise exception 'a finding starts untriaged' using errcode = '42501';
    end if;
    return new;
  end if;
  if (to_jsonb(new) - 'state' - 'card' - 'reason' - 'triaged_by' - 'triaged_at' - 'advice')
     is distinct from (to_jsonb(old) - 'state' - 'card' - 'reason' - 'triaged_by' - 'triaged_at' - 'advice') then
    raise exception 'a finding does not change once recorded' using errcode = '42501';
  end if;
  if (new.state, new.card, new.reason) is distinct from (old.state, old.card, old.reason) then
    if not app.decides(new.project_id) then
      raise exception 'only the project owner triages a finding, on the page' using errcode = '42501';
    end if;
    new.triaged_by := case when new.state = 'untriaged' then null else app.uid() end;
    new.triaged_at := case when new.state = 'untriaged' then null else now() end;
  elsif (new.triaged_by, new.triaged_at) is distinct from (old.triaged_by, old.triaged_at) then
    raise exception 'only a triage stamps who triaged' using errcode = '42501';
  end if;
  return new;
end
$$;

-- A card that was reviewed goes to Done only once every finding of its reviews is triaged.
-- KB409: the API answers 409 findings_untriaged. Everyone is held by it, the owner too.
create function app.cards_done_guard() returns trigger
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if new.status = 'done' and old.status is distinct from 'done' and new.deleted_at is null and exists (
    select 1 from app.review_cards x
    join app.reviews r on r.project_id = x.project_id and r.number = x.review and r.deleted_at is null
    join app.review_findings f on f.project_id = r.project_id and f.review = r.number and f.state = 'untriaged'
    where x.project_id = new.project_id and x.card = new.number
  ) then
    raise exception 'a review of this card has findings to triage' using errcode = 'KB409';
  end if;
  return new;
end
$$;

create trigger reviews_guard before insert or update on app.reviews
  for each row execute function app.reviews_guard();
create trigger review_cards_guard before insert on app.review_cards
  for each row execute function app.review_cards_guard();
create trigger review_findings_guard before insert or update on app.review_findings
  for each row execute function app.review_findings_guard();
create trigger cards_done_guard before update of status on app.cards
  for each row execute function app.cards_done_guard();
create trigger reviews_changed after insert or update or delete on app.reviews
  for each row execute function app.note_change();
create trigger review_cards_changed after insert or update or delete on app.review_cards
  for each row execute function app.note_change();
create trigger review_findings_changed after insert or update or delete on app.review_findings
  for each row execute function app.note_change();

alter table app.reviews enable row level security;
alter table app.review_cards enable row level security;
alter table app.review_findings enable row level security;
create policy reviews_read on app.reviews for select to kanban_app using (app.can_read(project_id));
create policy reviews_add on app.reviews for insert to kanban_app
  with check (tenant_id = app.tid() and created_by = app.uid() and app.can_write(project_id));
create policy reviews_change on app.reviews for update to kanban_app
  using (app.can_write(project_id)) with check (tenant_id = app.tid() and app.can_write(project_id));
create policy review_cards_read on app.review_cards for select to kanban_app using (app.can_read(project_id));
create policy review_cards_add on app.review_cards for insert to kanban_app
  with check (tenant_id = app.tid() and app.can_write(project_id));
create policy review_findings_read on app.review_findings for select to kanban_app using (app.can_read(project_id));
create policy review_findings_add on app.review_findings for insert to kanban_app
  with check (tenant_id = app.tid() and app.can_write(project_id));
create policy review_findings_change on app.review_findings for update to kanban_app
  using (app.can_write(project_id)) with check (tenant_id = app.tid() and app.can_write(project_id));
grant select, insert, update on app.reviews, app.review_findings to kanban_app;
grant select, insert on app.review_cards to kanban_app;
grant execute on function app.next_review_number(uuid), app.recorded_now(uuid, integer) to kanban_app;
