-- The memory's assistant (MI-23, cloud/assist.mjs): models inside Mem-Island where they pay for the
-- memory, each piece turned on by a project's owners, since the board's text goes to the model's
-- provider: { "stale": { "on": true, "threshold": 0.7 }, "meaning": …, "checks": …, "decisions": … };
-- what it does not name is the default (off: core/board.mjs, MEMORY_ASSIST).
alter table app.projects add column memory_assist jsonb not null default '{}'::jsonb
  constraint projects_memory_assist_object check (jsonb_typeof(memory_assist) = 'object');

-- Whether a project has a piece of the assistant on.
create function app.assists(p uuid, piece text) returns boolean
language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce((select (memory_assist -> piece ->> 'on') = 'true' from app.projects where id = p), false)
$$;

-- What happened that the assistant weighs, queued by the triggers below as it happens, whoever does
-- it and however: the Worker's cron works through the queue (/internal/assist), so that nothing
-- waits on the model, and a failure of the model loses nothing: the event stays for the next run.
-- `source` says what: { "kind": "card", "number" } (moved to done), { "kind": "adr", "number",
-- "status" }, { "kind": "pull", "number", "repo", "ref" } (merged, naming the card), { "kind":
-- "document", "id" } (a Memory document an agent wrote), { "kind": "comment", "number", "id" }.
create table app.assist_events (
  id bigserial primary key,
  tenant_id uuid not null,
  project_id uuid not null,
  piece text not null check (piece in ('stale', 'checks', 'decisions')),
  source jsonb not null check (jsonb_typeof(source) = 'object'),
  at timestamptz not null default now(),
  tries smallint not null default 0,
  error text check (char_length(error) <= 500),
  foreign key (tenant_id, project_id) references app.projects (tenant_id, id) on delete cascade
);
create index assist_events_at on app.assist_events (at);
-- The owner's alone: no policy lets the API read or write it.
alter table app.assist_events enable row level security;

-- The assistant's advice to a project's owners, never an action: a Memory document that may be out
-- of date (stale), one an agent wrote that contradicts an accepted ADR or another Memory document
-- (contradiction) or says again what another says (repeat), and a comment a person wrote that holds
-- a decision (decision). `document` is the Memory document it is about (none for a decision);
-- `source` what it comes from, with its title or a few words of it as they were then. The owners
-- close it on the page (dismissed, added: a decision put in a document); a change of the document's
-- text closes what was said of it (updated).
create table app.memory_advice (
  id bigserial primary key,
  tenant_id uuid not null,
  project_id uuid not null,
  kind text not null check (kind in ('stale', 'contradiction', 'repeat', 'decision')),
  document uuid,
  source jsonb not null check (jsonb_typeof(source) = 'object' and octet_length(source::text) <= 4000),
  score real not null check (score >= 0 and score <= 1),
  model text not null check (char_length(model) between 1 and 80),
  at timestamptz not null default now(),
  closed_at timestamptz,
  closed_by uuid,
  closed_as text check (closed_as in ('dismissed', 'updated', 'added')),
  check ((closed_at is null) = (closed_as is null)),
  check ((kind = 'decision') = (document is null)),
  foreign key (tenant_id, project_id) references app.projects (tenant_id, id) on delete cascade,
  foreign key (project_id, document) references app.documents (project_id, id) on delete cascade
);
create index memory_advice_open on app.memory_advice (project_id, at desc) where closed_at is null;
create index memory_advice_document on app.memory_advice (project_id, document) where closed_at is null;

alter table app.memory_advice enable row level security;
create policy memory_advice_read on app.memory_advice for select to mem_island_app using (app.can_read(project_id));
-- The owners close it, on the page; the cron alone writes it.
create policy memory_advice_close on app.memory_advice for update to mem_island_app
  using (app.decides(project_id)) with check (app.decides(project_id));
grant select, update (closed_at, closed_by, closed_as) on app.memory_advice to mem_island_app;

