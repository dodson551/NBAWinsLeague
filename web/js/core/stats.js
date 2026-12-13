// League math: projections, Vegas comparisons, standings and team form.
import { state, winsOf, totalOf } from "./state.js";

// 82-game pace: what a team's (or a roster's) current win rate adds up to over a full season.
export const SEASON_GAMES = 82;
export function paceExact(abbr) {
  const r = abbr && state.records[abbr];
  const gp = r ? r.wins + r.losses : 0;
  return gp ? (r.wins / gp) * SEASON_GAMES : null;
}
// Projected: real wins so far, plus the games left at a blended win rate.
// The blend starts at Vegas's preseason rate and shifts toward the team's actual rate as games pile up:
// the line counts as VEGAS_WEIGHT games of evidence (after 20 games it's 50/50).
export const VEGAS_WEIGHT = 20;
export function projExact(abbr) {
  const r = abbr && state.records[abbr], line = abbr && state.lines?.[abbr];
  if (!r) return null;
  const gp = r.wins + r.losses;
  if (line == null) return paceExact(abbr);
  const rate = (r.wins + (line / SEASON_GAMES) * VEGAS_WEIGHT) / (gp + VEGAS_WEIGHT);
  return r.wins + rate * Math.max(0, SEASON_GAMES - gp);
}
// vs Vegas: actual wins minus what the preseason line expected by now.
export function vegasExact(abbr) {
  const r = abbr && state.records[abbr], line = abbr && state.lines?.[abbr];
  if (!r || line == null) return null;
  return r.wins - (line / SEASON_GAMES) * (r.wins + r.losses);
}
export const paceOf = (abbr) => { const p = projExact(abbr); return p == null ? null : Math.round(p); };
export const paceTotalOf = (m) => Math.round(m.teams.reduce((s, a) => s + (projExact(a) ?? 0), 0));
export const vegasTotalOf = (m) => Math.round(m.teams.reduce((s, a) => s + (vegasExact(a) ?? 0), 0) * 10) / 10;
export const signed = (n) => (n > 0 ? "+" : n < 0 ? "−" : "") + Math.abs(n).toFixed(1);
export const signClass = (n) => (n > 0.05 ? "up" : n < -0.05 ? "down" : "");

export function standings(mode = "wins") {
  const totals = state.managers.map((m) => ({ m, total: mode === "pace" ? paceTotalOf(m) : mode === "vegas" ? vegasTotalOf(m) : totalOf(m) }));
  return totals.map((x, i) => ({ ...x, i }))
    .sort((a, b) => b.total - a.total || a.i - b.i)
    .map(({ m, total }) => {
      const rank = 1 + totals.filter((o) => o.total > total).length;
      const tied = totals.filter((o) => o.total === total).length > 1;
      const p = mode !== "wins" ? null : state.prev[m.id];
      return { manager: m, total, rank, tied, delta: mode !== "wins" ? undefined : (p == null ? null : p - rank),
               label: (tied ? "T-" : "") + rank };
    });
}

// 🔥 8+ wins in the last 10 or a 5+ game win streak; 🧊 2 or fewer, or a 5+ game losing streak.
export function formOf(r) {
  if (!r) return null;
  const w10 = parseInt(r.l10, 10), m = /^([WL])(\d+)$/.exec(r.streak || "");
  if ((Number.isFinite(w10) && w10 >= 8) || (m && m[1] === "W" && +m[2] >= 5)) return "hot";
  if ((Number.isFinite(w10) && w10 <= 2) || (m && m[1] === "L" && +m[2] >= 5)) return "cold";
  return null;
}
