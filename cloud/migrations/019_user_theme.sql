-- The page's colours an account chose (core/board.mjs, THEMES: ocean, forest, grape, sunset);
-- '' is the default, ocean. Light or dark is the browser's own, beside it.
alter table app.users add column theme text not null default '' check (char_length(theme) <= 20);
