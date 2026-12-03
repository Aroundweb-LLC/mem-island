-- Mem-Island's emails (MI-44): each kind's template as the operator edited it in the console (the
-- defaults are core/emails.mjs's, and a template whose subject and body are null is back to them),
-- every version of it, and a log of every email sent: its kind, to whom, when, and whether the
-- provider took it, never its text. The owner sends (cloud/emails.mjs); the operator's console
-- reads and edits through mem_island_operator, as the rest of the console (045).
create table app.email_templates (
  kind text primary key check (kind ~ '^[a-z_]{1,40}$'),
  subject text check (char_length(subject) between 1 and 200),
  body text check (char_length(body) between 1 and 20000),
  enabled boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid references app.users on delete set null,
  check ((subject is null) = (body is null))
);

create table app.email_template_versions (
  id bigserial primary key,
  kind text not null,
  subject text,
  body text,
  enabled boolean not null,
  at timestamptz not null default now(),
  by uuid references app.users on delete set null
);
create index email_template_versions_kind on app.email_template_versions (kind, at desc);

-- Each change of a template is kept whole, by whoever made it (updated_by).
create function app.email_template_version() returns trigger
  language plpgsql security definer set search_path = app, pg_temp as $$
begin
  insert into app.email_template_versions (kind, subject, body, enabled, at, by)
    values (new.kind, new.subject, new.body, new.enabled, new.updated_at, new.updated_by);
  return new;
end
$$;
create trigger email_template_version after insert or update on app.email_templates
  for each row execute function app.email_template_version();

-- Every email sent, kept a year (the daily job prunes it): for "I never got the email".
create table app.email_log (
  id bigserial primary key,
  kind text not null check (kind ~ '^[a-z_]{1,40}$'),
  to_address text not null check (char_length(to_address) <= 254),
  tenant_id uuid references app.tenants on delete set null,
  at timestamptz not null default now(),
  status text not null check (status in ('sent', 'failed', 'off', 'skipped')),
  error text check (char_length(error) <= 300)
);
create index email_log_at on app.email_log (at desc);
create index email_log_to on app.email_log (lower(to_address), at desc);

-- An account is welcomed once (the Welcome email): those that use the board already were.
alter table app.users add column welcomed_at timestamptz;
update app.users set welcomed_at = now() where status = 'active';

alter table app.email_templates enable row level security;
alter table app.email_template_versions enable row level security;
alter table app.email_log enable row level security;
grant select, insert, update (subject, body, enabled, updated_at, updated_by) on app.email_templates to mem_island_operator;
create policy email_templates_operator on app.email_templates to mem_island_operator using (true) with check (true);
grant select on app.email_template_versions to mem_island_operator;
create policy email_template_versions_operator on app.email_template_versions for select to mem_island_operator using (true);
grant select on app.email_log to mem_island_operator;
create policy email_log_operator on app.email_log for select to mem_island_operator using (true);
-- The operator's approval welcomes the account it lets in.
grant update (welcomed_at) on app.users to mem_island_operator;
