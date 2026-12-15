-- 1.8: close-game alerts (your team within 5 points with under 2:00 left in the 4th or overtime).
alter table public.notification_prefs add column if not exists close boolean not null default true;
