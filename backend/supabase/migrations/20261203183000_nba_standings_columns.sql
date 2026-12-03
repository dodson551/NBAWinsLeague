-- NBA tab: each team's conference, plus the extra standings stats the sync saves.
alter table public.teams add column if not exists conference text check (conference in ('East', 'West'));

update public.teams set conference = 'East'
 where abbr in ('ATL','BOS','BKN','CHA','CHI','CLE','DET','IND','MIA','MIL','NYK','ORL','PHI','TOR','WAS');
update public.teams set conference = 'West'
 where abbr in ('DAL','DEN','GSW','HOU','LAC','LAL','MEM','MIN','NOP','OKC','PHX','POR','SAC','SAS','UTA');

alter table public.team_records
  add column if not exists seed       int,
  add column if not exists games_back numeric(4,1),
  add column if not exists streak     text,
  add column if not exists last_ten   text;
