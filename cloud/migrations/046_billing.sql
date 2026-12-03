-- Stripe (ADR-3, MI-32): a workspace's subscription, and Stripe's events. Stripe's webhooks, their
-- signature checked (cloud/billing.mjs), are the one writer of both; Mem-Island keeps no card and no
-- invoice. `plan` and `interval` are what the subscription's price is; `status` Stripe's own
-- (trialing, active, past_due, unpaid, canceled…); `seats` its quantity, a Team's active members.
create table app.subscriptions (
  tenant_id uuid primary key references app.tenants on delete cascade,
  customer text not null check (customer ~ '^cus_[A-Za-z0-9]+$'),
  subscription text unique check (subscription ~ '^sub_[A-Za-z0-9]+$'),
  plan text check (plan in ('personal', 'team')),
  interval text check (interval in ('month', 'year')),
  status text check (char_length(status) <= 40),
  seats int check (seats >= 0),
  period_end timestamptz,
  updated_at timestamptz not null default now()
);
-- Each event of Stripe's once, by its id: a replay is ignored.
create table app.billing_events (
  id text primary key check (id ~ '^evt_[A-Za-z0-9]+$'),
  type text not null check (char_length(type) <= 80),
  tenant_id uuid references app.tenants on delete set null,
  at timestamptz not null default now()
);
-- The owner's alone (the webhook runs as it), and the operator's console reads the subscriptions.
alter table app.subscriptions enable row level security;
alter table app.billing_events enable row level security;
grant select on app.subscriptions to mem_island_operator;
create policy subscriptions_operator on app.subscriptions for select to mem_island_operator using (true);
