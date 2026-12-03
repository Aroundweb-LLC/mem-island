-- Kanban in Neon: tenants, users, projects, cards and vaults, and the row-level security that
-- shows each user only the projects they are a member of.
--
-- The API works as the role kanban_app (SET LOCAL ROLE in every transaction), with the user
-- and tenant of the request in app.user_id and app.tenant_id. The database owner bypasses
-- row-level security on Neon, so it is used only for what no single user may do: signing a
-- user in, the admin's approvals, imports and backups.

create schema if not exists app;

do $$
begin
  if not exists (select from pg_roles where rolname = 'kanban_app') then
    create role kanban_app nologin nobypassrls;
  end if;
end
$$;
grant kanban_app to current_user;
grant usage on schema app to kanban_app;

-- The user and tenant of the request, as the API set them.
create function app.uid() returns uuid language sql stable as $$
  select nullif(current_setting('app.user_id', true), '')::uuid
$$;
create function app.tid() returns uuid language sql stable as $$
  select nullif(current_setting('app.tenant_id', true), '')::uuid
$$;

create table app.tenants (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  name text not null,
  plan text not null default 'free',
  created_at timestamptz not null default now()
);

-- One row per account of Managed Better Auth (neon_auth.user), made when it first signs in.
create table app.users (
  id uuid primary key,
  email text not null,
  name text not null default '',
  is_admin boolean not null default false,
  status text not null default 'pending' check (status in ('pending', 'active', 'disabled')),
  created_at timestamptz not null default now(),
  seen_at timestamptz
);
create unique index users_email on app.users (lower(email));

create table app.tenant_members (
  tenant_id uuid not null references app.tenants on delete cascade,
  user_id uuid not null references app.users on delete cascade,
  role text not null default 'member' check (role in ('admin', 'member')),
  status text not null default 'active' check (status in ('active', 'disabled')),
  created_at timestamptz not null default now(),
  primary key (tenant_id, user_id)
);

create table app.projects (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references app.tenants on delete cascade,
  slug text not null check (slug ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  name text not null,
  prefix text not null check (prefix ~ '^[A-Z][A-Z0-9]{0,5}$'),
  description text not null default '',
  tags jsonb not null default '[]',
  columns jsonb,
  next_number integer not null default 1,
  created_at timestamptz not null default now(),
  unique (tenant_id, slug),
  unique (tenant_id, id)
);

-- A project is shared only within its tenant: the foreign keys hold the tenant too.
create table app.project_members (
  tenant_id uuid not null,
  project_id uuid not null,
  user_id uuid not null,
  role text not null check (role in ('owner', 'editor', 'viewer')),
  created_at timestamptz not null default now(),
  primary key (project_id, user_id),
  foreign key (tenant_id, project_id) references app.projects (tenant_id, id) on delete cascade,
  foreign key (tenant_id, user_id) references app.tenant_members (tenant_id, user_id) on delete cascade
);

-- Someone asked into a tenant, or into one of its projects, before they have an account
-- there. It is taken up when they sign in with that address, verified.
create table app.invitations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references app.tenants on delete cascade,
  email text not null,
  project_id uuid,
  role text not null check (role in ('admin', 'member', 'owner', 'editor', 'viewer')),
  invited_by uuid references app.users on delete set null,
  created_at timestamptz not null default now(),
  foreign key (tenant_id, project_id) references app.projects (tenant_id, id) on delete cascade
);
create unique index invitations_once on app.invitations (tenant_id, lower(email), coalesce(project_id, '00000000-0000-0000-0000-000000000000'));

-- A card is its project's prefix and number; the header fields keep the text the file had.
create table app.cards (
  tenant_id uuid not null,
  project_id uuid not null,
  number integer not null check (number > 0),
  title text not null,
  status text not null,
  tag text not null default '',
  card_group text not null default '',
  ord double precision not null default 0,
  created text not null default '',
  updated text not null default '',
  done text not null default '',
  body text not null default '',
  extra jsonb not null default '{}',
  deleted_at timestamptz,
  primary key (project_id, number),
  foreign key (tenant_id, project_id) references app.projects (tenant_id, id) on delete cascade
);

create table app.card_revisions (
  id bigint generated always as identity primary key,
  tenant_id uuid not null,
  project_id uuid not null,
  number integer not null,
  actor uuid,
  via text not null,
  at timestamptz not null default now(),
  card jsonb not null,
  foreign key (tenant_id, project_id) references app.projects (tenant_id, id) on delete cascade
);
create index card_revisions_card on app.card_revisions (project_id, number, id);

-- The vault, encrypted in the page: env.json as it was on disk, and each file on its own.
create table app.vaults (
  tenant_id uuid not null,
  project_id uuid primary key,
  env jsonb not null,
  updated text not null,
  inbox_key text,
  foreign key (tenant_id, project_id) references app.projects (tenant_id, id) on delete cascade
);

