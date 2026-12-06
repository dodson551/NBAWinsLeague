-- vs Vegas: each team's preseason win total, and a day-by-day record history for the charts.

-- Preseason over/under win totals, entered once per season by the commissioner.
create table public.team_lines (
  season_id  uuid not null references public.seasons (id) on delete cascade,
  team_abbr  text not null references public.teams (abbr),
  win_total  numeric(4,1) not null check (win_total between 0 and 82),
  source     text,
  updated_at timestamptz not null default now(),
  primary key (season_id, team_abbr)
);

-- Each team's record at the end of each day (Pacific). Backfilled from ESPN, then kept current by the sync.
create table public.team_daily (
  season_id uuid not null references public.seasons (id) on delete cascade,
  team_abbr text not null references public.teams (abbr),
  day       date not null,
  wins      int  not null,
  games     int  not null,
  primary key (season_id, team_abbr, day)
);
create index team_daily_by_season_day on public.team_daily (season_id, day);

alter table public.team_lines enable row level security;
alter table public.team_daily enable row level security;

create policy "read lines" on public.team_lines for select to anon, authenticated using (true);
create policy "read daily" on public.team_daily for select to anon, authenticated using (true);
create policy "commissioner writes lines" on public.team_lines
  for all to authenticated using (public.is_commissioner()) with check (public.is_commissioner());
-- team_daily has no write policy on purpose: only the sync function (service role) writes it.

grant select on public.team_lines, public.team_daily to anon, authenticated;
grant insert, update, delete on public.team_lines to authenticated;
grant select, insert, update, delete on public.team_lines, public.team_daily to service_role;

-- 2026-27 preseason lines (DraftKings, Oct 15 2026, via SI).
insert into public.team_lines (season_id, team_abbr, win_total, source)
select s.id, v.abbr, v.line, 'DraftKings, Oct 15 2026'
  from public.seasons s
  cross join (values
    ('OKC', 62.5), ('SAS', 60.5), ('NYK', 52.5), ('BOS', 51.5), ('PHI', 50.5), ('DET', 48.5),
    ('DEN', 48.5), ('MIN', 47.5), ('HOU', 47.5), ('CLE', 47.5), ('TOR', 46.5), ('MIA', 45.5),
    ('LAL', 45.5), ('IND', 44.5), ('ORL', 43.5), ('ATL', 43.5), ('POR', 41.5), ('PHX', 39.5),
    ('CHA', 38.5), ('GSW', 37.5), ('UTA', 36.5), ('WAS', 34.5), ('DAL', 33.5), ('MEM', 29.5),
    ('CHI', 29.5), ('LAC', 28.5), ('NOP', 28.5), ('MIL', 25.5), ('BKN', 24.5), ('SAC', 20.5)
  ) as v(abbr, line)
 where s.name = '2026-27'
on conflict (season_id, team_abbr) do nothing;
