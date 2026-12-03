-- A card's versions kept by Postgres (ADR-1, MI-15), as a document's, an ADR's and a playbook's
-- are: every change of a card, whichever way it comes (the page, MCP, an import, SQL), is a
-- revision of the whole card, written here and signed (011_signatures.sql). Until now the
-- application wrote them (cloud/store.mjs), so a change made another way was not kept.

-- A card as its revisions keep it: the shape cloud/store.mjs wrote, and whether it is deleted.
create function app.card_state(c app.cards) returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object(
    'title', c.title, 'status', c.status, 'tag', c.tag, 'group', c.card_group, 'order', c.ord,
    'created', c.created, 'started', c.started, 'updated', c.updated, 'done', c.done, 'due', c.due,
    'repeat', c.repeat, 'criteria', c.criteria, 'body', c.body,
    'follows', case when c.follows is null then '' else (select p.prefix from app.projects p where p.id = c.project_id) || '-' || c.follows end,
    'deleted', c.deleted_at is not null)
$$;

create function app.card_revision() returns trigger
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  state jsonb := app.card_state(new);
begin
  -- Saved as it was (its `updated` aside): no version.
  if tg_op = 'UPDATE' and app.card_state(old) - 'updated' = state - 'updated' then
    return null;
  end if;
  insert into app.card_revisions (tenant_id, project_id, number, actor, via, card)
  values (new.tenant_id, new.project_id, new.number, app.uid(), coalesce(nullif(app.via(), ''), 'owner'), state);
  return null;
end
$$;

create trigger cards_revision after insert or update on app.cards
  for each row execute function app.card_revision();

-- The application writes them no more.
drop policy card_revisions_add on app.card_revisions;
revoke insert on app.card_revisions from mem_island_app;
