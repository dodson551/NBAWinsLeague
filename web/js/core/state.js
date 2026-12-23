// The league data every screen reads, and the code that loads it from Supabase.
import { req, rest, session } from "./api.js";
import { THEMES, theme, applyTheme } from "./theme.js";
import { toast } from "./dom.js";
import { render } from "./render.js";

// ---------------------------------------------------------------- state
export const state = {
  loading: true, error: null, season: null, teams: {}, managers: [], records: {}, prev: {},
  profiles: [], user: null, isCommish: false, invites: [], offline: false, loadedAt: null
};
export const profileOf = (name) => state.profiles.find((p) => p.manager_name === name);
export const winsOf = (abbr) => (abbr && state.records[abbr]?.wins) || 0;
export const totalOf = (m) => m.teams.reduce((s, a) => s + winsOf(a), 0);
export const myProfile = () => state.user && state.profiles.find((p) => p.user_id === state.user.id);

export const lastUpdated = () => {
  const t = Object.values(state.records).map((r) => Date.parse(r.updated_at)).filter(Number.isFinite);
  return t.length ? new Date(Math.max(...t)) : null;
};

// The last data that loaded, kept on this device so the app opens instantly and still works offline.
const CACHE_KEY = "league.cache.v1", USER_KEY = "league.userCache.v1";
export const isNetworkError = (e) => e instanceof TypeError || e?.name === "TypeError";

function applyData({ season, teams, managers, records, snaps, profiles, lines, daily }) {
  state.lines = Object.fromEntries((lines || []).map((l) => [l.team_abbr, Number(l.win_total)]));
  state.daily = daily || [];
  state.season = season;
  state.teams = Object.fromEntries(teams.map((t) => [t.abbr, t]));
  state.managers = managers.map((m) => {
    const slots = Array(5).fill(null);
    for (const s of m.roster_slots) if (s.slot >= 1 && s.slot <= 5) slots[s.slot - 1] = s.team_abbr;
    return { id: m.id, name: m.name, color: m.color, sort: m.sort_order, teams: slots };
  });
  state.records = Object.fromEntries(records.map((r) => [r.team_abbr,
    { ...r, gb: r.games_back == null ? null : Number(r.games_back), l10: r.last_ten }]));
  const latest = Math.max(0, ...snaps.map((s) => s.week));
  state.prev = Object.fromEntries(snaps.filter((s) => s.week === latest).map((s) => [s.manager_id, s.rank]));
  state.profiles = profiles;
}

// Show the saved copy right away (before the network answers). Returns true if there was one.
export function loadCached() {
  try {
    const c = JSON.parse(localStorage.getItem(CACHE_KEY) || "null");
    if (!c?.data?.season) return false;
    applyData(c.data);
    state.loadedAt = c.at;
    state.loading = false;
    if (session) {
      const u = JSON.parse(localStorage.getItem(USER_KEY) || "null");
      if (u?.user) { state.user = u.user; state.isCommish = !!u.isCommish; }
    }
    return true;
  } catch { return false; }
}

// Supabase returns at most 1000 rows per request, so read long tables page by page.
async function restAll(path, page = 1000) {
  const rows = [];
  for (let offset = 0; ; offset += page) {
    const part = await rest(`${path}&limit=${page}&offset=${offset}`);
    rows.push(...part);
    if (part.length < page) return rows;
  }
}

export async function load() {
  state.loading = true;
  try {
    const seasons = await rest("seasons?is_current=eq.true&select=*");
    const season = seasons[0];
    if (!season) throw new Error("No season is set up yet.");
    const sid = "eq." + season.id;
    const [teams, managers, records, snaps, profiles] = await Promise.all([
      rest("teams?select=*"),
      rest(`managers?season_id=${sid}&select=id,name,color,sort_order,roster_slots(slot,team_abbr)&order=sort_order.asc`),
      rest(`team_records?season_id=${sid}&select=team_abbr,wins,losses,updated_at,seed,games_back,streak,last_ten`),
      rest(`weekly_snapshots?season_id=${sid}&select=week,manager_id,rank&order=week.desc&limit=60`),
      rest("profiles?select=manager_name,avatar_url,user_id")
    ]);
    // Vegas lines and day-by-day history (optional: the app works without them).
    let lines = [], daily = [];
    try {
      [lines, daily] = await Promise.all([
        rest(`team_lines?season_id=${sid}&select=team_abbr,win_total`),
        restAll(`team_daily?season_id=${sid}&select=day,team_abbr,wins,games&order=day.asc,team_abbr.asc`)
      ]);
    } catch { lines = []; daily = []; }
    const data = { season, teams, managers, records, snaps, profiles, lines, daily };
    applyData(data);
    state.error = null; state.offline = false; state.loadedAt = Date.now();
    try { localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), data })); } catch {}
  } catch (e) {
    // Offline (or Supabase unreachable) with data already on screen: keep showing it.
    if (isNetworkError(e) && state.managers.length) state.offline = true;
    else state.error = isNetworkError(e) ? "Can't reach the league right now. Check your connection and try again." : e.message;
  }
  state.loading = false;
}

export async function loadUser() {
  if (!session) { state.user = null; state.isCommish = false; state.invites = []; return; }
  try {
    const u = await req("/auth/v1/user");
    state.user = { id: u.id, email: u.email };
    const saved = u.user_metadata?.theme;
    if (THEMES.includes(saved) && saved !== theme) applyTheme(saved);
    try { await rest("rpc/claim_profile", { method: "POST", body: {} }); } catch (e) { if (!isNetworkError(e)) toast(e.message, true); }
    const c = await rest("commissioners?select=user_id");
    state.isCommish = c.length > 0;
    if (state.isCommish) state.invites = await rest("invites?select=*&order=created_at.asc");
    try { localStorage.setItem(USER_KEY, JSON.stringify({ user: state.user, isCommish: state.isCommish })); } catch {}
  } catch (e) {
    // Offline: stay signed in with what we knew last time.
    if (isNetworkError(e) && state.user) return;
    state.user = null; state.isCommish = false;
  }
}

export async function reloadAll() { await load(); await loadUser(); await load(); render(); }

// The signed-in manager, when their account is linked.
export const myManager = () => { const p = myProfile(); return p ? state.managers.find((m) => m.name === p.manager_name) : null; };

export function ownersOf(abbr) {
  if (!abbr) return [];
  const counts = new Map();
  for (const m of state.managers) for (const a of m.teams) if (a === abbr) counts.set(m, (counts.get(m) || 0) + 1);
  return [...counts.entries()];
}
