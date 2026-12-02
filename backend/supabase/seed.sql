-- Win Total League: starting data. Run after the schema.
-- Teams (with colors), then the 2026-27 season with the Week 1 rosters and records.

insert into public.teams (abbr, name, primary_color, secondary_color, espn_abbr) values
  ('ATL', 'Atlanta Hawks',           '#C1121F', '#FDB927', null),
  ('BOS', 'Boston Celtics',          '#007A33', '#BA9653', null),
  ('BKN', 'Brooklyn Nets',           '#111111', '#FFFFFF', null),
  ('CHA', 'Charlotte Hornets',       '#00788C', '#1D1160', null),
  ('CHI', 'Chicago Bulls',           '#CE1141', '#111111', null),
  ('CLE', 'Cleveland Cavaliers',     '#860038', '#FDBB30', null),
  ('DAL', 'Dallas Mavericks',        '#00538C', '#B8C4CA', null),
  ('DEN', 'Denver Nuggets',          '#0E2240', '#FEC524', null),
  ('DET', 'Detroit Pistons',         '#C8102E', '#1D42BA', null),
  ('GSW', 'Golden State Warriors',   '#1D428A', '#FFC72C', 'GS'),
  ('HOU', 'Houston Rockets',         '#CE1141', '#C4CED4', null),
  ('IND', 'Indiana Pacers',          '#002D62', '#FDBB30', null),
  ('LAC', 'LA Clippers',             '#C8102E', '#1D428A', null),
  ('LAL', 'Los Angeles Lakers',      '#552583', '#FDB927', null),
  ('MEM', 'Memphis Grizzlies',       '#12173F', '#5D76A9', null),
  ('MIA', 'Miami Heat',              '#98002E', '#F9A01B', null),
  ('MIL', 'Milwaukee Bucks',         '#00471B', '#EEE1C6', null),
  ('MIN', 'Minnesota Timberwolves',  '#0C2340', '#78BE20', null),
  ('NOP', 'New Orleans Pelicans',    '#0C2340', '#C8102E', 'NO'),
  ('NYK', 'New York Knicks',         '#006BB6', '#F58426', 'NY'),
  ('OKC', 'Oklahoma City Thunder',   '#007AC1', '#EF3B24', null),
  ('ORL', 'Orlando Magic',           '#0077C0', '#C4CED4', null),
  ('PHI', 'Philadelphia 76ers',      '#006BB6', '#ED174C', null),
  ('PHX', 'Phoenix Suns',            '#1D1160', '#E56020', null),
  ('POR', 'Portland Trail Blazers',  '#B3202B', '#111111', null),
  ('SAC', 'Sacramento Kings',        '#5A2D81', '#63727A', null),
  ('SAS', 'San Antonio Spurs',       '#111111', '#C4CED4', 'SA'),
  ('TOR', 'Toronto Raptors',         '#CE1031', '#111111', null),
  ('UTA', 'Utah Jazz',               '#002B5C', '#F9A01B', 'UTAH'),
  ('WAS', 'Washington Wizards',      '#002B5C', '#E31837', 'WSH');

-- Temporary helper so the seed reads clearly. Dropped at the end.
create function public.seed_manager_tmp(sid uuid, mname text, mcolor text, ord int, abbrs text[])
returns void
language plpgsql
as $$
declare
  mid uuid;
  i int;
begin
  insert into public.managers (season_id, name, color, sort_order)
  values (sid, mname, mcolor, ord)
  returning id into mid;
  for i in 1..5 loop
    insert into public.roster_slots (manager_id, slot, team_abbr) values (mid, i, abbrs[i]);
  end loop;
end;
$$;

do $$
declare
  sid uuid;
begin
  -- Created unlocked so the rosters can be inserted, locked again at the end.
  insert into public.seasons (name, espn_season, is_current, rosters_locked)
  values ('2026-27', 2027, true, false)
  returning id into sid;

  -- Week 1 records (through Nov 9, 2026). The sync function overwrites these.
  insert into public.team_records (season_id, team_abbr, wins, losses) values
    (sid, 'ATL', 7, 5), (sid, 'BOS', 8, 2), (sid, 'BKN', 2, 8), (sid, 'CHA', 4, 7), (sid, 'CHI', 1, 8),
    (sid, 'CLE', 5, 6), (sid, 'DAL', 7, 4), (sid, 'DEN', 5, 4), (sid, 'DET', 7, 3), (sid, 'GSW', 8, 3),
    (sid, 'HOU', 8, 3), (sid, 'IND', 3, 8), (sid, 'LAC', 2, 7), (sid, 'LAL', 10, 2), (sid, 'MEM', 7, 3),
    (sid, 'MIA', 4, 6), (sid, 'MIL', 1, 9), (sid, 'MIN', 8, 3), (sid, 'NOP', 4, 7), (sid, 'NYK', 5, 4),
    (sid, 'OKC', 8, 2), (sid, 'ORL', 2, 7), (sid, 'PHI', 9, 2), (sid, 'PHX', 3, 6), (sid, 'POR', 6, 3),
    (sid, 'SAC', 1, 9), (sid, 'SAS', 9, 2), (sid, 'TOR', 5, 5), (sid, 'UTA', 1, 9), (sid, 'WAS', 4, 7);

  perform public.seed_manager_tmp(sid, 'Ryan',   '#2563EB', 0, array['OKC','PHI','PHX','LAL','LAC']);
  perform public.seed_manager_tmp(sid, 'Nate',   '#6B7280', 1, array['SAS','DEN','DET','CHA','DAL']);
  perform public.seed_manager_tmp(sid, 'Matt',   '#15803D', 2, array['SAS','DET','MIA','WAS','MEM']);
  perform public.seed_manager_tmp(sid, 'Jake',   '#DC2626', 3, array['NYK','HOU','MIN','ATL','BKN']);
  perform public.seed_manager_tmp(sid, 'Jon',    '#A16207', 4, array['OKC','CLE','MIA','GSW','NOP']);
  perform public.seed_manager_tmp(sid, 'Austen', '#0F766E', 5, array['BOS','BOS','TOR','POR','MIL']);
  perform public.seed_manager_tmp(sid, 'Alex',   '#7C3AED', 6, array['NYK','PHI','IND','ORL','SAC']);
  perform public.seed_manager_tmp(sid, 'Tony',   '#9F1239', 7, array['DEN','MIN','CLE','UTA','CHI']);

  update public.seasons set rosters_locked = true where id = sid;
end;
$$;

drop function public.seed_manager_tmp(uuid, text, text, int, text[]);
