-- Push notifications (web app 1.7).
-- push_subscriptions: one row per phone/browser that turned notifications on.
-- notification_prefs: which kinds of alerts each person wants, plus their time zone for tip-off times.
-- notify_log / notify_rank: bookkeeping for the notify Edge Function so nothing is sent twice.

create table public.push_subscriptions (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references auth.users (id) on delete cascade,
  endpoint    text not null unique,
  p256dh      text not null,
  auth        text not null,
  user_agent  text,
  created_at  timestamptz not null default now(),
  last_ok_at  timestamptz
);
create index push_subscriptions_user_id_idx on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
create policy "Read your own subscriptions" on public.push_subscriptions
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Remove your own subscriptions" on public.push_subscriptions
  for delete to authenticated using ((select auth.uid()) = user_id);
-- Adding or re-pointing a subscription goes through save_push_subscription() below.

create table public.notification_prefs (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  rank        boolean not null default true,   -- your place in the standings changes
  final       boolean not null default true,   -- one of your teams' games ends
  recap       boolean not null default true,   -- Monday weekly recap
  tipoff      boolean not null default true,   -- one of your teams is about to tip off
  tz          text not null default 'America/Los_Angeles' check (length(tz) between 3 and 64),
  updated_at  timestamptz not null default now()
);
alter table public.notification_prefs enable row level security;
create policy "Read your own notification settings" on public.notification_prefs
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Create your own notification settings" on public.notification_prefs
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Change your own notification settings" on public.notification_prefs
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- Only the notify function (service role) touches these.
create table public.notify_log (
  kind     text not null,          -- final | tipoff | recap | stale | baseline
  key      text not null,          -- game id, week number, ...
  sent_at  timestamptz not null default now(),
  primary key (kind, key)
);
alter table public.notify_log enable row level security;

create table public.notify_rank (
  manager_id   uuid primary key references public.managers (id) on delete cascade,
  rank         integer not null,     -- the rank we last told this manager about
  notified_at  timestamptz not null default now()
);
alter table public.notify_rank enable row level security;

-- The notify function's push signing keys (VAPID). It creates them on its first run; only the
-- service role can read them. The public half is also served to the app by the function.
create table public.notify_keys (
  id           integer primary key default 1 check (id = 1),
  public_key   text not null,
  private_jwk  jsonb not null,
  created_at   timestamptz not null default now()
);
alter table public.notify_keys enable row level security;
revoke all on public.notify_log, public.notify_rank, public.notify_keys from anon, authenticated;

-- Save this device's push subscription for the signed-in user. A subscription that belonged to
-- someone else on the same phone moves to whoever turned notifications on most recently.
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
begin
  if uid is null then
    raise exception 'Sign in to turn on notifications.';
  end if;
  -- Only real browser push services, so the server never posts to an arbitrary address.
  if p_endpoint !~ '^https://([a-z0-9-]+\.)*(push\.apple\.com|fcm\.googleapis\.com|android\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)(:\d+)?/' then
    raise exception 'That push address isn''t from a known push service.';
  end if;
  if length(p_endpoint) > 1024 or length(p_p256dh) > 200 or length(p_auth) > 100 then
    raise exception 'Push subscription is too long.';
  end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  values (uid, p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300))
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
        user_agent = excluded.user_agent, created_at = now();
  insert into public.notification_prefs (user_id) values (uid) on conflict (user_id) do nothing;
end;
$$;
revoke execute on function public.save_push_subscription(text, text, text, text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text, text) to authenticated;

-- This project doesn't grant table access by default, so spell out who can do what.
grant select, delete on public.push_subscriptions to authenticated;
grant select, insert, update on public.notification_prefs to authenticated;
grant select, insert, update, delete on public.push_subscriptions, public.notification_prefs,
  public.notify_log, public.notify_rank, public.notify_keys to service_role;
