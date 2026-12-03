-- Whom a card in Waiting waits on (ADR-4's first step, MI-72): one member of its project, or
-- none. People set it on the page as they move a card to Waiting, agents through MCP; the
-- Dashboard's queue and the notifications give the card to that member alone, and to every
-- member who may write when none is named.
--
-- It holds only while the card is in Waiting: a card that leaves Waiting forgets it. It names a
-- member of the project, or nobody: anyone else is refused (KB416, the API's not_a_member). A
-- member who leaves the project later stays named, and the readers treat the card as waiting on
-- nobody (cloud/store.mjs joins app.project_members).

alter table app.cards add column waiting_on uuid references app.users on delete set null;

create function app.cards_waiting_on() returns trigger
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if new.status is distinct from 'waiting' then
    new.waiting_on := null;
  elsif new.waiting_on is not null
    and (tg_op = 'INSERT' or new.waiting_on is distinct from old.waiting_on)
    and not exists (select 1 from app.project_members m where m.project_id = new.project_id and m.user_id = new.waiting_on) then
    raise exception 'that person is not a member of the project' using errcode = 'KB416';
  end if;
  return new;
end
$$;

-- Beside app.card_blockers_no_cycle (013_card_blockers.sql), the other rule of whom a card waits on.
create trigger cards_waiting_on before insert or update of status, waiting_on on app.cards
  for each row execute function app.cards_waiting_on();

-- Its versions keep it, as they keep the card's other fields: by the member's address, and only
-- when it names one, so that the versions of before stay as they were (061_card_scope.sql).
create or replace function app.card_state(c app.cards) returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object(
    'title', c.title, 'status', c.status, 'tag', c.tag, 'group', c.card_group, 'order', c.ord,
    'created', c.created, 'started', c.started, 'updated', c.updated, 'done', c.done, 'due', c.due,
    'repeat', c.repeat, 'criteria', c.criteria, 'body', c.body,
    'follows', case when c.follows is null then '' else (select p.prefix from app.projects p where p.id = c.project_id) || '-' || c.follows end,
    'entities', coalesce((select jsonb_agg(x.entity order by x.entity) from app.card_entities x where x.project_id = c.project_id and x.card = c.number), '[]'::jsonb),
    'deleted', c.deleted_at is not null)
  || case when cardinality(c.scope) > 0 then jsonb_build_object('scope', to_jsonb(c.scope)) else '{}'::jsonb end
  || case when c.waiting_on is not null then jsonb_build_object('waitingOn', (select u.email from app.users u where u.id = c.waiting_on)) else '{}'::jsonb end
$$;
