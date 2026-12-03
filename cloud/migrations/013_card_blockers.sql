-- What a card waits on: other cards of its project, to be done first. An agent does not take a
-- card while one of them is not done (the store refuses its claim, and its move to doing or
-- done through MCP); the page moves it all the same. A blocker deleted from the page no longer
-- holds it, and is back with its card.
create table app.card_blockers (
  tenant_id uuid not null,
  project_id uuid not null,
  -- The card that waits, and the card it waits on.
  card integer not null,
  blocker integer not null check (blocker <> card),
  added_by uuid,
  via text not null check (via in ('page', 'mcp', 'cli')),
  at timestamptz not null default now(),
  signature jsonb check (octet_length(signature::text) <= 8000),
  primary key (project_id, card, blocker),
  foreign key (tenant_id, project_id) references app.projects (tenant_id, id) on delete cascade,
  foreign key (project_id, card) references app.cards (project_id, number) on delete cascade,
  foreign key (project_id, blocker) references app.cards (project_id, number) on delete cascade
);
create index card_blockers_blocker on app.card_blockers (project_id, blocker);

-- No card waits, through others, on itself. KB422: the API answers 409 blocker_cycle.
create function app.card_blockers_no_cycle() returns trigger language plpgsql as $$
begin
  -- One change of a project's blockers at a time, so that two cannot close a cycle together.
  perform pg_advisory_xact_lock(hashtext('card_blockers:' || new.project_id::text));
  if exists (
    with recursive chain(number) as (
      select b.blocker from app.card_blockers b where b.project_id = new.project_id and b.card = new.blocker
      union
      select b.blocker from app.card_blockers b join chain on b.card = chain.number where b.project_id = new.project_id
    )
    select 1 from chain where number = new.card
  ) then
    raise exception 'that card waits on this one already' using errcode = 'KB422';
  end if;
  return new;
end
$$;

create trigger card_blockers_no_cycle before insert on app.card_blockers
  for each row execute function app.card_blockers_no_cycle();
create trigger card_blockers_sign before insert on app.card_blockers
  for each row execute function app.sign();
create trigger card_blockers_changed after insert or delete on app.card_blockers
  for each row execute function app.note_change();

alter table app.card_blockers enable row level security;
create policy card_blockers_read on app.card_blockers for select to kanban_app using (app.can_read(project_id));
create policy card_blockers_add on app.card_blockers for insert to kanban_app
  with check (tenant_id = app.tid() and added_by = app.uid() and via = app.via() and app.can_write(project_id));
create policy card_blockers_remove on app.card_blockers for delete to kanban_app using (app.can_write(project_id));
grant select, insert, delete on app.card_blockers to kanban_app;
