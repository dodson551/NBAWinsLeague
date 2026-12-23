# 🏀 NBA Wins League

A private web app for a fantasy league where every manager drafts five NBA teams and the standings are their combined regular-season wins. Records update on their own (every 5 minutes during game hours, hourly overnight), so the standings take care of themselves all season.

**Current version:** 1.8.2

## Features

- **Standings:** managers ranked by total wins, with ties (`T-2`), how far each manager is behind first place, weekly rank movement arrows, and each manager's five teams and records at a glance. Your own row is highlighted, the header shows when records were last updated, and you can pull down on any screen to refresh.
- **Manager pages:** each team's record, its share of the manager's total, its preseason Vegas line and how far ahead of or behind it the team is, plus a **Season vs Vegas** chart for the manager and for each team.
- **Three ways to rank:** switch Standings between **Wins**, **Projected** and **vs Vegas**.
  - **Projected** is real wins so far, plus the games left at a blend of each team's actual win rate and its preseason Vegas rate. The Vegas line counts as 20 games of evidence, so early in the season it leans on Vegas and later on the team's own results.
  - **vs Vegas** is how many wins each manager is ahead of or behind what the preseason lines expected by now (wins − line ÷ 82 × games played).
- **Scores:** yesterday's, today's and tomorrow's games with live scores, refreshing every 30 seconds. Each game shows which managers own each team.
- **My teams filter:** signed-in managers can switch the Scores tab to only the games involving their own five teams. Their own chip is highlighted on every game.
- **Game pages:** tap a game for the score by quarter, game leaders, team stats and full box scores. Upcoming games show season leaders, the season series and the injury report.
- **Team logos** throughout, with dark-mode versions.
- **Accounts:** sign in with an emailed link (or a code, or a password). The commissioner links each friend's email to their manager.
- **Avatars:** each manager uploads their own photo.
- **Light, dark or system appearance,** saved to your account.
- **NBA tab:** East and West standings with seeds, games back, and which managers own each team. Play-in and lottery lines, 🔥 and 🧊 for hot and cold teams, an optional row of last 10, streak and projected wins, and a strip of today's games.
- **Commissioner tools** (on the Me tab, visible only to the commissioner): lock and unlock rosters, pick teams, add managers, manage invites, enter each season's Vegas lines, and start a new season.
- **Weekly recap:** a pill at the top of Standings opens a full page with who won the week, rank changes, the best and worst drafted teams, and vs Vegas movers. Flip back to any earlier week.
- **Race for 1st:** a chart of how many wins each manager trails the leader, day by day, on Standings and every manager page.
- **Push notifications** (opt-in, per person): your rank changes, your teams' games starting and ending, close finishes (within 5 points, under 2:00 left in the 4th or overtime), and the Monday recap. Each kind can be switched off. The commissioner also hears about it if the standings stop updating.
- **Works offline:** opens instantly with the last standings and scores it saw, and shows when it's offline. The header turns amber if the standings haven't updated in 2+ hours.
- **What's new:** after each update, a short panel lists what changed (once per person). Reopen it from the bottom of the Me tab.
- **Installable:** add it to your iPhone or Android Home Screen and it opens full screen like an app.

## How it works

```
 Phone (web app) ──► Supabase ◄── ESPN (unofficial public feeds)
   web/               Postgres + Auth + Storage + Edge Functions
```

- **`web/`** is a static site with no build step: plain HTML, CSS and JavaScript. It's hosted on Cloudflare.
- **Supabase** stores the league (teams, seasons, managers, rosters, records and weekly snapshots) and handles sign-in and avatar storage. Row-level security means anyone can read the league, but only the commissioner can change rosters, and the roster lock is enforced inside the database.
- **`sync-records`** (Edge Function) pulls every team's record from ESPN. Scheduled jobs run it every 5 minutes during game hours (8 AM–1 AM Pacific) and hourly overnight, and save a weekly rank snapshot each Monday at 2 AM Pacific; the arrows compare against that snapshot.
- **`scores`** (Edge Function) is a small cached proxy for ESPN's scoreboard and game summaries, so phones never call ESPN directly.
- **`notify`** (Edge Function) runs every minute during game hours (every 5 minutes overnight) and sends push notifications with Web Push (VAPID). It makes its own signing keys on first use and keeps them in the database, readable only by the server.

## Repository layout

```
web/                          the web app (deploy this folder)
  index.html, styles.css
  js/                         the app's code as ES modules, no build step (layout in web/README.md)
  config.js                   Supabase URL + public key, app title, version, repo link
  manifest.webmanifest, icons/
backend/supabase/
  migrations/                 database schema, run in order
  seed.sql                    the 30 teams and the first season's rosters
  schedule.sql                record sync, Monday snapshot and notification jobs
  functions/sync-records/     ESPN records → team_records, weekly snapshots
  functions/scores/           ESPN scoreboard proxy for the Scores tab
  functions/notify/           push notifications (Web Push, no outside libraries)
ios/                          original SwiftUI app (personal use; needs a paid Apple account to share)
```

