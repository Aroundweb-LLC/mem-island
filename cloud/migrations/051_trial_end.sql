-- The trial's end (MI-35): each email of a trial told once, for that trial's end (an extended trial
-- tells again), its kind: `ending` (three days before), `last_day` (its last day) and `ended` (it
-- ended without a plan, and the workspace became read only). The notifications' job writes it, as
-- the owner; nobody else reads it.
create table app.trial_notices (
  tenant_id uuid not null references app.tenants on delete cascade,
  kind text not null check (kind in ('ending', 'last_day', 'ended')),
  trial_ends_at timestamptz not null,
  sent_at timestamptz not null default now(),
  primary key (tenant_id, kind, trial_ends_at)
);
alter table app.trial_notices enable row level security;
