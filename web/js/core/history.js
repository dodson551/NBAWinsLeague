// Day-by-day league history built from team_daily. A team only has a row on days it played,
// so each team's last known numbers carry forward to the days in between.
import { state } from "./state.js";

// The league runs on US Pacific dates (a late game still counts for that evening).
export function pacificDay(d = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}
export function addDays(day, n) {
  const d = new Date(day + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const weekday = (day) => new Date(day + "T12:00:00Z").getUTCDay(); // 0 = Sunday
export const fmtDay = (day, opts = { month: "short", day: "numeric" }) =>
  new Date(day + "T12:00:00Z").toLocaleDateString([], { ...opts, timeZone: "UTC" });

let cache = { daily: null, managers: null, value: null };

// { days: ["2026-10-20", ...], team: Map(abbr -> [{wins, games}] per day) }, recomputed only when data changes.
export function history() {
  if (cache.daily === state.daily && cache.managers === state.managers && cache.value) return cache.value;
  const rows = state.daily || [];
  if (!rows.length) return (cache = { daily: state.daily, managers: state.managers, value: null }).value;
  const first = rows[0].day, last = rows[rows.length - 1].day;
  const days = [];
  for (let d = first; d <= last; d = addDays(d, 1)) days.push(d);
  const byTeam = new Map();
  for (const r of rows) {
    if (!byTeam.has(r.team_abbr)) byTeam.set(r.team_abbr, new Map());
    byTeam.get(r.team_abbr).set(r.day, r);
  }
  const team = new Map();
  for (const [abbr, m] of byTeam) {
    let cur = { wins: 0, games: 0 };
    team.set(abbr, days.map((d) => (cur = m.has(d) ? { wins: m.get(d).wins, games: m.get(d).games } : cur)));
  }
  const value = { days, team };
  cache = { daily: state.daily, managers: state.managers, value };
  return value;
}

// A team's numbers at the end of a day: { wins, games }. Days before the history count as 0-0.
export function teamOn(abbr, day) {
  const H = history();
  if (!H || !abbr || day < H.days[0]) return { wins: 0, games: 0 };
  const i = Math.min(H.days.length - 1, H.days.indexOf(day) >= 0 ? H.days.indexOf(day) : H.days.length - 1);
  return H.team.get(abbr)?.[i] || { wins: 0, games: 0 };
}

// A manager's total wins at the end of a day (a team on the roster twice counts twice).
export const managerOn = (m, day) => m.teams.reduce((s, a) => s + (a ? teamOn(a, day).wins : 0), 0);

// Competition ranking (1, 2, 2, 4) of managers by total at the end of a day: Map(id -> rank).
export function ranksOn(day) {
  const totals = state.managers.map((m) => [m.id, managerOn(m, day)]);
  return new Map(totals.map(([id, t]) => [id, 1 + totals.filter(([, o]) => o > t).length]));
}
