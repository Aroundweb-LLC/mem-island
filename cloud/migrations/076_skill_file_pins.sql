-- A skill carries its documents as they were when its owner accepted it (MI-165, CR-6 #4): a skill is
-- the one text on the board that is instructions, and its documents are anyone's to edit who
-- writes Files, so what an agent takes of one is the text the owner saw. `file_pins` holds each
-- document's name and text by its id, taken at each change of the skill by its owner on the page
-- (and at a new one's import); a document changed since is still served as it was, and the page
-- says so until the owner accepts it again.

alter table app.skills add column file_pins jsonb not null default '{}';

-- The name and text of a project's live documents, by id.
create function app.skill_pins(p uuid, files uuid[]) returns jsonb language sql stable as $$
  select coalesce(jsonb_object_agg(d.id::text, jsonb_build_object('name', d.name, 'body', d.body)), '{}'::jsonb)
  from app.documents d where d.project_id = p and d.id = any(files) and d.deleted_at is null
$$;

-- The skills there are carry their documents as they are now: what their owners last saw is not known.
update app.skills set file_pins = app.skill_pins(project_id, files) where cardinality(files) > 0;

-- Only the project's owner, on the page, writes a skill, and doing so accepts its documents as they
-- are; its documents are documents of its project. Otherwise as 062_skills.sql had it.
create or replace function app.skills_guard() returns trigger language plpgsql as $$
begin
  if current_user <> 'mem_island_app' then
    -- An import, or the owner's own scripts: the documents as they are, when they change.
    if tg_op = 'INSERT' or new.files is distinct from old.files then
      new.file_pins := app.skill_pins(new.project_id, new.files);
    end if;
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
  new.file_pins := app.skill_pins(new.project_id, new.files);
  new.updated := now();
  return new;
end
$$;

-- A version is saved at each change, its documents with it, and the documents accepted anew are a
-- change: the version names each by a digest of the text accepted.
create or replace function app.skill_revision() returns trigger
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if tg_op = 'UPDATE' and (new.name, new.description, new.extends, new.body, new.enabled, new.files, new.file_pins, new.deleted_at)
     is not distinct from (old.name, old.description, old.extends, old.body, old.enabled, old.files, old.file_pins, old.deleted_at) then
    return null;
  end if;
  insert into app.skill_revisions (tenant_id, project_id, skill, actor, via, version)
  values (new.tenant_id, new.project_id, new.id, app.uid(), coalesce(nullif(app.via(), ''), 'owner'),
          jsonb_build_object('name', new.name, 'description', new.description, 'extends', new.extends, 'body', new.body,
                             'enabled', new.enabled, 'files', to_jsonb(new.files), 'deleted', new.deleted_at is not null,
                             'pinned', (select coalesce(jsonb_object_agg(k, md5(v ->> 'body')), '{}'::jsonb) from jsonb_each(new.file_pins) as e(k, v))));
  return null;
end
$$;