## Setting it up from scratch

You need a free [Supabase](https://supabase.com) project and a free [Cloudflare](https://cloudflare.com) account.

### 1. Database

In the Supabase **SQL Editor**, run each file in `backend/supabase/migrations/` in name order, then `seed.sql`.

### 2. Edge Functions

With the [Supabase CLI](https://supabase.com/docs/guides/cli), from `backend/`:

```bash
supabase link --project-ref YOUR-PROJECT-REF
supabase secrets set SYNC_SECRET=some-long-random-string
supabase functions deploy sync-records --no-verify-jwt
supabase functions deploy scores --no-verify-jwt
supabase functions deploy notify --no-verify-jwt
```

### 3. Schedule

Put your `SYNC_SECRET` and project address into `backend/supabase/schedule.sql`, then run it in the SQL Editor. It stores the secret in Supabase Vault and creates the record-sync, weekly and notification jobs.

### 4. Sign-in

In Supabase, under **Authentication**:

1. **URL Configuration:** set Site URL to your site's address and add it under Redirect URLs.
2. **SMTP Settings:** add an email sender (a Gmail app password works). The built-in sender only reaches your own team.
3. **Email Templates:** in both *Confirm sign up* and *Magic Link*, add `<p>Your sign-in code: <b>{{ .Token }}</b></p>` so people using the Home Screen app can type the code.

Then make yourself commissioner. Sign in once on the site, and run:

```sql
insert into public.commissioners (user_id)
select id from auth.users where email = 'you@example.com';
```

### 5. Web app

Edit `web/config.js` with your Supabase URL and **anon** key (Project Settings › API). The anon key is meant to be public, because the database's security rules protect the data. Then deploy the `web/` folder to Cloudflare (Workers & Pages › upload, or connect this repo with `web` as the output folder).

## Running the league

- **Inviting friends:** open Me › Commissioner › *Who can sign in* and add each friend's email next to their manager. They open the site, go to the Me tab, and sign in with that email.
- **Vegas lines:** before each season, enter every team's preseason over/under in Me › Commissioner › *Vegas lines*. Projected and vs Vegas use them.
- **New season:** open Me › Commissioner › *Start a new season* and enter a name and the ending year (`2027-28` → `2028`). Managers, accounts and avatars carry over. Rosters start empty and unlocked; fill them in under Me › Commissioner › *Rosters*, then tap **Lock rosters**.
- **Deploying:** Cloudflare deploys from Git using `wrangler.jsonc`. Every push to `main` updates the live site. Pushing any other branch (say `trades`) creates a preview at `https://trades-nba-wins-league.jacobtdodson.workers.dev` to test on a phone before merging. Small fixes can go straight to `main`. Previews use the same Supabase backend as the live site, so their data and notifications are real.
- **Releasing an update:** change `version` in `web/config.js`, add the same version with a few notes at the top of `web/js/core/releases.js` (that's what the What's new panel shows), then commit and deploy. The version shows at the bottom of the Me tab.

## Changelog

**1.8.2**
- Fixed the Season vs Vegas and Race for 1st charts (and the weekly recap) stopping at Dec 16. The day-by-day history passed Supabase's 1,000-rows-per-request limit; the app now reads it in pages.

**1.8.1**
- NBA tab: the 🔥/🧊 legend now mentions win and losing streaks (a 5+ game streak also earns the icon), so a team like 4-6 on a 5-game skid no longer looks mislabeled.

**1.8**
- **Close finishes:** a notification when one of your teams is within 5 points with under 2:00 left in the 4th or overtime (once per game, switchable on the Me tab). Notifications now check every minute during game hours.
- **What's new** panel after each update, listing that version's changes (and any versions someone missed). Reopen it from the Me tab footer. Release notes live in `web/js/core/releases.js`.
- Each alert is claimed in the database before it's sent, so overlapping runs can't send the same alert twice.

**1.7**
- **Weekly recap:** a pill at the top of Standings shows who won last week; tap it for the full recap, with any earlier week a tap away.
- **Race for 1st** chart (wins behind the leader, day by day) on Standings and manager pages.
- **Push notifications**, opt-in from the Me tab: rank changes, your teams' tip-offs and final scores, and the Monday recap, each switchable. Commissioners are alerted if the sync stalls. On iPhone this needs the Home Screen app (iOS 16.4+).
- **Offline support:** the app opens with its last saved standings and scores and shows an Offline pill; the header turns amber when standings are 2+ hours old.
- Signing out on a device turns off that device's notifications. Losing signal no longer signs you out.

**1.6**
- Reorganized the web app's code from one large `app.js` into small modules under `web/js/` (see `web/README.md`). Nothing looks or works differently; this makes upcoming features easier and safer to add.

**1.5.3**
- Fixed the team progress bars on a manager's page disappearing for teams with very dark or very light colors (Spurs, Nuggets, Nets and others). They now switch to the team's secondary color when the main one is too close to the track, and are lightened or darkened only if neither works, in both light and dark mode.

**1.5.2**
- **Where to watch.** Games that haven't finished show their channel on the game card: the national network when there is one (ESPN, Prime Video, ABC, NBA TV), otherwise each team's local channel. Games ESPN hasn't listed a channel for show nothing.

**1.5.1**
- Fixed team rows on a manager's page (and other full-width lists) running under the side system bar on the Duo and in landscape. They now line up with the Vegas chart.
- The Season vs Vegas chart on a manager's page now runs edge to edge like the team rows above it, instead of sitting in a card.

**1.5**
- **vs Vegas.** A third Standings view ranks managers by how far ahead of or behind the preseason Vegas lines their teams are, in green or red, with each team's own +/− under its logo.
- **Smarter Projected.** Projected now keeps real wins and projects the rest of the season from a blend of each team's form and its Vegas line, so a hot start no longer means a 70-win projection, and teams that keep beating their line still get credit.
- **Season vs Vegas chart** on every manager page: the gap above or below Vegas day by day since opening night, for the whole roster or one team at a time.
- **Vegas lines** page in the Commissioner section for entering each team's preseason over/under. 2026-27 starts with DraftKings' lines from Oct 15, 2026.
- Behind the scenes: new `team_lines` and `team_daily` tables. The sync now saves each team's record every day, and its history was backfilled from ESPN back to opening night.

**1.4**
- New **NBA** tab in place of Rosters: East and West standings with seeds, games back and the managers who own each team, play-in and lottery lines, 🔥 and 🧊 for hot and cold teams (8+ or 2 or fewer wins in the last 10), an optional *More stats* row with last 10, streak and projected wins, and a strip of today's games. Live games show their clock and open the game page.
- Commissioner tools moved to a **Commissioner** section on the Me tab that only the commissioner sees: rosters and the roster lock, invites, and starting a new season.
- New **Wins / Projected** switch on Standings. Projected ranks managers by their teams' combined 82-game pace (wins ÷ games played × 82), so teams that have played different numbers of games compare fairly. In Projected mode, the numbers under each team show that team's projected wins. Your choice is remembered.
- Manager pages show each team's projected wins and the manager's projected season total.
- Fixed the bottom tab bar sometimes getting stuck in the middle of the screen after rotating the phone or switching screens on dual-screen and foldable phones.
- Behind the scenes: each team now has a conference, and the record sync also saves seed, games back, streak and last 10 (same single ESPN request).

**1.3**
- New scoreboard-style numbers (Barlow Condensed) for win totals, ranks, scores and page titles.
- Standings show how far each manager is behind first place, with the leader marked.
- Locked rosters show as a clean list of each manager's teams and records. The commissioner's edit view keeps the team pickers.
- The "My teams" filter on the Scores tab is now a small toggle beside the game count.
- Pull down on any screen to refresh it.
- Cleaner section headings, without all-caps labels.
- Fixed team records splitting across two lines on the game page.
- Larger, easier-to-read records under the standings, and softer team colors on manager pages in light mode.

**1.2.1**
- Records sync every 5 minutes during game hours (8 AM–1 AM Pacific) and hourly overnight, instead of once an hour. Finished games show up in the standings within minutes, and a missed update fixes itself quickly.

**1.2**
- Game pages: tap any game for the score by quarter, game leaders, team stats and full box scores.
- Upcoming games show season leaders, the season series and the injury report.
- Live game pages refresh every 30 seconds.
- "My teams" filter on the Scores tab, with your own manager chip highlighted on every game.
- Your row is highlighted on the Standings page when you're signed in.
- The Standings header notes how often records update and shows the time since the last update.

**1.1**
- Scores tab with live games for yesterday, today and tomorrow, showing which managers own each team.
- Team logos everywhere, with dark-mode versions.
- Light, dark or system appearance, saved per account.
- Version number and GitHub link on the Me tab.

**1.0**
- Web app with standings, manager pages, rosters, email sign-in, avatars and commissioner tools.

## Notes

- Records, scores and logos come from ESPN's public but **unofficial** feeds, which can change without notice. If a feed breaks, the app keeps the last saved records and the Scores tab shows an error.
- This is a private hobby project. It isn't affiliated with or endorsed by the NBA or ESPN, and team names and logos are trademarks of their owners.
