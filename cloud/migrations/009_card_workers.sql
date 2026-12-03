-- Who worked on a card: each harness and model that held it (claim_card), when first and last.
-- A review by the model that wrote the code misses what that model misses, so a review says
-- when its model worked on a card it looked at before the review. As the agent says it: MCP
-- does not tell a tool which client or model calls it.
create table app.card_workers (
  tenant_id uuid not null,
  project_id uuid not null,
  card integer not null,
  harness text not null check (char_length(harness) between 1 and 40),
  model text not null check (char_length(model) between 1 and 80),
  holder text not null default '' check (char_length(holder) <= 80),
  worked_by uuid,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  primary key (project_id, card, harness, model),
  foreign key (tenant_id, project_id) references app.projects (tenant_id, id) on delete cascade,
  foreign key (project_id, card) references app.cards (project_id, number) on delete cascade
);

create trigger card_workers_changed after insert or update or delete on app.card_workers
  for each row execute function app.note_change();

alter table app.card_workers enable row level security;
create policy card_workers_read on app.card_workers for select to kanban_app using (app.can_read(project_id));
create policy card_workers_add on app.card_workers for insert to kanban_app
  with check (tenant_id = app.tid() and worked_by = app.uid() and app.can_write(project_id));
create policy card_workers_change on app.card_workers for update to kanban_app
  using (app.can_write(project_id)) with check (tenant_id = app.tid() and worked_by = app.uid() and app.can_write(project_id));
grant select, insert, update on app.card_workers to kanban_app;
