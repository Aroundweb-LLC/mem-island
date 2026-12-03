-- The search by meaning (MI-23, the memory's assistant's `meaning`): a vector of each card, document
-- and ADR agents may read, in the projects whose owners turned it on, so that the search finds what
-- means the same in other words or in another language (cloud/embed.mjs). The cron keeps them as
-- the items change (`hash` is of the text it embedded, with its model) and takes away those of an
-- item deleted or kept from agents, and all of a project that turns it off.
create extension if not exists vector;

create table app.embeddings (
  tenant_id uuid not null,
  project_id uuid not null,
  kind text not null check (kind in ('card', 'document', 'adr')),
  -- A card's number, a document's id, an ADR's number.
  ref text not null check (char_length(ref) between 1 and 40),
  hash text not null check (char_length(hash) = 64),
  model text not null check (char_length(model) between 1 and 80),
  embedding vector(1024) not null,
  at timestamptz not null default now(),
  primary key (project_id, kind, ref),
  foreign key (tenant_id, project_id) references app.projects (tenant_id, id) on delete cascade
);
create index embeddings_near on app.embeddings using hnsw (embedding vector_cosine_ops);

-- The search reads them as the user; the cron alone writes them.
alter table app.embeddings enable row level security;
create policy embeddings_read on app.embeddings for select to mem_island_app using (app.can_read(project_id));
grant select on app.embeddings to mem_island_app;
