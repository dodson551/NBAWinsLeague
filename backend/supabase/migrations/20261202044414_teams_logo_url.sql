-- Team logos, loaded from ESPN's image server by the web app.
alter table public.teams add column if not exists logo_url text;

-- ESPN names its logo files after its own (lowercase) abbreviations.
update public.teams
   set logo_url = 'https://a.espncdn.com/i/teamlogos/nba/500/' || lower(coalesce(espn_abbr, abbr)) || '.png'
 where logo_url is null;
