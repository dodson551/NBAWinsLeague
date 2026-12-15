// Pure helpers for the close-game alert (no imports, so they can be tested on their own).

export const CLOSE_MARGIN = 5;        // points
export const CLOSE_SECONDS = 120;     // game clock left in the 4th quarter or overtime

type Side = { abbr: string | null; short: string; name: string; score: number | null };
type LiveGame = { state: string; period: number; clock: number; away: Side; home: Side };

export function isCloseFinish(g: LiveGame): boolean {
  return g.state === "in" && g.period >= 4 && g.clock > 0 && g.clock <= CLOSE_SECONDS
    && g.away.score != null && g.home.score != null && Math.abs(g.away.score - g.home.score) <= CLOSE_MARGIN;
}

// Title and body for a manager who owns one (or both) of the teams.
export function closeText(g: LiveGame, owned: string[]): { title: string; body: string } {
  const left = g.clock >= 60 ? `${Math.floor(g.clock / 60)}:${String(Math.floor(g.clock % 60)).padStart(2, "0")}` : `${Math.ceil(g.clock)} sec`;
  const when = g.period === 4 ? "4th quarter" : g.period === 5 ? "overtime" : `${g.period - 4}OT`;
  const both = owned.includes(g.away.abbr!) && owned.includes(g.home.abbr!);
  if (both) return { title: `Close one: ${g.away.short} ${g.away.score}, ${g.home.short} ${g.home.score}`, body: `${left} left in the ${when} · You have both teams` };
  const mine = owned.includes(g.away.abbr!) ? g.away : g.home;
  const opp = mine === g.away ? g.home : g.away;
  const ms = mine.score!, os = opp.score!;
  const title = ms === os ? `${mine.short} are tied ${ms}–${os} with ${left} left` : `${mine.short} ${ms > os ? "lead" : "trail"} ${ms}–${os} with ${left} left`;
  return { title, body: `${mine === g.away ? "at" : "vs"} ${opp.name} · ${when}` };
}