create table app.vault_blobs (
  tenant_id uuid not null,
  project_id uuid not null,
  id text not null check (id ~ '^[0-9a-f]{32}$'),
  data bytea not null,
  created_at timestamptz not null default now(),
  primary key (project_id, id),
  foreign key (tenant_id, project_id) references app.projects (tenant_id, id) on delete cascade
);

-- Files waiting to go into the vault, sealed to the project's inbox key by whoever sent them.
create table app.inbox (
  tenant_id uuid not null,
  project_id uuid not null,
  id uuid not null default gen_random_uuid(),
  name text not null,
  sealed bytea not null,
  added_by uuid,
  added_at timestamptz not null default now(),
  primary key (project_id, id),
  foreign key (tenant_id, project_id) references app.projects (tenant_id, id) on delete cascade
);

-- Every write to a project, for the pages that follow it live.
create table app.changes (
  id bigint generated always as identity primary key,
  tenant_id uuid not null,
  project_id uuid not null,
  at timestamptz not null default now()
);

-- Tokens for the command line and agents; only their SHA-256 is kept.
create table app.api_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references app.users on delete cascade,
  tenant_id uuid not null references app.tenants on delete cascade,
  name text not null,
  hash text not null unique,
  scope text not null default 'write' check (scope in ('read', 'write')),
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  expires_at timestamptz
);

-- ---------------------------------------------------------------------------
-- Who may do what. These run as the owner, so that a policy can look at the membership
-- tables without their own policies in the way.

create function app.tenant_role() returns text
language sql stable security definer set search_path = app, pg_temp as $$
  select t.role from app.tenant_members t join app.users u on u.id = t.user_id
  where t.tenant_id = app.tid() and t.user_id = app.uid() and t.status = 'active' and u.status = 'active'
$$;

create function app.project_role(p uuid) returns text
language sql stable security definer set search_path = app, pg_temp as $$
  select m.role from app.project_members m
  join app.tenant_members t on t.tenant_id = m.tenant_id and t.user_id = m.user_id and t.status = 'active'
  join app.users u on u.id = m.user_id and u.status = 'active'
  where m.project_id = p and m.user_id = app.uid() and m.tenant_id = app.tid()
$$;

create function app.can_read(p uuid) returns boolean language sql stable as $$
  select app.project_role(p) is not null
$$;
create function app.can_write(p uuid) returns boolean language sql stable as $$
  select coalesce(app.project_role(p) in ('owner', 'editor'), false)
$$;
create function app.is_owner(p uuid) returns boolean language sql stable as $$
  select coalesce(app.project_role(p) = 'owner', false)
$$;

create function app.has_members(p uuid) returns boolean
language sql stable security definer set search_path = app, pg_temp as $$
  select exists (select 1 from app.project_members where project_id = p)
$$;

create function app.shares_tenant(u uuid) returns boolean
language sql stable security definer set search_path = app, pg_temp as $$
  select exists (select 1 from app.tenant_members where tenant_id = app.tid() and user_id = u)
$$;

-- The next card number of a project, for someone who may write in it.
create function app.next_card_number(p uuid) returns integer
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  n integer;
begin
  if not app.can_write(p) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update app.projects set next_number = next_number + 1 where id = p returning next_number - 1 into n;
  return n;
end
$$;

create function app.note_change() returns trigger
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if tg_op = 'DELETE' then
    insert into app.changes (tenant_id, project_id) values (old.tenant_id, old.project_id);
  else
    insert into app.changes (tenant_id, project_id) values (new.tenant_id, new.project_id);
  end if;
  return null;
end
$$;

create function app.note_project_change() returns trigger
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  insert into app.changes (tenant_id, project_id) values (new.tenant_id, new.id);
  return null;
end
$$;

create trigger cards_changed after insert or update or delete on app.cards
  for each row execute function app.note_change();
create trigger members_changed after insert or update or delete on app.project_members
  for each row execute function app.note_change();
create trigger vaults_changed after insert or update or delete on app.vaults
  for each row execute function app.note_change();
create trigger vault_blobs_changed after insert or delete on app.vault_blobs
  for each row execute function app.note_change();
create trigger inbox_changed after insert or delete on app.inbox
  for each row execute function app.note_change();
create trigger projects_changed after insert or update on app.projects
  for each row execute function app.note_project_change();

-- ---------------------------------------------------------------------------
-- Row-level security

alter table app.tenants enable row level security;
alter table app.users enable row level security;
alter table app.tenant_members enable row level security;
alter table app.projects enable row level security;
alter table app.project_members enable row level security;
alter table app.invitations enable row level security;
alter table app.cards enable row level security;
alter table app.card_revisions enable row level security;
alter table app.vaults enable row level security;
alter table app.vault_blobs enable row level security;
alter table app.inbox enable row level security;
alter table app.changes enable row level security;
alter table app.api_tokens enable row level security;

