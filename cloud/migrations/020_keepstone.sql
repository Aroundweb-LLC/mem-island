-- The board is Keepstone since 2026-10-30: the first tenant, made with the old default name
-- (cloud/function.mjs, TENANT_NAME), takes the new one. A tenant named otherwise keeps its name.
update app.tenants set name = 'Keepstone' where name = 'Kanban';
