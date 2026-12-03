-- A project's Playbooks become its Skills (ADR-9, MI-112). A skill is what a playbook was, the steps
-- its owner keeps for a job, and what an agent sees of it always is its `description`: when to take
-- it, which an agent now does on its own when its work fits. So the one text on the board that is
-- instructions stays the owner's: only the owner writes a skill, on the page (app.skills_guard,
-- as before), and what agents write are proposals (app.skill_proposals), a new skill or a new
-- version of one, which only the owner accepts or rejects, on the page. Accepted, a proposal is
-- written to the skill by the owner's own transaction, so it is a version of the skill like any
-- other. A skill may carry documents of its project's Files (`files`, their ids in order), which
-- an agent reads when it needs them.
--
-- The tables, their versions and the accounts' templates are renamed, nothing dropped; the part
-- `playbooks` of what a project keeps from agents (agent_access) is `skills` now, as it was set.

alter table app.playbooks rename to skills;
alter table app.playbook_revisions rename to skill_revisions;
alter table app.skill_revisions rename column playbook to skill;
alter table app.playbook_templates rename to skill_templates;

alter index app.playbooks_pkey rename to skills_pkey;
alter index app.playbooks_name rename to skills_name;
alter index app.playbooks_extends rename to skills_extends;
alter index app.playbook_revisions_pkey rename to skill_revisions_pkey;
alter index app.playbook_revisions_playbook rename to skill_revisions_skill;
alter index app.playbook_templates_pkey rename to skill_templates_pkey;
alter index app.playbook_templates_name rename to skill_templates_name;
alter sequence app.playbook_revisions_id_seq rename to skill_revisions_id_seq;

alter trigger playbooks_guard on app.skills rename to skills_guard;
alter trigger playbooks_sign on app.skills rename to skills_sign;
alter trigger playbooks_revision on app.skills rename to skills_revision;
alter trigger playbooks_changed on app.skills rename to skills_changed;
alter trigger playbook_revisions_sign on app.skill_revisions rename to skill_revisions_sign;
alter trigger playbook_templates_guard on app.skill_templates rename to skill_templates_guard;
alter trigger playbook_templates_sign on app.skill_templates rename to skill_templates_sign;

alter policy playbooks_read on app.skills rename to skills_read;
alter policy playbooks_add on app.skills rename to skills_add;
alter policy playbooks_change on app.skills rename to skills_change;
alter policy playbook_revisions_read on app.skill_revisions rename to skill_revisions_read;
alter policy playbook_templates_own on app.skill_templates rename to skill_templates_own;

alter function app.playbooks_guard() rename to skills_guard;
alter function app.playbook_revision() rename to skill_revision;
alter function app.playbook_templates_guard() rename to skill_templates_guard;

-- A skill's documents: ids of its project's documents, in the order the owner gives them.
alter table app.skills add column files uuid[] not null default '{}'
  constraint skills_files_count check (cardinality(files) <= 20);

-- Only the project's owner, on the page, writes a skill; its documents are documents of its project.
create or replace function app.skills_guard() returns trigger language plpgsql as $$
begin
  if current_user <> 'mem_island_app' then
    return new;
  end if;
  if not app.decides(new.project_id) then
    raise exception 'only the project owner writes a skill, on the page' using errcode = '42501';
  end if;
  if tg_op = 'INSERT' then
    new.created := now();
    new.deleted_at := null;
  elsif old.deleted_at is not null and new.deleted_at is not null then
    raise exception 'a deleted skill does not change' using errcode = '42501';
  end if;
  if exists (select 1 from unnest(new.files) f(id)
             where not exists (select 1 from app.documents d where d.project_id = new.project_id and d.id = f.id)) then
    raise exception 'a skill carries documents of its own project' using errcode = '23503';
  end if;
  new.updated := now();
  return new;
end
$$;

-- A version is saved at each change, its documents with it.
create or replace function app.skill_revision() returns trigger
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if tg_op = 'UPDATE' and (new.name, new.description, new.extends, new.body, new.enabled, new.files, new.deleted_at)
     is not distinct from (old.name, old.description, old.extends, old.body, old.enabled, old.files, old.deleted_at) then
    return null;
  end if;
  insert into app.skill_revisions (tenant_id, project_id, skill, actor, via, version)
  values (new.tenant_id, new.project_id, new.id, app.uid(), coalesce(nullif(app.via(), ''), 'owner'),
          jsonb_build_object('name', new.name, 'description', new.description, 'extends', new.extends, 'body', new.body,
                             'enabled', new.enabled, 'files', to_jsonb(new.files), 'deleted', new.deleted_at is not null));
  return null;
end
$$;

create or replace function app.skill_templates_guard() returns trigger language plpgsql as $$
begin
  if current_user <> 'mem_island_app' then
    return coalesce(new, old);
  end if;
  if app.via() <> 'page' then
    raise exception 'an account writes its skill templates on the page' using errcode = '42501';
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

