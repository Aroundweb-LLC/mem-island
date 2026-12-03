-- Categories for a project's decisions (MI-93): a tree, three levels at most, that the Decisions
-- page shows on its left as a filter of its grid. They are for the people who use the page, and
-- nothing else: no part of an ADR, so they are tables of their own and app.adrs is left as it is,
-- with its guard and its versions (007_adrs.sql). Putting an ADR in a category is not a change of
-- the decision: it makes no version, and a decided ADR takes one from anyone who may write.

create table app.adr_categories (
  tenant_id uuid not null,
  project_id uuid not null,
  id uuid not null,
  name text not null check (char_length(name) between 1 and 80),
  -- The category it is under; null at the top.
  parent uuid,
  created timestamptz not null default now(),
  signature jsonb check (octet_length(signature::text) <= 8000),
  primary key (project_id, id),
  foreign key (tenant_id, project_id) references app.projects (tenant_id, id) on delete cascade,
  foreign key (project_id, parent) references app.adr_categories (project_id, id),
  check (parent is distinct from id)
);
-- A name is once among its siblings, whatever its case.
create unique index adr_categories_name on app.adr_categories (project_id, coalesce(parent, '00000000-0000-0000-0000-000000000000'::uuid), lower(name));
create index adr_categories_parent on app.adr_categories (project_id, parent);

-- The category an ADR is in: one, or no row for none.
create table app.adr_category (
  tenant_id uuid not null,
  project_id uuid not null,
  adr integer not null,
  category uuid not null,
  at timestamptz not null default now(),
  signature jsonb check (octet_length(signature::text) <= 8000),
  primary key (project_id, adr),
  foreign key (tenant_id, project_id) references app.projects (tenant_id, id) on delete cascade,
  foreign key (project_id, adr) references app.adrs (project_id, number) on delete cascade,
  foreign key (project_id, category) references app.adr_categories (project_id, id)
);
create index adr_category_category on app.adr_category (project_id, category);

-- The tree stays a tree of three levels: a category is not put under itself or under one of its
-- own, and where it goes, with what is under it, is no deeper than the third level. For everyone,
-- an import too.
create function app.adr_categories_tree() returns trigger language plpgsql as $$
declare
  above integer := 0;
  below integer;
  at_ uuid := new.parent;
begin
  if tg_op = 'UPDATE' and new.parent is not distinct from old.parent then
    return new;
  end if;
  -- How many are above it; itself among them is a cycle.
  while at_ is not null loop
    if at_ = new.id or above >= 3 then
      raise exception 'a category is not under itself, and the tree has three levels' using errcode = 'KB415';
    end if;
    above := above + 1;
    select c.parent into at_ from app.adr_categories c where c.project_id = new.project_id and c.id = at_;
  end loop;
  -- How many levels it is with what is under it (a new one has nothing under it).
  with recursive under as (
    select c.id, 1 as level from app.adr_categories c where c.project_id = new.project_id and c.id = new.id
    union all
    select c.id, u.level + 1 from app.adr_categories c join under u on c.parent = u.id where c.project_id = new.project_id and u.level < 4
  )
  select coalesce(max(level), 1) into below from under;
  if above + below > 3 then
    raise exception 'the tree of categories has three levels' using errcode = 'KB415';
  end if;
  return new;
end
$$;

create trigger adr_categories_tree before insert or update on app.adr_categories
  for each row execute function app.adr_categories_tree();

-- Signed (011_signatures.sql), and the page hears of them.
create trigger adr_categories_sign before insert or update on app.adr_categories
  for each row execute function app.sign();
create trigger adr_category_sign before insert or update on app.adr_category
  for each row execute function app.sign();
create trigger adr_categories_changed after insert or update or delete on app.adr_categories
  for each row execute function app.note_change();
create trigger adr_category_changed after insert or update or delete on app.adr_category
  for each row execute function app.note_change();

-- Row-level security, as for the folders of Files: who reads the project reads them, who writes
-- it makes, changes and removes them.
alter table app.adr_categories enable row level security;
alter table app.adr_category enable row level security;
create policy adr_categories_read on app.adr_categories for select to mem_island_app using (app.can_read(project_id));
create policy adr_categories_add on app.adr_categories for insert to mem_island_app
  with check (tenant_id = app.tid() and app.can_write(project_id));
create policy adr_categories_change on app.adr_categories for update to mem_island_app
  using (app.can_write(project_id)) with check (tenant_id = app.tid() and app.can_write(project_id));
create policy adr_categories_remove on app.adr_categories for delete to mem_island_app using (app.can_write(project_id));
create policy adr_category_read on app.adr_category for select to mem_island_app using (app.can_read(project_id));
create policy adr_category_add on app.adr_category for insert to mem_island_app
  with check (tenant_id = app.tid() and app.can_write(project_id));
create policy adr_category_change on app.adr_category for update to mem_island_app
  using (app.can_write(project_id)) with check (tenant_id = app.tid() and app.can_write(project_id));
create policy adr_category_remove on app.adr_category for delete to mem_island_app using (app.can_write(project_id));
grant select, insert, update, delete on app.adr_categories, app.adr_category to mem_island_app;
