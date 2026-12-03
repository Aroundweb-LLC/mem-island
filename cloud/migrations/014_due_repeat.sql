-- A card's due day, how often it repeats, and the card it follows. Done, a repeating card makes
-- the next one in To do, once (the store): the same title, text and tag, due a repeat later,
-- following it. The order of To do stays the owners': a due day does not move a card.
alter table app.cards
  add column due text not null default '' check (due = '' or due ~ '^\d{4}-\d{2}-\d{2}$'),
  add column repeat jsonb check (repeat is null or (jsonb_typeof(repeat) = 'object'
    and (repeat ->> 'unit') in ('day', 'week', 'month')
    and jsonb_typeof(repeat -> 'every') = 'number' and (repeat ->> 'every')::int between 1 and 365)),
  add column follows integer check (follows > 0);
create index cards_follows on app.cards (project_id, follows) where follows is not null;