-- What agents (and people who may write) propose: a new skill (`skill` null) or a new version of
-- one, whole. It waits until the owner accepts it, which writes it to the skill in the same
-- transaction, or rejects it, with a reason; its text never changes, and it is never deleted
-- (it goes with its project, and with its skill).
create table app.skill_proposals (
  tenant_id uuid not null,
  project_id uuid not null,
  id uuid not null default gen_random_uuid(),
  skill uuid,
  name text not null check (name ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  description text not null default '' check (char_length(description) <= 200),
  extends text not null default '' check (extends in ('', 'review', 'card', 'wrap_up', 'release_notes')),
  body text not null default '' check (octet_length(body) <= 200000),
  files uuid[] not null default '{}' check (cardinality(files) <= 20),
  -- Why, in a line or a few: what the proposer says of it.
  note text not null default '' check (char_length(note) <= 2000),
  -- The skill's `updated` the proposal was written against; null for a new one.
  base timestamptz,
  status text not null default 'proposed' check (status in ('proposed', 'accepted', 'rejected')),
  reason text not null default '' check (char_length(reason) <= 2000),
  proposed_by uuid,
  via text not null,
  created timestamptz not null default now(),
  decided_by uuid,
  decided timestamptz,
  signature jsonb check (octet_length(signature::text) <= 8000),
  decided_signature jsonb check (octet_length(decided_signature::text) <= 8000),
  primary key (project_id, id),
  foreign key (tenant_id, project_id) references app.projects (tenant_id, id) on delete cascade,
  foreign key (project_id, skill) references app.skills (project_id, id) on delete cascade
);
create index skill_proposals_waiting on app.skill_proposals (project_id, created) where status = 'proposed';
create index skill_proposals_skill on app.skill_proposals (project_id, skill, created);

-- Anyone who may write proposes; a proposal is born waiting, and only the owner, on the page,
-- decides it, once. Its text stays as it was proposed.
create function app.skill_proposals_guard() returns trigger language plpgsql as $$
begin
  if current_user <> 'mem_island_app' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if not app.can_write(new.project_id) then
      raise exception 'only who may write proposes a skill' using errcode = '42501';
    end if;
    if new.skill is not null and not exists (select 1 from app.skills s where s.project_id = new.project_id and s.id = new.skill and s.deleted_at is null) then
      raise exception 'no such skill' using errcode = '23503';
    end if;
    if exists (select 1 from unnest(new.files) f(id)
               where not exists (select 1 from app.documents d where d.project_id = new.project_id and d.id = f.id and d.deleted_at is null)) then
      raise exception 'a skill carries documents of its own project' using errcode = '23503';
    end if;
    new.status := 'proposed';
    new.reason := '';
    new.proposed_by := app.uid();
    new.via := coalesce(nullif(app.via(), ''), 'owner');
    new.created := now();
    new.decided_by := null;
    new.decided := null;
    new.decided_signature := null;
    return new;
  end if;
  if old.status <> 'proposed' then
    raise exception 'a decided proposal does not change' using errcode = '42501';
  end if;
  if not app.decides(new.project_id) then
    raise exception 'only the project owner decides a proposed skill, on the page' using errcode = '42501';
  end if;
  if (new.tenant_id, new.project_id, new.id, new.skill, new.name, new.description, new.extends, new.body, new.files, new.note,
      new.base, new.proposed_by, new.via, new.created, new.signature)
     is distinct from (old.tenant_id, old.project_id, old.id, old.skill, old.name, old.description, old.extends, old.body, old.files, old.note,
      old.base, old.proposed_by, old.via, old.created, old.signature) then
    raise exception 'a proposal is decided, not changed' using errcode = '42501';
  end if;
  if new.status not in ('accepted', 'rejected') then
    raise exception 'a proposal is accepted or rejected' using errcode = '23514';
  end if;
  new.decided_by := app.uid();
  new.decided := now();
  new.decided_signature := app.signature();
  return new;
end
$$;

create trigger skill_proposals_guard before insert or update on app.skill_proposals
  for each row execute function app.skill_proposals_guard();
-- The proposer's signature, at once; the decision's is the guard's.
create trigger skill_proposals_sign before insert on app.skill_proposals
  for each row execute function app.sign();
create trigger skill_proposals_changed after insert or update or delete on app.skill_proposals
  for each row execute function app.note_change();

alter table app.skill_proposals enable row level security;
create policy skill_proposals_read on app.skill_proposals for select to mem_island_app using (app.can_read(project_id));
create policy skill_proposals_add on app.skill_proposals for insert to mem_island_app
  with check (tenant_id = app.tid() and app.can_write(project_id));
create policy skill_proposals_decide on app.skill_proposals for update to mem_island_app
  using (app.can_read(project_id)) with check (tenant_id = app.tid() and app.decides(project_id));
grant select, insert, update on app.skill_proposals to mem_island_app;

-- What a project keeps from agents: the part playbooks is skills, as it was set.
update app.projects
   set agent_access = (agent_access - 'playbooks') || jsonb_build_object('skills', agent_access -> 'playbooks')
 where agent_access ? 'playbooks';
