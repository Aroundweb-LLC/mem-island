-- The board is Mem-Island since 2026-11-02, and the API's role takes its name: mem_island_app.
-- The functions of app that test current_user for the role are made again with the new name,
-- their text as Postgres keeps it with only the role's name changed; then the role is renamed.
-- Its grants and policies follow it, as Postgres keeps them by the role's id. The first tenant,
-- made with the old default name (cloud/function.mjs, TENANT_NAME), takes the new one; a tenant
-- named otherwise keeps its name.
do $$
declare
  f record;
begin
  for f in
    select p.oid
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'app' and p.prokind = 'f' and pg_get_functiondef(p.oid) like '%''kanban_app''%'
  loop
    execute replace(pg_get_functiondef(f.oid), '''kanban_app''', '''mem_island_app''');
  end loop;
end $$;

alter role kanban_app rename to mem_island_app;

update app.tenants set name = 'Mem-Island' where name = 'Keepstone';
