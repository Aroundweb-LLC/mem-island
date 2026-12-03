-- Versions of every document, kept by Postgres (ADR-1, MI-14): one history for the project's
-- documents, of which the memory's changes (029_memory_changes.sql) are the part about Memory. Each
-- change of a document's name, text, folder, source (summary_of) or deletion is a revision: the
-- document as it was (`was`, null for a new one) and as it became, whole, with whether each was in
-- the memory, who made it, through what, and its signature. One author's changes to a document
-- one after another within half an hour are one revision, as the page saves while a person
-- writes: the same account, through the same channel, and for an agent the same session; but a
-- move into or out of the memory, or a deletion or its restore, starts one of its own, so that
-- its undo does that alone and the document as it was before stays a version to bring back. Every
-- way in is caught: the page, MCP, an import, SQL. The Memory page's Changes are the revisions
-- that changed what the memory holds (app.memory_part), and its Undo undoes one of them.

alter table app.memory_changes rename to document_revisions;
alter sequence app.memory_changes_id_seq rename to document_revisions_id_seq;
alter index app.memory_changes_pkey rename to document_revisions_pkey;
alter index app.memory_changes_project rename to document_revisions_project;
alter index app.memory_changes_document rename to document_revisions_document;
alter index app.memory_changes_undoes rename to document_revisions_undoes;
alter policy memory_changes_read on app.document_revisions rename to document_revisions_read;

drop trigger documents_memory on app.documents;
drop function app.memory_change();

-- Whether a revision changed what the memory holds: the Memory page's Changes.
create function app.memory_changed(was jsonb, was_in boolean, became jsonb, became_in boolean) returns boolean language sql immutable as $$
  select app.memory_part(was, was_in) is distinct from app.memory_part(became, became_in)
$$;

create function app.document_revision() returns trigger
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
  previous app.document_revisions;
begin
  if tg_op = 'UPDATE' then
    old_state := jsonb_build_object('name', old.name, 'body', old.body, 'folder', old.folder, 'summaryOf', old.summary_of,
                                    'deleted', old.deleted_at is not null);
    old_in := old.deleted_at is null and app.is_memory_folder(old.project_id, old.folder);
    if old_state = new_state then
      return null;
    end if;
  end if;
  -- The same author going on with it: one revision, from how it was before their first.
  if undoing is null then
    select * into previous from app.document_revisions r where r.project_id = new.project_id and r.document = new.id order by r.id desc limit 1;
    if found and previous.undoes is null and previous.actor is not distinct from app.uid() and previous.via = who
       and coalesce(previous.signature #>> '{agent,session}', '') = coalesce(s #>> '{agent,session}', '')
       and previous.at > now() - interval '30 minutes' and previous.became_in = new_in
       and previous.became -> 'deleted' = new_state -> 'deleted' then
      if previous.was = new_state then
        -- Back as it was: no change at all.
        delete from app.document_revisions r where r.id = previous.id;
      else
        update app.document_revisions r set became = new_state, became_in = new_in, at = now(), signature = s where r.id = previous.id;
      end if;
      return null;
    end if;
  end if;
  insert into app.document_revisions (tenant_id, project_id, document, actor, via, was, was_in, became, became_in, undoes, signature)
  values (new.tenant_id, new.project_id, new.id, app.uid(), who, old_state, old_in, new_state, new_in, undoing, s);
  return null;
end
$$;

create trigger documents_revision after insert or update on app.documents
  for each row execute function app.document_revision();

grant execute on function app.memory_changed(jsonb, boolean, jsonb, boolean) to mem_island_app;
