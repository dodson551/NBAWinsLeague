// The league data every screen reads, and the code that loads it from Supabase.
import { req, rest, session } from "./api.js";
import { THEMES, theme, applyTheme } from "./theme.js";
import { toast } from "./dom.js";
import { render } from "./render.js";

// ---------------------------------------------------------------- state
export const state = {
  loading: true, error: null, season: null, teams: {}, managers: [], records: {}, prev: {},
  profiles: [], user: null, isCommish: false, invites: []
};
export const profileOf = (name) => state.profiles.find((p) => p.manager_name === name);
export const winsOf = (abbr) => (abbr && state.records[abbr]?.wins) || 0;
export const totalOf = (m) => m.teams.reduce((s, a) => s + winsOf(a), 0);
export const myProfile = () => state.user && state.profiles.find((p) => p.user_id === state.user.id);

export const lastUpdated = () => {
  const t = Object.values(state.records).map((r) => Date.parse(r.updated_at)).filter(Number.isFinite);
  return t.length ? new Date(Math.max(...t)) : null;
};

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
    try {
      const [lines, daily] = await Promise.all([
        rest(`team_lines?season_id=${sid}&select=team_abbr,win_total`),
        rest(`team_daily?season_id=${sid}&select=day,team_abbr,wins,games&order=day.asc`)
      ]);
      state.lines = Object.fromEntries(lines.map((l) => [l.team_abbr, Number(l.win_total)]));
      state.daily = daily;
    } catch { state.lines = {}; state.daily = []; }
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
    state.error = null;
  } catch (e) { state.error = e.message; }
  state.loading = false;
}

export async function loadUser() {
  if (!session) { state.user = null; state.isCommish = false; state.invites = []; return; }
  try {
    const u = await req("/auth/v1/user");
    state.user = { id: u.id, email: u.email };
    const saved = u.user_metadata?.theme;
    if (THEMES.includes(saved) && saved !== theme) applyTheme(saved);
    try { await rest("rpc/claim_profile", { method: "POST", body: {} }); } catch (e) { toast(e.message, true); }
    const c = await rest("commissioners?select=user_id");
    state.isCommish = c.length > 0;
    if (state.isCommish) state.invites = await rest("invites?select=*&order=created_at.asc");
  } catch { state.user = null; state.isCommish = false; }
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
