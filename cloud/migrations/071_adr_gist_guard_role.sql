-- The guard of a decided ADR's gist (066_adr_gist.sql, MI-149) named the app's role by its old name,
-- kanban_app, which 027_mem_island.sql had renamed mem_island_app: so it let every change through,
-- and only the API kept an agent from a decided gist. It names the role as it is now.

create or replace function app.adrs_gist_guard() returns trigger language plpgsql as $$
begin
  if current_user <> 'mem_island_app' then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.status <> 'proposed' and new.gist is distinct from old.gist
     and not app.decides(new.project_id) then
    raise exception 'the gist of a decided ADR is changed by its owner, on the page' using errcode = '42501';
  end if;
  return new;
end
$$;
