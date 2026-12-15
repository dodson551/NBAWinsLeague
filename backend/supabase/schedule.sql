-- Win Total League: schedule the record sync and push notifications.
-- Prerequisites: the sync-records function is deployed, and pg_cron and pg_net are enabled
-- (the project's migrations already do this: create extension pg_cron with schema pg_catalog;
-- create extension pg_net;).
--
-- Replace PASTE-YOUR-SYNC-SECRET below with the same value saved as SYNC_SECRET in
-- Edge Functions > Secrets. Run the whole file once in the SQL Editor.

-- Keep the secret in Supabase Vault (encrypted), not inside the job text.
select vault.create_secret('PASTE-YOUR-SYNC-SECRET', 'sync_secret');

-- Game hours: every 5 minutes, 16:00-08:59 UTC (8 AM-1 AM Pacific in winter, 9 AM-2 AM in summer).
select cron.schedule(
  'sync-records-game-hours',
  '*/5 16-23,0-8 * * *',
  $$
  select net.http_post(
    url     := 'https://xchiirczbwdkyakwyqwo.supabase.co/functions/v1/sync-records',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-sync-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'sync_secret')
    ),
    body    := '{}'::jsonb,
    timeout_milliseconds := 20000
  );
  $$
);

-- Overnight: once an hour, at :05, 09:00-15:59 UTC.
select cron.schedule(
  'sync-records-off-hours',
  '5 9-15 * * *',
  $$
  select net.http_post(
    url     := 'https://xchiirczbwdkyakwyqwo.supabase.co/functions/v1/sync-records',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-sync-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'sync_secret')
    ),
    body    := '{}'::jsonb,
    timeout_milliseconds := 20000
  );
  $$
);

-- Monday 10:00 UTC (2 AM Pacific): refresh, then save the weekly rank snapshot
-- that the up/down arrows compare against.
select cron.schedule(
  'weekly-snapshot',
  '0 10 * * 1',
  $$
  select net.http_post(
    url     := 'https://xchiirczbwdkyakwyqwo.supabase.co/functions/v1/sync-records?snapshot=1',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-sync-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'sync_secret')
    ),
    body    := '{}'::jsonb,
    timeout_milliseconds := 20000
  );
  $$
);

-- Push notifications: every minute during game hours (so close finishes aren't missed), every 5 overnight.
select cron.schedule(
  'notify-game-hours',
  '* 16-23,0-8 * * *',
  $$
  select net.http_post(
    url     := 'https://xchiirczbwdkyakwyqwo.supabase.co/functions/v1/notify',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-sync-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'sync_secret')
    ),
    body    := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
  $$
);
select cron.schedule(
  'notify-off-hours',
  '2-59/5 9-15 * * *',
  $$
  select net.http_post(
    url     := 'https://xchiirczbwdkyakwyqwo.supabase.co/functions/v1/notify',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-sync-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'sync_secret')
    ),
    body    := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
  $$
);

-- Check it worked:   select jobname, schedule, active from cron.job;
-- See recent runs:   select status, return_message, start_time from cron.job_run_details order by start_time desc limit 5;
-- Remove a job:      select cron.unschedule('sync-records-game-hours');
