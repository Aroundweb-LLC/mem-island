-- Workspaces on plans (ADR-3, MI-28). A tenant is a Workspace to customers, on one of three plans:
-- personal (up to 3 projects and 3 people, one admin, who alone makes projects), team (a price a
-- member, no limit) and comp (free, the operator's gift: the workspaces there are today). Its
-- status: trialing (a new workspace's 15 days, with Team's limits), active, or read_only (a trial
-- ended without a plan, or a subscription Stripe gave up on): read only, never locked.
--
-- The plans' numbers are PLANS in core/board.mjs, which the Function copies into app.plans when it
-- starts (cloud/plans.mjs), so that they change with a deploy; Postgres keeps them, whoever writes:
-- the page, MCP or the command line.

-- `plan` was 'free', read by nothing: the workspaces there are today go to comp.
alter table app.tenants alter column plan drop default;
update app.tenants set plan = 'comp';
alter table app.tenants
  alter column plan set default 'comp',
  add constraint tenants_plan check (plan in ('personal', 'team', 'comp')),
  add column status text not null default 'active' check (status in ('trialing', 'active', 'read_only')),
  add column trial_ends_at timestamptz;

-- A plan's limits, null for none: projects, active members (people), admins, and whether only an
-- admin makes a project.
create table app.plans (
  id text primary key check (id in ('personal', 'team', 'comp')),
  projects int check (projects > 0),
  people int check (people > 0),
  admins int check (admins > 0),
  admin_makes_projects boolean not null default false
);
insert into app.plans (id, projects, people, admins, admin_makes_projects) values
  ('personal', 3, 3, 1, true),
  ('team', null, null, null, false),
  ('comp', null, null, null, false);
grant select on app.plans to mem_island_app;

-- The first limit of `plan` a workspace is over, or null when it fits.
create function app.plan_over(t uuid, plan text) returns text
language sql stable security definer set search_path = app, pg_temp as $$
  select case
    when l.projects is not null and (select count(*) from app.projects where tenant_id = t) > l.projects then 'projects'
    when l.people is not null and (select count(*) from app.tenant_members where tenant_id = t and status = 'active') > l.people then 'people'
    when l.admins is not null and (select count(*) from app.tenant_members where tenant_id = t and status = 'active' and role = 'admin') > l.admins then 'admins'
  end
  from app.plans l where l.id = plan
$$;

-- Refused with KB402, which the API answers as plan_limit: the limit in DETAIL, its number in HINT.
create function app.plan_refuse(over text, plan text) returns void
language plpgsql stable security definer set search_path = app, pg_temp as $$
declare
  most int;
begin
  select case over when 'projects' then projects when 'people' then people when 'admins' then admins end into most
  from app.plans where id = plan;
  raise exception 'The workspace''s plan (%) allows no more %: Team lifts the limit.', plan, over
    using errcode = 'KB402', detail = over, hint = coalesce(most::text, '');
end
$$;

-- A new project or member, or a member made admin or active again, within the workspace's plan.
-- The workspace's row is locked first, so that two at once cannot both take the last place.
create function app.plan_guard() returns trigger
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  p text;
  over text;
begin
  select plan into p from app.tenants where id = new.tenant_id for update;
  -- On Personal only the admin makes a project; the owner's own work (an import) names no user.
  if tg_table_name = 'projects' and app.uid() is not null
     and (select admin_makes_projects from app.plans where id = p)
     and not exists (select 1 from app.tenant_members where tenant_id = new.tenant_id and user_id = app.uid() and role = 'admin' and status = 'active') then
    perform app.plan_refuse('admin_makes_projects', p);
  end if;
  over := app.plan_over(new.tenant_id, p);
  if over is not null then
    perform app.plan_refuse(over, p);
  end if;
  return new;
end
$$;
create trigger projects_plan after insert on app.projects
  for each row execute function app.plan_guard();
create trigger tenant_members_plan after insert or update of role, status on app.tenant_members
  for each row execute function app.plan_guard();

-- A workspace moves to a plan only when it fits it (to Personal: its projects, people and admins).
create function app.tenants_plan_guard() returns trigger
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  over text;
begin
  if new.plan is distinct from old.plan then
    over := app.plan_over(new.id, new.plan);
    if over is not null then
      perform app.plan_refuse(over, new.plan);
    end if;
  end if;
  return new;
end
$$;
create trigger tenants_plan before update of plan on app.tenants
  for each row execute function app.tenants_plan_guard();

-- Whether the request's workspace is read only: cloud/db.mjs makes each transaction of its members
-- read only then (transaction_read_only), as it does a read-only token's. Reads and the export work.
create function app.workspace_read_only() returns boolean
language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce((select status = 'read_only' from app.tenants where id = app.tid()), false)
$$;
