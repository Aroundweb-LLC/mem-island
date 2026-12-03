-- The operator's console grows (MI-43): what a subscription comes to (its amount each period, from
-- Stripe's price, which the webhooks keep), Stripe's events for the console to list, how each account
-- signs in, and an announcement to everyone. Accounts and counts still, never content.

-- A subscription's amount each period, in the currency's smallest unit: its price's times its seats.
alter table app.subscriptions
  add column amount bigint check (amount >= 0),
  add column currency text check (currency ~ '^[a-z]{3}$');

-- Stripe's events (paid, failed, canceled): the console lists them under the subscriptions.
grant select on app.billing_events to mem_island_operator;
create policy billing_events_operator on app.billing_events for select to mem_island_operator using (true);

-- An announcement to everyone, shown as a banner on the page until the operator takes it down.
alter table app.service
  add column announcement text check (char_length(announcement) between 1 and 300),
  add column announcement_level text not null default 'info' check (announcement_level in ('info', 'warning')),
  add column announcement_at timestamptz;

-- How each account signs in (password, GitHub), from Managed Better Auth's accounts: their kind
-- alone, never a password or a token. A view of the owner's, so that the operator reads it without
-- a grant on what it reads; empty where Auth keeps no accounts here.
do $$
begin
  if to_regclass('neon_auth.account') is not null then
    execute $v$
      create view app.sign_in_methods as
        select a."userId"::text::uuid as user_id, array_agg(distinct a."providerId" order by a."providerId") as providers
        from neon_auth.account a
        where a."userId"::text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        group by 1
    $v$;
  else
    execute $v$ create view app.sign_in_methods as select null::uuid as user_id, null::text[] as providers where false $v$;
  end if;
end
$$;
grant select on app.sign_in_methods to mem_island_operator;
