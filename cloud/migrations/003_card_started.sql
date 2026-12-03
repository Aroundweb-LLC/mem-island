-- The day a card first left To do, for the page's Schedule: from then to its done day is how
-- long it took. Cards from before have none, and show from the day they were made.
alter table app.cards add column started text not null default '';
