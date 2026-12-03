-- Every change carries its signature: the account that made it, through what (page, mcp or
-- cli) and with which credential (a token's name, an OAuth app), as the API knows them; and,
-- for an agent, what it says it is (harness, model, session and the like). The API puts it in
-- app.signature for the request's transaction (base64, see cloud/db.mjs), and the triggers
-- here write it on each version of a card and of an ADR, each comment, each review and a
-- document's last change: nobody writes it directly. A change through MCP that no agent signs
-- is refused. The owner's own work (imports) keeps the signature it brings.

create function app.signature() returns jsonb language sql stable as $$
  select case when coalesce(current_setting('app.signature', true), '') = '' then null
    else convert_from(decode(current_setting('app.signature', true), 'base64'), 'UTF8')::jsonb end
$$;

create function app.sign() returns trigger language plpgsql as $$
declare
  s jsonb := app.signature();
begin
  if app.uid() is null then
    return new;
  end if;
  if app.via() = 'mcp' and (coalesce(s #>> '{agent,harness}', '') = '' or coalesce(s #>> '{agent,model}', '') = ''
                            or coalesce(s #>> '{agent,session}', '') = '') then
    raise exception 'an agent signs what it changes: its harness, model and session' using errcode = 'KB428';
  end if;
  new.signature := s;
  return new;
end
$$;

grant execute on function app.signature(), app.sign() to kanban_app;

alter table app.card_revisions add column signature jsonb check (octet_length(signature::text) <= 8000);
alter table app.card_comments add column signature jsonb check (octet_length(signature::text) <= 8000);
alter table app.adr_revisions add column signature jsonb check (octet_length(signature::text) <= 8000);
alter table app.reviews add column signature jsonb check (octet_length(signature::text) <= 8000);
alter table app.documents add column signature jsonb check (octet_length(signature::text) <= 8000);

create trigger card_revisions_sign before insert on app.card_revisions
  for each row execute function app.sign();
create trigger card_comments_sign before insert on app.card_comments
  for each row execute function app.sign();
create trigger adr_revisions_sign before insert on app.adr_revisions
  for each row execute function app.sign();
create trigger reviews_sign before insert on app.reviews
  for each row execute function app.sign();
-- A document keeps no versions: its signature is its last change's.
create trigger documents_sign before insert or update on app.documents
  for each row execute function app.sign();
