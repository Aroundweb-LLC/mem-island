-- Open sign-up (ADR-3, MI-31). An account with a verified address is active at once: one that came
-- by invitation joins the inviting workspace and gets none of its own; one that came on its own gets
-- a workspace of its own (created_by), on a 15-day trial with Team's limits, its admin. One trial an
-- account (users.trialed_at): a second workspace of one's own starts read only, until it chooses a
-- plan. Nobody joins another's workspace uninvited.
--
-- The operator's switch, app.service.signup: 'open', or 'invitation', where an account without an
-- invitation waits (pending) for the operator to let it in, as every account did before. It starts
-- by invitation: sign-up opens when the operator says so.
create table app.service (
  id boolean primary key default true check (id),
  signup text not null default 'invitation' check (signup in ('open', 'invitation'))
);
insert into app.service default values;
-- The owner's alone: no policy lets the API read or write it.
alter table app.service enable row level security;

alter table app.users add column trialed_at timestamptz;
alter table app.tenants add column created_by uuid references app.users on delete set null;