create policy tenants_read on app.tenants for select to kanban_app
  using (id = app.tid() and app.tenant_role() is not null);

create policy users_read on app.users for select to kanban_app
  using (id = app.uid() or (app.tenant_role() is not null and app.shares_tenant(id)));

create policy tenant_members_read on app.tenant_members for select to kanban_app
  using (tenant_id = app.tid() and app.tenant_role() is not null);

create policy projects_read on app.projects for select to kanban_app
  using (tenant_id = app.tid() and app.can_read(id));
create policy projects_create on app.projects for insert to kanban_app
  with check (tenant_id = app.tid() and app.tenant_role() is not null);
create policy projects_change on app.projects for update to kanban_app
  using (app.is_owner(id)) with check (tenant_id = app.tid());

create policy project_members_read on app.project_members for select to kanban_app
  using (tenant_id = app.tid() and app.can_read(project_id));
-- The owner manages the members; whoever creates a project becomes its first owner.
create policy project_members_add on app.project_members for insert to kanban_app
  with check (
    tenant_id = app.tid()
    and (app.is_owner(project_id)
      or (user_id = app.uid() and role = 'owner' and app.tenant_role() is not null and not app.has_members(project_id)))
  );
create policy project_members_change on app.project_members for update to kanban_app
  using (app.is_owner(project_id)) with check (tenant_id = app.tid());
create policy project_members_remove on app.project_members for delete to kanban_app
  using (app.is_owner(project_id));

create policy invitations_read on app.invitations for select to kanban_app
  using (tenant_id = app.tid() and (app.tenant_role() = 'admin' or (project_id is not null and app.is_owner(project_id))));
create policy invitations_add on app.invitations for insert to kanban_app
  with check (tenant_id = app.tid() and (app.tenant_role() = 'admin' or (project_id is not null and app.is_owner(project_id))));
create policy invitations_remove on app.invitations for delete to kanban_app
  using (tenant_id = app.tid() and (app.tenant_role() = 'admin' or (project_id is not null and app.is_owner(project_id))));

create policy cards_read on app.cards for select to kanban_app using (app.can_read(project_id));
create policy cards_add on app.cards for insert to kanban_app with check (tenant_id = app.tid() and app.can_write(project_id));
create policy cards_change on app.cards for update to kanban_app
  using (app.can_write(project_id)) with check (tenant_id = app.tid() and app.can_write(project_id));

create policy card_revisions_read on app.card_revisions for select to kanban_app using (app.can_read(project_id));
create policy card_revisions_add on app.card_revisions for insert to kanban_app
  with check (tenant_id = app.tid() and app.can_write(project_id));

create policy vaults_read on app.vaults for select to kanban_app using (app.can_read(project_id));
create policy vaults_add on app.vaults for insert to kanban_app with check (tenant_id = app.tid() and app.can_write(project_id));
create policy vaults_change on app.vaults for update to kanban_app
  using (app.can_write(project_id)) with check (tenant_id = app.tid() and app.can_write(project_id));

create policy vault_blobs_read on app.vault_blobs for select to kanban_app using (app.can_read(project_id));
create policy vault_blobs_add on app.vault_blobs for insert to kanban_app
  with check (tenant_id = app.tid() and app.can_write(project_id));
create policy vault_blobs_change on app.vault_blobs for update to kanban_app
  using (app.can_write(project_id)) with check (tenant_id = app.tid() and app.can_write(project_id));
create policy vault_blobs_remove on app.vault_blobs for delete to kanban_app using (app.can_write(project_id));

create policy inbox_read on app.inbox for select to kanban_app using (app.can_read(project_id));
create policy inbox_add on app.inbox for insert to kanban_app with check (tenant_id = app.tid() and app.can_write(project_id));
create policy inbox_remove on app.inbox for delete to kanban_app using (app.can_write(project_id));

create policy changes_read on app.changes for select to kanban_app using (app.can_read(project_id));

create policy api_tokens_own on app.api_tokens for all to kanban_app
  using (user_id = app.uid()) with check (user_id = app.uid() and tenant_id = app.tid());

grant select on app.tenants, app.users, app.tenant_members, app.changes to kanban_app;
grant select, insert, update on app.projects, app.cards, app.vaults to kanban_app;
grant select, insert, update, delete on app.project_members, app.vault_blobs, app.api_tokens to kanban_app;
grant select, insert, delete on app.invitations, app.inbox to kanban_app;
grant select, insert on app.card_revisions to kanban_app;
grant execute on all functions in schema app to kanban_app;
