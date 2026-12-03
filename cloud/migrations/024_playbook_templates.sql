-- A playbook its owner keeps but has turned off, and the templates playbooks start from.
--
-- Off, a playbook stays on the page, and its owner writes it as before, but agents do not see
-- it: it is no prompt, list_playbooks leaves it out, the playbook tool refuses it, and it goes
-- with no job it extends. One job takes one playbook that is on, so a project may keep two
-- ways of reviewing and turn on the one it wants.
--
-- A template is a playbook kept by an account rather than a project, for its other projects:
-- the account's own, from the page alone. A project takes a copy, which is then its own (and
-- starts off); a change to the template leaves the copies as they are. Keepstone's own
-- templates are in the code (core/playbooks.mjs), not here.

alter table app.playbooks add column enabled boolean not null default true;

drop index app.playbooks_extends;
create unique index playbooks_extends on app.playbooks (project_id, extends) where deleted_at is null and enabled and extends <> '';

-- A version is saved when its being on or off changes too, and says which it was.
create or replace function app.playbook_revision() returns trigger
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if tg_op = 'UPDATE' and (new.name, new.description, new.extends, new.body, new.enabled, new.deleted_at)
     is not distinct from (old.name, old.description, old.extends, old.body, old.enabled, old.deleted_at) then
    return null;
  end if;
  insert into app.playbook_revisions (tenant_id, project_id, playbook, actor, via, version)
  values (new.tenant_id, new.project_id, new.id, app.uid(), coalesce(nullif(app.via(), ''), 'owner'),
          jsonb_build_object('name', new.name, 'description', new.description, 'extends', new.extends, 'body', new.body,
                             'enabled', new.enabled, 'deleted', new.deleted_at is not null));
  return null;
end
$$;

create table app.playbook_templates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references app.users (id) on delete cascade,
  name text not null check (name ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  description text not null default '' check (char_length(description) <= 200),
  extends text not null default '' check (extends in ('', 'review', 'card', 'wrap_up', 'release_notes')),
  body text not null default '' check (octet_length(body) <= 200000),
  created timestamptz not null default now(),
  updated timestamptz not null default now(),
  signature jsonb check (octet_length(signature::text) <= 8000)
);
create unique index playbook_templates_name on app.playbook_templates (user_id, name);

-- Only the account itself, on the page, writes its templates.
create function app.playbook_templates_guard() returns trigger language plpgsql as $$
begin
  if current_user <> 'kanban_app' then
    return coalesce(new, old);
  end if;
  if app.via() <> 'page' then
    raise exception 'an account writes its playbook templates on the page' using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  if tg_op = 'INSERT' then
    new.created := now();
  end if;
  new.updated := now();
  return new;
end
$$;

create trigger playbook_templates_guard before insert or update or delete on app.playbook_templates
  for each row execute function app.playbook_templates_guard();
create trigger playbook_templates_sign before insert or update on app.playbook_templates
  for each row execute function app.sign();

alter table app.playbook_templates enable row level security;
create policy playbook_templates_own on app.playbook_templates for all to kanban_app
  using (user_id = app.uid()) with check (user_id = app.uid());
grant select, insert, update, delete on app.playbook_templates to kanban_app;
