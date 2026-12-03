-- A project's GitHub repositories. Each sends its pushes and pull requests to the webhook
-- /api/github/<id>, signed with a secret only the project's owner was shown; the commits and
-- pull requests that name one of the project's cards (STV-12) go on that card.
create table app.project_repos (
  id uuid primary key,
  tenant_id uuid not null,
  project_id uuid not null,
  repo text not null check (repo ~ '^[a-z0-9_.-]{1,100}/[a-z0-9_.-]{1,100}$'),
  created_at timestamptz not null default now(),
  last_delivery timestamptz,
  last_event text not null default '',
  unique (project_id, repo),
  foreign key (tenant_id, project_id) references app.projects (tenant_id, id) on delete cascade
);

-- The webhooks' secrets, apart: the API's role cannot read them. The owner sets one through
-- app.set_repo_secret; the webhook checks a delivery against it as the database's owner.
create table app.repo_secrets (
  repo_id uuid primary key references app.project_repos (id) on delete cascade,
  secret text not null
);

create table app.card_links (
  tenant_id uuid not null,
  project_id uuid not null,
  number integer not null,
  repo text not null,
  kind text not null check (kind in ('commit', 'pull')),
  -- A commit's sha, a pull request's number.
  ref text not null,
  title text not null,
  url text not null,
  author text not null default '',
  branch text not null default '',
  -- A pull request's: open, closed or merged.
  state text not null default '',
  at timestamptz not null,
  primary key (project_id, number, repo, kind, ref),
  foreign key (tenant_id, project_id) references app.projects (tenant_id, id) on delete cascade
);
create index card_links_card on app.card_links (project_id, number, at desc);

create function app.set_repo_secret(r uuid, s text) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if not exists (select 1 from app.project_repos where id = r and app.is_owner(project_id)) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  insert into app.repo_secrets (repo_id, secret) values (r, s)
    on conflict (repo_id) do update set secret = excluded.secret;
end
$$;

create trigger project_repos_changed after insert or update or delete on app.project_repos
  for each row execute function app.note_change();
create trigger card_links_changed after insert or update or delete on app.card_links
  for each row execute function app.note_change();

alter table app.project_repos enable row level security;
alter table app.repo_secrets enable row level security;
alter table app.card_links enable row level security;
create policy project_repos_read on app.project_repos for select to kanban_app using (app.can_read(project_id));
create policy project_repos_add on app.project_repos for insert to kanban_app
  with check (tenant_id = app.tid() and app.is_owner(project_id));
create policy project_repos_remove on app.project_repos for delete to kanban_app using (app.is_owner(project_id));
create policy card_links_read on app.card_links for select to kanban_app using (app.can_read(project_id));
grant select, insert, delete on app.project_repos to kanban_app;
grant select on app.card_links to kanban_app;
grant execute on function app.set_repo_secret(uuid, text) to kanban_app;
