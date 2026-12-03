-- The Mem-Island GitHub App (ADR-2, cloud/github-app.mjs). A person links GitHub by installing
-- the App on an account and its repositories; GitHub then tells the board, for that person, which
-- installations they may use. A project's owner links a repository through one of theirs: its
-- deliveries come to the App's one webhook, and no secret is shown or kept for it. A repository
-- linked the old way (005_github.sql) keeps its own webhook until it is linked through the App.

create table app.github_installations (
  -- GitHub's id of the installation.
  id bigint primary key,
  -- The account it is installed on, and whether a user's or an organization's.
  account text not null check (account ~ '^[A-Za-z0-9-]{1,100}$'),
  account_type text not null default 'User' check (account_type in ('User', 'Organization')),
  updated_at timestamptz not null default now()
);

-- Who may use each: what GitHub said, the last time each person linked GitHub.
create table app.github_installation_users (
  installation_id bigint not null references app.github_installations (id) on delete cascade,
  user_id uuid not null references app.users (id) on delete cascade,
  primary key (installation_id, user_id)
);

alter table app.project_repos add column installation_id bigint references app.github_installations (id) on delete set null;

create function app.github_installation_mine(i bigint) returns boolean language sql stable as $$
  select exists (select 1 from app.github_installation_users where installation_id = i and user_id = app.uid())
$$;

-- The installations GitHub says the request's user may use, in place of those it said before:
-- [{ "id": 123, "account": "octocat", "type": "User" }]. The API calls it once GitHub answered.
create function app.set_github_installations(list jsonb) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  u uuid := app.uid();
begin
  if u is null or jsonb_typeof(list) <> 'array' then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  insert into app.github_installations (id, account, account_type, updated_at)
    select (x ->> 'id')::bigint, x ->> 'account', coalesce(x ->> 'type', 'User'), now() from jsonb_array_elements(list) x
    on conflict (id) do update set account = excluded.account, account_type = excluded.account_type, updated_at = now();
  delete from app.github_installation_users where user_id = u
    and installation_id not in (select (x ->> 'id')::bigint from jsonb_array_elements(list) x);
  insert into app.github_installation_users (installation_id, user_id)
    select (x ->> 'id')::bigint, u from jsonb_array_elements(list) x
    on conflict do nothing;
end
$$;

alter table app.github_installations enable row level security;
alter table app.github_installation_users enable row level security;
create policy github_installations_read on app.github_installations for select to mem_island_app
  using (app.github_installation_mine(id));
create policy github_installation_users_read on app.github_installation_users for select to mem_island_app
  using (user_id = app.uid());
grant select on app.github_installations, app.github_installation_users to mem_island_app;
grant execute on function app.github_installation_mine(bigint), app.set_github_installations(jsonb) to mem_island_app;

-- A repository goes to a project through an installation its owner may use, or the old way.
drop policy project_repos_add on app.project_repos;
create policy project_repos_add on app.project_repos for insert to mem_island_app
  with check (tenant_id = app.tid() and app.is_owner(project_id)
              and (installation_id is null or app.github_installation_mine(installation_id)));
-- One linked the old way moves to the App, and only to an installation its owner may use.
create policy project_repos_to_app on app.project_repos for update to mem_island_app
  using (app.is_owner(project_id))
  with check (app.is_owner(project_id) and installation_id is not null and app.github_installation_mine(installation_id));
grant update (installation_id) on app.project_repos to mem_island_app;
