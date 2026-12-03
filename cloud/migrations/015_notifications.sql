-- How a user hears of what waits on them in the Inbox: web push on the devices they turn it on
-- for, and email if they ask for it; within minutes or once a day. A job of the owner's
-- (/internal/notify, every few minutes) reads each user's Inbox as that user, sends what is new
-- since it last did, and keeps in app.notified what it sent, so that nothing comes twice.
create table app.notify_settings (
  user_id uuid primary key references app.users on delete cascade,
  push boolean not null default true,
  email boolean not null default false,
  cadence text not null default 'soon' check (cadence in ('soon', 'daily', 'off')),
  daily_hour integer not null default 9 check (daily_hour between 0 and 23),
  time_zone text not null default 'Europe/Athens' check (char_length(time_zone) between 1 and 64),
  -- The day a daily one was sent last, in its time zone.
  last_daily text not null default '',
  -- Once the job has seen the Inbox as it was when they were turned on: what was there then
  -- is not news.
  primed boolean not null default false,
  updated timestamptz not null default now()
);

-- A device's web push subscription (the browser's endpoint and keys).
create table app.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references app.users on delete cascade,
  endpoint text not null check (endpoint ~ '^https://' and char_length(endpoint) <= 2000),
  p256dh text not null check (char_length(p256dh) between 80 and 100),
  auth text not null check (char_length(auth) between 16 and 32),
  label text not null default '' check (char_length(label) <= 120),
  created timestamptz not null default now(),
  last_sent timestamptz,
  unique (user_id, endpoint)
);

-- What the job told a user of already: one line of their Inbox each ("adr:aegis:3"). A line
-- that leaves the Inbox is forgotten, so that it is news again if it comes back.
create table app.notified (
  user_id uuid not null references app.users on delete cascade,
  item text not null check (char_length(item) <= 300),
  at timestamptz not null default now(),
  primary key (user_id, item)
);

alter table app.notify_settings enable row level security;
alter table app.push_subscriptions enable row level security;
alter table app.notified enable row level security;
create policy notify_settings_own on app.notify_settings for all to kanban_app
  using (user_id = app.uid()) with check (user_id = app.uid());
create policy push_subscriptions_own on app.push_subscriptions for all to kanban_app
  using (user_id = app.uid()) with check (user_id = app.uid());
grant select, insert, update on app.notify_settings to kanban_app;
grant select, insert, delete on app.push_subscriptions to kanban_app;
