-- A project's architectural decisions (ADRs), numbered as its cards are (ADR-3), each linked
-- to the cards that carry it out. Whether one is accepted or rejected is the project owner's
-- call, made on the page: an agent proposes and advises, and the triggers here refuse it
-- anything more, whatever the API above them does.

-- Where the request came from, as the API set it from the kind of token and the endpoint:
-- page (a signed-in browser), mcp (an agent) or cli (a kb_ token on the API).
create function app.via() returns text language sql stable as $$
  select coalesce(current_setting('app.via', true), '')
$$;

-- The project's owner, on the page: who may decide.
create function app.decides(p uuid) returns boolean language sql stable as $$
  select app.via() = 'page' and app.is_owner(p)
$$;

alter table app.projects add column next_adr_number integer not null default 1;

create table app.adrs (
  tenant_id uuid not null,
  project_id uuid not null,
  number integer not null check (number > 0),
  title text not null check (char_length(title) between 1 and 200),
  status text not null default 'proposed' check (status in ('proposed', 'accepted', 'rejected', 'superseded')),
  body text not null default '' check (octet_length(body) <= 1000000),
  -- The owner's word that it needs no cards: once accepted, it is carried out as it is.
  no_cards boolean not null default false,
  -- The ADR this one takes the place of, once accepted.
  supersedes integer,
  -- Why the owner rejected it.
  reason text not null default '' check (char_length(reason) <= 2000),
  -- An agent's advice to the owner, until the owner decides: { action, reason, by, at }.
  advice jsonb,
  created_by uuid,
  via text not null check (via in ('page', 'mcp', 'cli')),
  created text not null,
  updated text not null,
  decided_by uuid,
  decided_at timestamptz,
  deleted_at timestamptz,
  primary key (project_id, number),
  foreign key (tenant_id, project_id) references app.projects (tenant_id, id) on delete cascade,
  foreign key (project_id, supersedes) references app.adrs (project_id, number)
);

-- The cards that carry an ADR out; a card may carry out several.
create table app.adr_cards (
  tenant_id uuid not null,
  project_id uuid not null,
  adr integer not null,
  card integer not null,
  linked_by uuid,
  at timestamptz not null default now(),
  primary key (project_id, adr, card),
  foreign key (tenant_id, project_id) references app.projects (tenant_id, id) on delete cascade,
  foreign key (project_id, adr) references app.adrs (project_id, number) on delete cascade,
  foreign key (project_id, card) references app.cards (project_id, number) on delete cascade
);
create index adr_cards_card on app.adr_cards (project_id, card);

-- Every version of an ADR, written by the trigger below: nobody writes this table directly.
create table app.adr_revisions (
  id bigint generated always as identity primary key,
  tenant_id uuid not null,
  project_id uuid not null,
  number integer not null,
  actor uuid,
  via text not null,
  at timestamptz not null default now(),
  adr jsonb not null,
  foreign key (tenant_id, project_id) references app.projects (tenant_id, id) on delete cascade
);
create index adr_revisions_adr on app.adr_revisions (project_id, number, id);

-- The next ADR number of a project, for someone who may write in it.
create function app.next_adr_number(p uuid) returns integer
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  n integer;
begin
  if not app.can_write(p) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update app.projects set next_adr_number = next_adr_number + 1 where id = p returning next_adr_number - 1 into n;
  return n;
end
$$;

