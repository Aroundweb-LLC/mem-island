-- The operator's console, locked (MI-42): every action of the console's, who made it, when, from
-- which address, and what (its path and what it sent), and each sign-in to it. The owner alone
-- writes and reads it (the API, for the console's Audit): no grant to the operator's role, nor to
-- the app's. It is kept whole: no row changes or goes.
create table app.operator_audit (
  id bigserial primary key,
  at timestamptz not null default now(),
  -- The account's id as it was: no reference, so that nothing changes a row when an account goes.
  user_id uuid,
  email text not null check (char_length(email) <= 254),
  action text not null check (char_length(action) <= 200),
  details text check (char_length(details) <= 2000),
  address text check (char_length(address) <= 64),
  -- The console's session a sign-in opened (its Access token's), to tell each sign-in once.
  session text check (char_length(session) <= 200)
);
create index operator_audit_at on app.operator_audit (at desc);
create unique index operator_audit_session on app.operator_audit (user_id, session) where action = 'sign_in';
alter table app.operator_audit enable row level security;

create function app.operator_audit_kept() returns trigger language plpgsql as $$
begin
  raise exception 'the operator''s audit is kept whole' using errcode = '42501';
end
$$;
create trigger operator_audit_kept before update or delete on app.operator_audit
  for each row execute function app.operator_audit_kept();
