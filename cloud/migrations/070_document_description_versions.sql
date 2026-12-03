-- A document's description is in its versions (MI-151, the owner's word, 2026-11-27): a version holds it
-- with the name, text and folder, so a change of the description alone is a version too, and a version
-- brought back or a change undone brings it back. Versions from before this hold none: bringing one
-- back leaves the description as it is. The memory's changes (app.memory_part) still weigh the name and
-- text alone: a description is not what the memory says.

create or replace function app.document_revision() returns trigger
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  old_state jsonb;
  old_in boolean := false;
  new_state jsonb := jsonb_build_object('name', new.name, 'description', new.description, 'body', new.body, 'folder', new.folder, 'summaryOf', new.summary_of,
                                        'deleted', new.deleted_at is not null);
  new_in boolean := new.deleted_at is null and app.is_memory_folder(new.project_id, new.folder);
  who text := coalesce(nullif(app.via(), ''), 'owner');
  s jsonb := app.signature();
  undoing bigint := nullif(current_setting('app.undoing', true), '')::bigint;
  previous app.document_revisions;
begin
  if tg_op = 'UPDATE' then
    old_state := jsonb_build_object('name', old.name, 'description', old.description, 'body', old.body, 'folder', old.folder, 'summaryOf', old.summary_of,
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