-- What the API's role may not do to an ADR, whatever it is asked. The database's owner (imports,
-- backups) is not held by it, as row-level security does not hold it.
create function app.adrs_guard() returns trigger language plpgsql as $$
begin
  if current_user <> 'kanban_app' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.status <> 'proposed' or new.no_cards or new.reason <> '' or new.decided_by is not null or new.deleted_at is not null then
      raise exception 'an ADR starts as proposed' using errcode = '42501';
    end if;
    return new;
  end if;
  if new.number <> old.number or new.project_id <> old.project_id or new.created_by is distinct from old.created_by
     or new.via <> old.via or new.created <> old.created then
    raise exception 'an ADR keeps its number and origin' using errcode = '42501';
  end if;
  -- The decision: the owner's, on the page, and stamped here with who and when.
  if (new.status, new.no_cards, new.reason) is distinct from (old.status, old.no_cards, old.reason) then
    if not app.decides(new.project_id) then
      raise exception 'only the project owner decides, on the page' using errcode = '42501';
    end if;
    if new.status <> old.status and (old.status, new.status) not in (
      ('proposed', 'accepted'), ('proposed', 'rejected'), ('rejected', 'proposed'), ('accepted', 'superseded')
    ) then
      raise exception 'an ADR goes from % to % only by a new one', old.status, new.status using errcode = '42501';
    end if;
    if new.status = 'rejected' and btrim(new.reason) = '' then
      raise exception 'a rejection says why' using errcode = '23514';
    end if;
    if new.status <> old.status then
      new.decided_by := app.uid();
      new.decided_at := now();
    end if;
  elsif (new.decided_by, new.decided_at) is distinct from (old.decided_by, old.decided_at) then
    raise exception 'only a decision stamps who decided' using errcode = '42501';
  end if;
  -- Once decided, its text changes only by the owner, on the page.
  if old.status <> 'proposed' and (new.title, new.body, new.supersedes) is distinct from (old.title, old.body, old.supersedes)
     and not app.decides(new.project_id) then
    raise exception 'a decided ADR is changed by its owner, on the page' using errcode = '42501';
  end if;
  if new.deleted_at is distinct from old.deleted_at and old.status <> 'proposed' then
    raise exception 'only a proposed ADR is deleted' using errcode = '42501';
  end if;
  return new;
end
$$;

-- Taking a card off an ADR that is decided could make it look carried out with the work
-- undone: only the owner, on the page.
create function app.adr_cards_guard() returns trigger language plpgsql as $$
begin
  if current_user <> 'kanban_app' then
    return old;
  end if;
  if exists (select 1 from app.adrs a where a.project_id = old.project_id and a.number = old.adr and a.status <> 'proposed')
     and not app.decides(old.project_id) then
    raise exception 'only the project owner takes a card off a decided ADR, on the page' using errcode = '42501';
  end if;
  return old;
end
$$;

create function app.adr_revision() returns trigger
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if tg_op = 'UPDATE' and (new.title, new.status, new.body, new.no_cards, new.supersedes, new.reason, new.deleted_at)
     is not distinct from (old.title, old.status, old.body, old.no_cards, old.supersedes, old.reason, old.deleted_at) then
    return null;
  end if;
  insert into app.adr_revisions (tenant_id, project_id, number, actor, via, adr)
  values (new.tenant_id, new.project_id, new.number, app.uid(), coalesce(nullif(app.via(), ''), 'owner'),
          to_jsonb(new) - 'tenant_id' - 'project_id' - 'advice');
  return null;
end
$$;

create trigger adrs_guard before insert or update on app.adrs
  for each row execute function app.adrs_guard();
create trigger adr_cards_guard before delete on app.adr_cards
  for each row execute function app.adr_cards_guard();
create trigger adrs_revision after insert or update on app.adrs
  for each row execute function app.adr_revision();
create trigger adrs_changed after insert or update or delete on app.adrs
  for each row execute function app.note_change();
create trigger adr_cards_changed after insert or update or delete on app.adr_cards
  for each row execute function app.note_change();

alter table app.adrs enable row level security;
alter table app.adr_cards enable row level security;
alter table app.adr_revisions enable row level security;
create policy adrs_read on app.adrs for select to kanban_app using (app.can_read(project_id));
create policy adrs_add on app.adrs for insert to kanban_app
  with check (tenant_id = app.tid() and created_by = app.uid() and app.can_write(project_id));
create policy adrs_change on app.adrs for update to kanban_app
  using (app.can_write(project_id)) with check (tenant_id = app.tid() and app.can_write(project_id));
create policy adr_cards_read on app.adr_cards for select to kanban_app using (app.can_read(project_id));
create policy adr_cards_add on app.adr_cards for insert to kanban_app
  with check (tenant_id = app.tid() and linked_by = app.uid() and app.can_write(project_id));
create policy adr_cards_remove on app.adr_cards for delete to kanban_app using (app.can_write(project_id));
create policy adr_revisions_read on app.adr_revisions for select to kanban_app using (app.can_read(project_id));
grant select, insert, update on app.adrs to kanban_app;
grant select, insert, delete on app.adr_cards to kanban_app;
grant select on app.adr_revisions to kanban_app;
grant execute on function app.via(), app.decides(uuid), app.next_adr_number(uuid) to kanban_app;
