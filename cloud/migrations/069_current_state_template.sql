-- The text a new project's Current state starts with says what it is now (ADR-28, MI-153): the present only,
-- its lines naming a card or a decision, what is done taken out. The same text as CURRENT_STATE in
-- core/board.mjs, which the page's Create Current state writes. Projects made before keep theirs.

create or replace function app.current_state_template() returns text language sql immutable as $$
  select E'The present, and nothing else: what is in progress, what comes next, and what waits on whom. Every session reads it first. Each line names a card or a decision (`MI-12: what it is now`); when it is done, take the line out: its card, its commits and the release notes keep it.\n\n## Now\n\n## Next\n\n## Waiting on\n'
$$;
