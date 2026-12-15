# NBA Wins League (web app)

Static site: no build step. Deploy this folder as-is.

## Code layout

`index.html` loads `config.js`, then `js/main.js` as an ES module. Modules import each other directly, so there's nothing to compile.

```
js/
  main.js            router (which screen to draw), startup, global listeners
  core/
    config.js        values from config.js (Supabase URL and key, title, version)
    dom.js           h() element builder, toast(), safe localStorage
    render.js        render(): redraw the current screen (main.js plugs in the router)
    theme.js         light / dark / system
    api.js           session, token refresh, req() and rest() for Supabase
    state.js         league data, load() and loadUser(), small lookups, saved copy for offline
    history.js       day-by-day totals from team_daily (carries each team forward between games)
    recap.js         weekly recap numbers (Monday to Sunday, Pacific)
    push.js          push notifications: turn on/off, per-kind settings, test send
    sw.js            registers the service worker
    releases.js      release notes for the "What's new" panel (add an entry with each version)
    stats.js         projections, vs Vegas, standings, hot/cold form
    gestures.js      pull to refresh, re-pinning fixed bars after rotation
  ui/
    colors.js        team colors that stay readable on both themes
    components.js    avatars, team badges, header, footer, "updated X ago" pills
    race.js          "Race for 1st" / "Wins behind 1st" chart
    whatsnew.js      "What's new" panel (once after an update, and from the Me tab footer)
  views/
    standings.js     Standings tab
    manager.js       a manager's page and the Season vs Vegas chart
    scores.js        Scores tab (and the scores data the NBA tab reuses)
    nba.js           NBA tab
    recap.js         weekly recap pill (Standings header) and page (#/recap)
    game.js          game page
    me.js            Me tab, sign in, appearance, profile photo
    admin.js         commissioner screens: rosters, invites, Vegas lines, new season
```

`sw.js` (next to index.html) is the service worker: it keeps the app's files for offline use (network first, so deploys show up right away) and shows push notifications.

**Releasing:** bump `version` in `config.js` and add the same version at the top of `js/core/releases.js` with a few short notes. Everyone sees them once, the first time they open the app after the update (people who missed several versions see each one). A brand-new phone skips the panel.

To add a screen: write a function in `views/` that returns an element, then add a route for it in `render()` in `main.js`.

Cloudflare Pages: Workers & Pages > Create > Pages > Upload assets > drop this folder (or the zip).
Build command: none. Output directory: this folder.

After the first deploy, in Supabase (Authentication):
1. URL Configuration: set Site URL to your Pages address (https://YOUR-PROJECT.pages.dev) and add it under Redirect URLs.
2. Email Templates > Magic Link: add the code so Home Screen users can type it:
   <p>Your sign-in code: <b>{{ .Token }}</b></p>
   (keep the existing {{ .ConfirmationURL }} link)
3. (Optional) Add an SMTP provider. Supabase's built-in email sender is limited to a few emails per hour.
