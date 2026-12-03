-- The operator's console (ADR-3, MI-33): every workspace, account and subscription, never their
-- content. The admin's endpoints run as a role of their own, mem_island_operator (cloud/db.mjs,
-- asOperator), no longer as the owner: what it reads and changes is a grant here, on the accounts'
-- tables and on counts, and it has none on the board's content (projects, cards, documents, ADRs,
-- reviews, playbooks, the memory, vaults). Postgres keeps it so.
do $$
begin
  if not exists (select from pg_roles where rolname = 'mem_island_operator') then
    create role mem_island_operator nologin nobypassrls;
  end if;
end
$$;
grant mem_island_operator to current_user;
grant usage on schema app to mem_island_operator;

-- Accounts: let one in or disable it (status), and its one trial (trialed_at).
grant select, update (status, trialed_at) on app.users to mem_island_operator;
create policy users_operator on app.users to mem_island_operator using (true) with check (true);
-- Workspaces: make one, give or take comp, and their members.
grant select, insert, update (name, plan, status, trial_ends_at) on app.tenants to mem_island_operator;
create policy tenants_operator on app.tenants to mem_island_operator using (true) with check (true);
grant select, insert, update (role, status) on app.tenant_members to mem_island_operator;
create policy tenant_members_operator on app.tenant_members to mem_island_operator using (true) with check (true);
-- Invitations into a workspace; a project's are its owners' business.
grant select, insert, update (role), delete on app.invitations to mem_island_operator;
create policy invitations_operator on app.invitations to mem_island_operator
  using (project_id is null) with check (project_id is null);
-- The sign-up switch, the plans, and the AI use (MI-29).
grant select, update on app.service to mem_island_operator;
create policy service_operator on app.service to mem_island_operator using (true) with check (true);
grant select on app.plans to mem_island_operator;
grant select on app.ai_use to mem_island_operator;
create policy ai_use_operator on app.ai_use for select to mem_island_operator using (true);

-- A workspace's figures, counts alone: its projects and active members, and when it was last at
-- work (a member seen on the page, or an agent's MCP call). The view runs as its owner, so the
-- operator reads the counts without a grant on what they count.
create view app.workspace_figures as
  select t.id as tenant_id,
    (select count(*)::int from app.projects p where p.tenant_id = t.id) as projects,
    (select count(*)::int from app.tenant_members m where m.tenant_id = t.id and m.status = 'active') as members,
    greatest(
      (select max(u.seen_at) from app.tenant_members m join app.users u on u.id = m.user_id where m.tenant_id = t.id),
      (select max(c.at) from app.mcp_calls c where c.tenant_id = t.id)
    ) as last_active
  from app.tenants t;
grant select on app.workspace_figures to mem_island_operator;
