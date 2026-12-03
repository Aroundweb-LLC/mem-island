-- When a card's work reached the repository's default branch (MI-166): a commit pushed to it, or a
-- pull request merged. Set once, the first time GitHub says so, and never cleared; a card that is
-- not done and that nobody holds then shows on the Dashboard as merged, and the session that holds
-- it is told (cloud/changes.mjs). Nothing moves a card. Links from before have none.
alter table app.card_links add column merged_at timestamptz;
create index card_links_merged on app.card_links (project_id, number, merged_at desc) where merged_at is not null;
