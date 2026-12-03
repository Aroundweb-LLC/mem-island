-- What changed in a project's memory (the documents of its folder Memory, MEMORY_FOLDER), and who
-- changed it: so that its people see what agents, and others, wrote into it since they last
-- looked, and undo a change. A change comes in when a document of Memory is written, renamed,
-- deleted or restored, or moves into or out of the folder; each keeps the document as it was
-- (`was`, null for a new one) and as it became, whole, and whether each was in the memory. One
-- author's changes to a document one after another within half an hour are one change, as the
-- page saves while a person writes: the same account, through the same channel, and for an agent
-- the same session. A folder renamed into or out of Memory is not a change of its documents.

create table app.memory_changes (
  id bigserial primary key,
  tenant_id uuid not null,
  project_id uuid not null,
  document uuid not null,
  first_at timestamptz not null default now(),
  at timestamptz not null default now(),
  actor uuid,
  via text not null,
  -- The document: { name, body, folder, summaryOf, deleted }.
  was jsonb,
  was_in boolean not null default false,
  became jsonb not null,
  became_in boolean not null default false,
  -- The change this one undid, on the page (cloud/store.mjs, undoMemoryChange).
  undoes bigint references app.memory_changes (id) on delete set null,
  signature jsonb check (octet_length(signature::text) <= 8000),
  foreign key (tenant_id, project_id) references app.projects (tenant_id, id) on delete cascade,
  foreign key (project_id, document) references app.documents (project_id, id) on delete cascade
);
create index memory_changes_project on app.memory_changes (project_id, at desc);
create index memory_changes_document on app.memory_changes (project_id, document, id desc);
create index memory_changes_undoes on app.memory_changes (undoes) where undoes is not null;

-- Up to when each person has looked at a project's memory changes (the Memory page's Changes).
create table app.memory_seen (
  tenant_id uuid not null,
  project_id uuid not null,
  user_id uuid not null references app.users on delete cascade,
  at timestamptz not null,
  primary key (project_id, user_id),
  foreign key (tenant_id, project_id) references app.projects (tenant_id, id) on delete cascade
);

-- Whether a folder of the project is its Memory.
create function app.is_memory_folder(p uuid, f uuid) returns boolean
language sql stable security definer set search_path = app, pg_temp as $$
  select f is not null and exists (select 1 from app.document_folders d where d.project_id = p and d.id = f and lower(d.name) = 'memory')
$$;

-- What a document gives the memory: its name and text while it is in it, else nothing.
create function app.memory_part(state jsonb, in_memory boolean) returns jsonb language sql immutable as $$
  select case when in_memory then jsonb_build_object('name', state ->> 'name', 'body', state ->> 'body') end
$$;

create function app.memory_change() returns trigger
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  old_state jsonb;
  old_in boolean := false;
  new_state jsonb := jsonb_build_object('name', new.name, 'body', new.body, 'folder', new.folder, 'summaryOf', new.summary_of,
                                        'deleted', new.deleted_at is not null);
  new_in boolean := new.deleted_at is null and app.is_memory_folder(new.project_id, new.folder);
  who text := coalesce(nullif(app.via(), ''), 'owner');
  s jsonb := app.signature();
  undoing bigint := nullif(current_setting('app.undoing', true), '')::bigint;
  previous app.memory_changes;
begin
  if tg_op = 'UPDATE' then
    old_state := jsonb_build_object('name', old.name, 'body', old.body, 'folder', old.folder, 'summaryOf', old.summary_of,
                                    'deleted', old.deleted_at is not null);
    old_in := old.deleted_at is null and app.is_memory_folder(old.project_id, old.folder);
  end if;
  if app.memory_part(old_state, old_in) is not distinct from app.memory_part(new_state, new_in) then
    return null;
  end if;
  -- The same author going on with it: one change, from how it was before their first.
  if undoing is null then
    select * into previous from app.memory_changes m where m.project_id = new.project_id and m.document = new.id order by m.id desc limit 1;
    if found and previous.undoes is null and previous.actor is not distinct from app.uid() and previous.via = who
       and coalesce(previous.signature #>> '{agent,session}', '') = coalesce(s #>> '{agent,session}', '')
       and previous.at > now() - interval '30 minutes' then
      if app.memory_part(previous.was, previous.was_in) is not distinct from app.memory_part(new_state, new_in) then
        -- Back as it was: no change at all.
        delete from app.memory_changes m where m.id = previous.id;
      else
        update app.memory_changes m set became = new_state, became_in = new_in, at = now(), signature = s where m.id = previous.id;
      end if;
      return null;
    end if;
  end if;
  insert into app.memory_changes (tenant_id, project_id, document, actor, via, was, was_in, became, became_in, undoes, signature)
  values (new.tenant_id, new.project_id, new.id, app.uid(), who, old_state, old_in, new_state, new_in, undoing, s);
  return null;
end
$$;

create trigger documents_memory after insert or update on app.documents
  for each row execute function app.memory_change();

alter table app.memory_changes enable row level security;
alter table app.memory_seen enable row level security;
create policy memory_changes_read on app.memory_changes for select to mem_island_app using (app.can_read(project_id));
create policy memory_seen_own on app.memory_seen for all to mem_island_app
  using (user_id = app.uid() and app.can_read(project_id)) with check (tenant_id = app.tid() and user_id = app.uid() and app.can_read(project_id));
grant select on app.memory_changes to mem_island_app;
grant select, insert, update on app.memory_seen to mem_island_app;
grant execute on function app.is_memory_folder(uuid, uuid), app.memory_part(jsonb, boolean) to mem_island_app;
