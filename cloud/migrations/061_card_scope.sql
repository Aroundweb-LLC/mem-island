-- What a card touches in its repository (MI-110): up to 30 paths or globs, which people and agents
-- set on it, so that taking a card warns of a live one that touches the same (`overlapsOf` in
-- core/board.mjs). Its versions keep it, as they keep the card's other fields: the same
-- app.card_state as 055_entity_refs.sql, with the scope when it has one.

alter table app.cards
  add column scope text[] not null default '{}' check (cardinality(scope) <= 30);

create or replace function app.card_state(c app.cards) returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object(
    'title', c.title, 'status', c.status, 'tag', c.tag, 'group', c.card_group, 'order', c.ord,
    'created', c.created, 'started', c.started, 'updated', c.updated, 'done', c.done, 'due', c.due,
    'repeat', c.repeat, 'criteria', c.criteria, 'body', c.body,
    'follows', case when c.follows is null then '' else (select p.prefix from app.projects p where p.id = c.project_id) || '-' || c.follows end,
    'entities', coalesce((select jsonb_agg(x.entity order by x.entity) from app.card_entities x where x.project_id = c.project_id and x.card = c.number), '[]'::jsonb),
    'deleted', c.deleted_at is not null)
  || case when cardinality(c.scope) > 0 then jsonb_build_object('scope', to_jsonb(c.scope)) else '{}'::jsonb end
$$;
