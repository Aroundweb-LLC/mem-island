-- @mentions in a card's comments (ADR-4's second step, MI-73): `@` and a member's name or email in
-- a comment, made on the page or by an agent, names that member, and puts the comment in their
-- Dashboard's queue and notifications until they open the card (`seen_at`). Only members of the
-- project are mentioned: a name that is no member's stays text, and Postgres refuses a row for
-- anyone else. Cards whose comments mention the user are among those that concern them, the
-- board's Concerns me.
create table app.comment_mentions (
  tenant_id uuid not null,
  project_id uuid not null,
  card integer not null,
  comment uuid not null,
  member uuid not null references app.users on delete cascade,
  mentioned_by uuid,
  via text not null check (via in ('page', 'mcp', 'cli')),
  at timestamptz not null default now(),
  -- When the member opened the card since: no longer in their queue.
  seen_at timestamptz,
  signature jsonb check (octet_length(signature::text) <= 8000),
  primary key (project_id, comment, member),
  foreign key (tenant_id, project_id) references app.projects (tenant_id, id) on delete cascade,
  foreign key (project_id, card) references app.cards (project_id, number) on delete cascade,
  foreign key (project_id, comment) references app.card_comments (project_id, id) on delete cascade
);
create index comment_mentions_member on app.comment_mentions (member, project_id) where seen_at is null;
create index comment_mentions_card on app.comment_mentions (project_id, card);

create trigger comment_mentions_sign before insert on app.comment_mentions
  for each row execute function app.sign();
create trigger comment_mentions_changed after insert or update or delete on app.comment_mentions
  for each row execute function app.note_change();

-- Row-level security as for cards and comments: whoever reads the project reads them; whoever
-- writes in it mentions, a member of the project alone; the member marks their own seen.
alter table app.comment_mentions enable row level security;
create policy comment_mentions_read on app.comment_mentions for select to mem_island_app using (app.can_read(project_id));
create policy comment_mentions_add on app.comment_mentions for insert to mem_island_app
  with check (
    tenant_id = app.tid() and mentioned_by = app.uid() and via = app.via() and app.can_write(project_id)
    and exists (select 1 from app.project_members m where m.project_id = comment_mentions.project_id and m.user_id = comment_mentions.member)
  );
create policy comment_mentions_seen on app.comment_mentions for update to mem_island_app
  using (member = app.uid() and app.can_read(project_id)) with check (member = app.uid());
grant select, insert on app.comment_mentions to mem_island_app;
grant update (seen_at) on app.comment_mentions to mem_island_app;
