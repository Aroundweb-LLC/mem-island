-- A card names the fields it carries out (ADR-7 point 5, MI-89): fields of the entities it names
-- (055_entity_refs.sql). Where a field stands (no card, open, done) is worked out from these rows
-- and the cards' columns as it is read, and stored nowhere.

-- A field as its entity's, for the rows below to point at.
alter table app.entity_fields add constraint entity_fields_of_entity unique (project_id, entity, id);

create table app.card_fields (
  tenant_id uuid not null,
  project_id uuid not null,
  card integer not null,
  entity uuid not null,
  field uuid not null,
  linked_by uuid,
  via text not null,
  at timestamptz not null default now(),
  signature jsonb check (octet_length(signature::text) <= 8000),
  primary key (project_id, card, field),
  foreign key (tenant_id, project_id) references app.projects (tenant_id, id) on delete cascade,
  -- A field of an entity the card names: when the card names it no more, its fields go with it.
  foreign key (project_id, card, entity) references app.card_entities (project_id, card, entity) on delete cascade,
  -- By the field's own id: a renamed field keeps its cards, and one taken away takes its rows with it.
  foreign key (project_id, entity, field) references app.entity_fields (project_id, entity, id) on delete cascade
);
create index card_fields_field on app.card_fields (project_id, field);

-- Signed (011_signatures.sql), and the page hears of them.
create trigger card_fields_sign before insert on app.card_fields
  for each row execute function app.sign();
create trigger card_fields_changed after insert or delete on app.card_fields
  for each row execute function app.note_change();

-- Row-level security, as for the entities a card names.
alter table app.card_fields enable row level security;
create policy card_fields_read on app.card_fields for select to mem_island_app using (app.can_read(project_id));
create policy card_fields_add on app.card_fields for insert to mem_island_app
  with check (tenant_id = app.tid() and linked_by = app.uid() and via = app.via() and app.can_write(project_id));
create policy card_fields_remove on app.card_fields for delete to mem_island_app using (app.can_write(project_id));
grant select, insert, delete on app.card_fields to mem_island_app;
