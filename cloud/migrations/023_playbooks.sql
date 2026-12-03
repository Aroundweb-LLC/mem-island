-- A project's playbooks: the steps its owner writes for a job that comes back (a review, a
-- release, adding a technology), which an agent follows when someone asks it for that job. One
-- may extend a job Keepstone gives (review, card, wrap_up, release_notes): its steps then go
-- with that job's. Unlike the rest of the board, which agents read as information, a playbook
-- is the owner's instructions, so only the project's owner writes one, on the page; an agent
-- reads them and proposes a change in a card. Each change keeps a version, signed.

create table app.playbooks (
  tenant_id uuid not null,
  project_id uuid not null,
  id uuid not null default gen_random_uuid(),
  -- Its name is also its command: /mcp__keepstone__<project>-<name>.
  name text not null check (name ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  description text not null default '' check (char_length(description) <= 200),
  extends text not null default '' check (extends in ('', 'review', 'card', 'wrap_up', 'release_notes')),
  body text not null default '' check (octet_length(body) <= 200000),
  created_by uuid,
  created timestamptz not null default now(),
  updated timestamptz not null default now(),
  deleted_at timestamptz,
  signature jsonb check (octet_length(signature::text) <= 8000),
  primary key (project_id, id),
  foreign key (tenant_id, project_id) references app.projects (tenant_id, id) on delete cascade
);
-- A name once in a project, and one playbook for each job it extends; a deleted one gives both up.
create unique index playbooks_name on app.playbooks (project_id, name) where deleted_at is null;
create unique index playbooks_extends on app.playbooks (project_id, extends) where deleted_at is null and extends <> '';

-- Every version of a playbook, as it was saved, and who saved it.
create table app.playbook_revisions (
  id bigserial primary key,
  tenant_id uuid not null,
  project_id uuid not null,
  playbook uuid not null,
  actor uuid,
  via text not null,
  at timestamptz not null default now(),
  version jsonb not null,
  signature jsonb check (octet_length(signature::text) <= 8000),
  foreign key (tenant_id, project_id) references app.projects (tenant_id, id) on delete cascade,
  foreign key (project_id, playbook) references app.playbooks (project_id, id) on delete cascade
);
create index playbook_revisions_playbook on app.playbook_revisions (project_id, playbook, id);

-- Only the project's owner, on the page, writes a playbook.
create function app.playbooks_guard() returns trigger language plpgsql as $$
begin
  if current_user <> 'kanban_app' then
    return new;
  end if;
  if not app.decides(new.project_id) then
    raise exception 'only the project owner writes a playbook, on the page' using errcode = '42501';
  end if;
  if tg_op = 'INSERT' then
    new.created := now();
    new.deleted_at := null;
  elsif old.deleted_at is not null and new.deleted_at is not null then
    raise exception 'a deleted playbook does not change' using errcode = '42501';
  end if;
  new.updated := now();
  return new;
end
$$;

create function app.playbook_revision() returns trigger
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if tg_op = 'UPDATE' and (new.name, new.description, new.extends, new.body, new.deleted_at)
     is not distinct from (old.name, old.description, old.extends, old.body, old.deleted_at) then
    return null;
  end if;
  insert into app.playbook_revisions (tenant_id, project_id, playbook, actor, via, version)
  values (new.tenant_id, new.project_id, new.id, app.uid(), coalesce(nullif(app.via(), ''), 'owner'),
          jsonb_build_object('name', new.name, 'description', new.description, 'extends', new.extends, 'body', new.body,
                             'deleted', new.deleted_at is not null));
  return null;
end
$$;

create trigger playbooks_guard before insert or update on app.playbooks
  for each row execute function app.playbooks_guard();
create trigger playbooks_sign before insert or update on app.playbooks
  for each row execute function app.sign();
create trigger playbooks_revision after insert or update on app.playbooks
  for each row execute function app.playbook_revision();
create trigger playbook_revisions_sign before insert on app.playbook_revisions
  for each row execute function app.sign();
create trigger playbooks_changed after insert or update or delete on app.playbooks
  for each row execute function app.note_change();

alter table app.playbooks enable row level security;
alter table app.playbook_revisions enable row level security;
create policy playbooks_read on app.playbooks for select to kanban_app using (app.can_read(project_id));
create policy playbooks_add on app.playbooks for insert to kanban_app
  with check (tenant_id = app.tid() and created_by = app.uid() and app.decides(project_id));
create policy playbooks_change on app.playbooks for update to kanban_app
  using (app.can_read(project_id)) with check (tenant_id = app.tid() and app.decides(project_id));
create policy playbook_revisions_read on app.playbook_revisions for select to kanban_app using (app.can_read(project_id));
grant select, insert, update on app.playbooks to kanban_app;
grant select on app.playbook_revisions to kanban_app;
