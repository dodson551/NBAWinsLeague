// Weekly recap numbers. A league week runs Monday through Sunday (Pacific), matching the Monday
// snapshots. Everything comes from the day-by-day history, so any past week can be recapped.
import { state } from "./state.js";
import { SEASON_GAMES } from "./stats.js";
import { history, teamOn, managerOn, addDays, weekday, pacificDay } from "./history.js";

// Every completed week in the history, newest first: [{ start: Monday, end: Sunday }].
export function recapWeeks() {
  const H = history();
  if (!H) return [];
  const today = pacificDay();
  // The most recent Sunday that's over (yesterday or earlier).
  let end = addDays(today, -1);
  while (weekday(end) !== 0) end = addDays(end, -1);
  const weeks = [];
  for (; end >= H.days[0]; end = addDays(end, -7)) weeks.push({ start: addDays(end, -6), end });
  return weeks;
}

export function recapFor(week) {
  const before = addDays(week.start, -1);
  const rank = (day) => {
    const t = state.managers.map((m) => [m.id, managerOn(m, day)]);
    return new Map(t.map(([id, v]) => [id, 1 + t.filter(([, o]) => o > v).length]));
  };
  const rBefore = rank(before), rAfter = rank(week.end);
  const teamWeek = (abbr) => {
    const a = teamOn(abbr, before), b = teamOn(abbr, week.end);
    const w = b.wins - a.wins, g = b.games - a.games;
    const line = state.lines?.[abbr];
    return { abbr, w, l: g - w, g, vegas: line == null ? null : w - (line / SEASON_GAMES) * g };
  };
  const managers = state.managers.map((m) => {
    const teams = m.teams.filter(Boolean).map(teamWeek);
    const w = teams.reduce((s, t) => s + t.w, 0), g = teams.reduce((s, t) => s + t.g, 0);
    const hasLines = teams.some((t) => t.vegas != null);
    return { m, w, l: g - w, g, vegas: hasLines ? teams.reduce((s, t) => s + (t.vegas ?? 0), 0) : null,
             rank: rAfter.get(m.id), was: rBefore.get(m.id), total: managerOn(m, week.end) };
  }).sort((a, b) => b.w - a.w || a.l - b.l || a.rank - b.rank);

  const drafted = [...new Set(state.managers.flatMap((m) => m.teams.filter(Boolean)))].map(teamWeek).filter((t) => t.g > 0);
  const pct = (t) => t.w / t.g;
  const byPct = [...drafted].sort((a, b) => pct(b) - pct(a) || b.w - a.w);
  const best = byPct[0] || null, worst = byPct.at(-1) || null;
  const withLines = managers.filter((x) => x.vegas != null).sort((a, b) => b.vegas - a.vegas);
  const movers = managers.filter((x) => x.was != null && x.rank !== x.was).sort((a, b) => Math.abs(b.was - b.rank) - Math.abs(a.was - a.rank));
  return { week, managers, best, worst: worst && worst !== best ? worst : null,
           vegasUp: withLines[0] || null, vegasDown: withLines.length > 1 ? withLines.at(-1) : null, movers,
           quiet: managers.every((x) => x.g === 0) };
}

export const ordinal = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");
