-- Win Total League: tables, security rules, and the "start new season" function.
-- Run this first in the Supabase SQL editor, then run seed.sql.

-- ---------------------------------------------------------------- tables

create table public.teams (
  abbr            text primary key,           -- our abbreviation, e.g. GSW
  name            text not null,
  primary_color   text not null,              -- hex, e.g. #1D428A
  secondary_color text not null,
  espn_abbr       text                        -- only set when ESPN spells it differently
);

create table public.seasons (
  id             uuid primary key default gen_random_uuid(),
  name           text not null unique,        -- '2026-27'
  espn_season    int  not null,               -- ESPN uses the ending year: 2027
  is_current     boolean not null default false,
  rosters_locked boolean not null default true,
  created_at     timestamptz not null default now()
);
create unique index seasons_one_current on public.seasons (is_current) where is_current;

create table public.managers (
  id         uuid primary key default gen_random_uuid(),
  season_id  uuid not null references public.seasons (id) on delete cascade,
  name       text not null,
  color      text not null,                   -- hex
  sort_order int  not null default 0,
  unique (season_id, name)
);

-- Five slots per manager. team_abbr is null while a slot is empty.
-- The same team may appear in more than one slot (it then counts twice).
create table public.roster_slots (
  manager_id uuid not null references public.managers (id) on delete cascade,
  slot       int  not null check (slot between 1 and 5),
  team_abbr  text references public.teams (abbr),
  primary key (manager_id, slot)
);

-- Written only by the sync function (service role).
create table public.team_records (
  season_id  uuid not null references public.seasons (id) on delete cascade,
  team_abbr  text not null references public.teams (abbr),
  wins       int  not null default 0,
  losses     int  not null default 0,
  updated_at timestamptz not null default now(),
  primary key (season_id, team_abbr)
);

-- One row per manager per week; drives the up/down arrows.
create table public.weekly_snapshots (
  season_id  uuid not null references public.seasons (id) on delete cascade,
  week       int  not null,
  manager_id uuid not null references public.managers (id) on delete cascade,
  rank       int  not null,
  total      int  not null,
  as_of      date not null default current_date,
  primary key (season_id, week, manager_id)
);

-- People allowed to edit rosters and start seasons.
create table public.commissioners (
  user_id uuid primary key references auth.users (id) on delete cascade
);

-- ---------------------------------------------------------------- helpers

create or replace function public.is_commissioner()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.commissioners where user_id = auth.uid());
$$;

-- ---------------------------------------------------------------- roster lock
-- The lock is enforced here, so a modified app cannot change a locked roster.
-- Cascading deletes (trigger depth > 1) are let through.

create or replace function public.enforce_manager_lock()
returns trigger
language plpgsql
as $$
declare
  locked boolean;
begin
  if pg_trigger_depth() > 1 then
    return coalesce(new, old);
  end if;
  select rosters_locked into locked
    from public.seasons
   where id = coalesce(new.season_id, old.season_id);
  if coalesce(locked, true) then
    raise exception 'Rosters are locked.';
  end if;
  return coalesce(new, old);
end;
$$;

create or replace function public.enforce_slot_lock()
returns trigger
language plpgsql
as $$
declare
  locked boolean;
begin
  if pg_trigger_depth() > 1 then
    return coalesce(new, old);
  end if;
  select s.rosters_locked into locked
    from public.managers m
    join public.seasons s on s.id = m.season_id
   where m.id = coalesce(new.manager_id, old.manager_id);
  if coalesce(locked, true) then
    raise exception 'Rosters are locked.';
  end if;
  return coalesce(new, old);
end;
$$;

create trigger managers_lock
  before insert or update or delete on public.managers
  for each row execute function public.enforce_manager_lock();

create trigger roster_slots_lock
  before insert or update or delete on public.roster_slots
  for each row execute function public.enforce_slot_lock();

-- ---------------------------------------------------------------- security

alter table public.teams            enable row level security;
alter table public.seasons          enable row level security;
alter table public.managers         enable row level security;
alter table public.roster_slots     enable row level security;
alter table public.team_records     enable row level security;
alter table public.weekly_snapshots enable row level security;
alter table public.commissioners    enable row level security;

-- Everyone with the app can read the league.
create policy "read teams"      on public.teams            for select to anon, authenticated using (true);
create policy "read seasons"    on public.seasons          for select to anon, authenticated using (true);
create policy "read managers"   on public.managers         for select to anon, authenticated using (true);
create policy "read slots"      on public.roster_slots     for select to anon, authenticated using (true);
create policy "read records"    on public.team_records     for select to anon, authenticated using (true);
create policy "read snapshots"  on public.weekly_snapshots for select to anon, authenticated using (true);

-- A signed-in user can see only their own commissioner row (how the app checks).
create policy "see own commissioner row" on public.commissioners
  for select to authenticated using (user_id = auth.uid());

-- Only the commissioner can write rosters and seasons.
create policy "commissioner writes seasons" on public.seasons
  for all to authenticated using (public.is_commissioner()) with check (public.is_commissioner());
create policy "commissioner writes managers" on public.managers
  for all to authenticated using (public.is_commissioner()) with check (public.is_commissioner());
create policy "commissioner writes slots" on public.roster_slots
  for all to authenticated using (public.is_commissioner()) with check (public.is_commissioner());

-- team_records and weekly_snapshots have no write policies on purpose:
-- only the sync function (service role) can change them.

grant usage on schema public to anon, authenticated;
grant select on all tables in schema public to anon, authenticated;
grant insert, update, delete on public.seasons, public.managers, public.roster_slots to authenticated;

-- The sync function connects as service_role. Grant it access explicitly, since not every
-- project has default grants for it.
grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;

-- ---------------------------------------------------------------- new season
-- Makes a new season live for everyone: same managers, empty rosters, 0-0 records,
-- rosters unlocked so the commissioner can fill them in.

create or replace function public.start_new_season(new_name text, new_espn_season int)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  old_id uuid;
  new_id uuid;
begin
  if not public.is_commissioner() then
    raise exception 'Only the commissioner can start a season.';
  end if;

  select id into old_id from public.seasons where is_current;
  update public.seasons set is_current = false where is_current;

  insert into public.seasons (name, espn_season, is_current, rosters_locked)
  values (new_name, new_espn_season, true, false)
  returning id into new_id;

  insert into public.managers (season_id, name, color, sort_order)
  select new_id, name, color, sort_order from public.managers where season_id = old_id;

  insert into public.roster_slots (manager_id, slot, team_abbr)
  select m.id, s, null
    from public.managers m, generate_series(1, 5) as s
   where m.season_id = new_id;

  insert into public.team_records (season_id, team_abbr, wins, losses)
  select new_id, abbr, 0, 0 from public.teams;

  return new_id;
end;
$$;

revoke all on function public.start_new_season(text, int) from public, anon;
grant execute on function public.start_new_season(text, int) to authenticated;
