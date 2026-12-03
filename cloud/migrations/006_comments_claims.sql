-- A card's thread: what its owner, its members and their agents say to each other on it
-- (questions, progress, hand-offs), shown in the card's dialog and given by MCP's get_card.
create table app.card_comments (
  tenant_id uuid not null,
  project_id uuid not null,
  number integer not null,
  id uuid not null,
  author uuid not null,
  via text not null check (via in ('page', 'mcp', 'cli')),
  body text not null check (octet_length(body) between 1 and 20000),
  created timestamptz not null default now(),
  deleted_at timestamptz,
  primary key (project_id, id),
  foreign key (tenant_id, project_id) references app.projects (tenant_id, id) on delete cascade
);
create index card_comments_card on app.card_comments (project_id, number, created);

-- An agent's hold on a card while it works on it, so that another session leaves it alone:
-- which session holds it (its own name for itself), for whom, since when and what for. A hold
-- older than four hours counts as gone; moving the card to Done ends it.
create table app.card_claims (
  tenant_id uuid not null,
  project_id uuid not null,
  number integer not null,
  claimed_by uuid not null,
  holder text not null check (char_length(holder) between 1 and 80),
  note text not null default '' check (char_length(note) <= 200),
  at timestamptz not null default now(),
  primary key (project_id, number),
  foreign key (tenant_id, project_id) references app.projects (tenant_id, id) on delete cascade
);

create trigger card_comments_changed after insert or update or delete on app.card_comments
  for each row execute function app.note_change();
create trigger card_claims_changed after insert or update or delete on app.card_claims
  for each row execute function app.note_change();

alter table app.card_comments enable row level security;
alter table app.card_claims enable row level security;
create policy card_comments_read on app.card_comments for select to kanban_app using (app.can_read(project_id));
create policy card_comments_add on app.card_comments for insert to kanban_app
  with check (tenant_id = app.tid() and author = app.uid() and app.can_write(project_id));
-- One removes only one's own comment (it is kept, marked deleted).
create policy card_comments_change on app.card_comments for update to kanban_app
  using (author = app.uid() and app.can_read(project_id)) with check (author = app.uid() and app.can_read(project_id));
create policy card_claims_read on app.card_claims for select to kanban_app using (app.can_read(project_id));
create policy card_claims_add on app.card_claims for insert to kanban_app
  with check (tenant_id = app.tid() and claimed_by = app.uid() and app.can_write(project_id));
create policy card_claims_change on app.card_claims for update to kanban_app
  using (app.can_write(project_id)) with check (tenant_id = app.tid() and claimed_by = app.uid() and app.can_write(project_id));
create policy card_claims_remove on app.card_claims for delete to kanban_app using (app.can_write(project_id));
grant select, insert, update on app.card_comments to kanban_app;
grant select, insert, update, delete on app.card_claims to kanban_app;
