-- An ADR its owner keeps always in the project's memory: a decision every piece of work keeps
-- to, such as the stack, rather than the cards that carry it out alone. While it is accepted,
-- get_project gives it in full with the documents of the folder Memory, so that every agent
-- reads it before it starts. Only the project's owner, on the page, puts one in or takes it out;
-- an agent may advise it (advise_adr).

alter table app.adrs add column in_memory boolean not null default false;

create function app.adrs_memory_guard() returns trigger language plpgsql as $$
begin
  if current_user <> 'kanban_app' then
    return new;
  end if;
  if (tg_op = 'INSERT' and new.in_memory) or (tg_op = 'UPDATE' and new.in_memory is distinct from old.in_memory) then
    if not app.decides(new.project_id) then
      raise exception 'only the project owner keeps an ADR in memory, on the page' using errcode = '42501';
    end if;
  end if;
  return new;
end
$$;

create trigger adrs_memory_guard before insert or update on app.adrs
  for each row execute function app.adrs_memory_guard();

-- A version is saved when it goes into memory or out of it too.
create or replace function app.adr_revision() returns trigger
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if tg_op = 'UPDATE' and (new.title, new.status, new.body, new.no_cards, new.supersedes, new.reason, new.in_memory, new.deleted_at)
     is not distinct from (old.title, old.status, old.body, old.no_cards, old.supersedes, old.reason, old.in_memory, old.deleted_at) then
    return null;
  end if;
  insert into app.adr_revisions (tenant_id, project_id, number, actor, via, adr)
  values (new.tenant_id, new.project_id, new.number, app.uid(), coalesce(nullif(app.via(), ''), 'owner'),
          to_jsonb(new) - 'tenant_id' - 'project_id' - 'advice');
  return null;
end
$$;
