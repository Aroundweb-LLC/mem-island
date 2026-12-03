-- What done means for a card: up to 30 lines to tick, [{ "text", "done", "via" }], via saying
-- who ticked one (page, mcp or cli). They are part of the card, so each tick is in its
-- versions, signed. An agent does not move a card to done while one is open (the store); the
-- page moves it all the same.
alter table app.cards
  add column criteria jsonb not null default '[]'::jsonb
    check (jsonb_typeof(criteria) = 'array' and jsonb_array_length(criteria) <= 30);
