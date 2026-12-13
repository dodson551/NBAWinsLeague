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
    state.js         league data, load() and loadUser(), small lookups
    stats.js         projections, vs Vegas, standings, hot/cold form
    gestures.js      pull to refresh, re-pinning fixed bars after rotation
  ui/
    colors.js        team colors that stay readable on both themes
    components.js    avatars, team badges, header, footer, "updated X ago" pills
  views/
    standings.js     Standings tab
    manager.js       a manager's page and the Season vs Vegas chart
    scores.js        Scores tab (and the scores data the NBA tab reuses)
    nba.js           NBA tab
    game.js          game page
    me.js            Me tab, sign in, appearance, profile photo
    admin.js         commissioner screens: rosters, invites, Vegas lines, new season
```

To add a screen: write a function in `views/` that returns an element, then add a route for it in `render()` in `main.js`.

Cloudflare Pages: Workers & Pages > Create > Pages > Upload assets > drop this folder (or the zip).
Build command: none. Output directory: this folder.

After the first deploy, in Supabase (Authentication):
1. URL Configuration: set Site URL to your Pages address (https://YOUR-PROJECT.pages.dev) and add it under Redirect URLs.
2. Email Templates > Magic Link: add the code so Home Screen users can type it:
   <p>Your sign-in code: <b>{{ .Token }}</b></p>
   (keep the existing {{ .ConfirmationURL }} link)
3. (Optional) Add an SMTP provider. Supabase's built-in email sender is limited to a few emails per hour.