create function app.memory_advice_guard() returns trigger language plpgsql as $$
begin
  if current_user <> 'mem_island_app' then
    return new;
  end if;
  if old.closed_at is not null or new.closed_as is null then
    raise exception 'advice is closed once' using errcode = '42501';
  end if;
  if new.closed_as = 'updated' or (new.closed_as = 'added') <> (old.kind = 'decision') then
    raise exception 'advice is dismissed, or a decision added to the memory' using errcode = '42501';
  end if;
  new.closed_at := now();
  new.closed_by := app.uid();
  return new;
end
$$;
create trigger memory_advice_guard before update on app.memory_advice
  for each row execute function app.memory_advice_guard();
create trigger memory_advice_changed after insert or update on app.memory_advice
  for each row execute function app.note_change();

-- The events, queued where the project has the piece on.
create function app.queue_assist(t uuid, p uuid, piece text, source jsonb) returns void
language sql security definer set search_path = app, pg_temp as $$
  insert into app.assist_events (tenant_id, project_id, piece, source)
  select t, p, piece, source where app.assists(p, piece)
$$;

-- A card moved to done.
create function app.assist_card_done() returns trigger
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if new.status = 'done' and old.status is distinct from 'done' and new.deleted_at is null then
    perform app.queue_assist(new.tenant_id, new.project_id, 'stale', jsonb_build_object('kind', 'card', 'number', new.number));
  end if;
  return null;
end
$$;
create trigger cards_assist after update of status on app.cards
  for each row execute function app.assist_card_done();

-- An ADR's status changed.
create function app.assist_adr_status() returns trigger
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if new.status is distinct from old.status and new.deleted_at is null then
    perform app.queue_assist(new.tenant_id, new.project_id, 'stale', jsonb_build_object('kind', 'adr', 'number', new.number, 'status', new.status));
  end if;
  return null;
end
$$;
create trigger adrs_assist after update of status on app.adrs
  for each row execute function app.assist_adr_status();

-- A pull request merged that names a card.
create function app.assist_pull_merged() returns trigger
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if new.kind = 'pull' and new.state = 'merged' and (tg_op = 'INSERT' or old.state is distinct from 'merged') then
    perform app.queue_assist(new.tenant_id, new.project_id, 'stale',
      jsonb_build_object('kind', 'pull', 'number', new.number, 'repo', new.repo, 'ref', new.ref));
  end if;
  return null;
end
$$;
create trigger card_links_assist after insert or update of state on app.card_links
  for each row execute function app.assist_pull_merged();

-- A Memory document an agent wrote, through MCP: its text, new or changed (not a summary, which
-- Mem-Island writes itself).
create function app.assist_memory_write() returns trigger
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if app.via() = 'mcp' and new.deleted_at is null and new.summary_of is null
     and app.is_memory_folder(new.project_id, new.folder)
     and (tg_op = 'INSERT' or new.body is distinct from old.body or new.folder is distinct from old.folder) then
    perform app.queue_assist(new.tenant_id, new.project_id, 'checks', jsonb_build_object('kind', 'document', 'id', new.id));
  end if;
  return null;
end
$$;
create trigger documents_assist after insert or update on app.documents
  for each row execute function app.assist_memory_write();

-- A comment a person wrote, on the page.
create function app.assist_comment() returns trigger
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if new.via = 'page' then
    perform app.queue_assist(new.tenant_id, new.project_id, 'decisions', jsonb_build_object('kind', 'comment', 'number', new.number, 'id', new.id));
  end if;
  return null;
end
$$;
create trigger card_comments_assist after insert on app.card_comments
  for each row execute function app.assist_comment();

-- A change of a Memory document's text closes what the assistant said of it: it may be out of date
-- no longer, or say other things now (a check of an agent's new text comes as an event of its own).
create function app.memory_advice_updated() returns trigger
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if new.body is distinct from old.body then
    update app.memory_advice set closed_at = now(), closed_by = app.uid(), closed_as = 'updated'
    where project_id = new.project_id and document = new.id and closed_at is null;
  end if;
  return null;
end
$$;
create trigger documents_advice_updated after update of body on app.documents
  for each row execute function app.memory_advice_updated();

revoke execute on function app.queue_assist(uuid, uuid, text, jsonb) from public;
