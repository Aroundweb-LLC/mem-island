-- A decision's gist (MI-149, ADR-28): the rule the decision states, in one sentence, which the
-- memory's index of decisions gives beside its key and title. It is written when the decision is
-- proposed (MCP's propose_adr requires it) and the owner sees it when accepting. Once the
-- decision is decided it changes as its text does: by the project's owner, on the page. An
-- accepted decision with no gist (those from before this) is in the index by its title alone,
-- until its gist is written (MI-150).

alter table app.adrs add column gist text not null default '' check (char_length(gist) <= 300);

create function app.adrs_gist_guard() returns trigger language plpgsql as $$
begin
  if current_user <> 'kanban_app' then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.status <> 'proposed' and new.gist is distinct from old.gist
     and not app.decides(new.project_id) then
    raise exception 'the gist of a decided ADR is changed by its owner, on the page' using errcode = '42501';
  end if;
  return new;
end
$$;

create trigger adrs_gist_guard before update on app.adrs
  for each row execute function app.adrs_gist_guard();

-- A version is saved when the gist changes too; the version holds the whole row, gist with it.
create or replace function app.adr_revision() returns trigger
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if tg_op = 'UPDATE' and (new.title, new.status, new.body, new.no_cards, new.supersedes, new.reason, new.in_memory, new.gist, new.deleted_at)
     is not distinct from (old.title, old.status, old.body, old.no_cards, old.supersedes, old.reason, old.in_memory, old.gist, old.deleted_at) then
    return null;
  end if;
  insert into app.adr_revisions (tenant_id, project_id, number, actor, via, adr)
  values (new.tenant_id, new.project_id, new.number, app.uid(), coalesce(nullif(app.via(), ''), 'owner'),
          to_jsonb(new) - 'tenant_id' - 'project_id' - 'advice');
  return null;
end
$$;
