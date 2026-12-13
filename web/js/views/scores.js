import { BASE, KEY } from "../core/config.js";
import { h, lsGet, lsSet } from "../core/dom.js";
import { render } from "../core/render.js";
import { state, myManager, ownersOf } from "../core/state.js";
import { Avatar, Badge, SyncPill } from "../ui/components.js";

// ---- scores
export const scores = { data: null, loading: false, error: null, offset: 0, timer: null, mine: lsGet("league.scoresMine") === "1" };
// Last scores seen on this device, so the tab still shows something offline. Only today's copy is reused,
// because "Yesterday / Today / Tomorrow" would be wrong on a later day.
const SCORES_KEY = "league.scoresCache.v1";
const pacificToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()).replace(/-/g, "");
try {
  const c = JSON.parse(lsGet(SCORES_KEY) || "null");
  if (c?.data?.days?.find((d) => d.offset === 0)?.date === pacificToday()) { scores.data = c.data; scores.at = c.at; }
} catch {}
export const touchesManager = (g, m) => [g.away.abbr, g.home.abbr].some((a) => a && m.teams.includes(a));
export async function loadScores() {
  scores.loading = true;
  try {
    const res = await fetch(`${BASE}/functions/v1/scores`, { headers: { apikey: KEY, Authorization: "Bearer " + KEY } });
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || "Couldn't load scores.");
    scores.data = body; scores.error = null; scores.at = Date.now();
    lsSet(SCORES_KEY, JSON.stringify({ at: scores.at, data: body }));
  } catch (e) { scores.error = scores.data ? null : (e instanceof TypeError ? "Can't load scores right now. Check your connection and try again." : e.message); }
  scores.loading = false;
  if (["#/scores", "#/nba"].includes(location.hash || "")) render();
}
export function startScoresPolling() {
  stopScoresPolling();
  scores.timer = setInterval(() => {
    if (document.visibilityState === "visible" && location.hash === "#/scores") loadScores();
  }, 30000);
}
export function stopScoresPolling() { clearInterval(scores.timer); scores.timer = null; }

export const dayLabel = (d, offset) => {
  const dt = new Date(+d.date.slice(0, 4), +d.date.slice(4, 6) - 1, +d.date.slice(6, 8));
  return [offset === 0 ? "Today" : offset < 0 ? "Yesterday" : "Tomorrow",
          dt.toLocaleDateString([], { weekday: "short", month: "numeric", day: "numeric" })];
};
export function GameSide(sd, game, me = null) {
  const team = sd.abbr && state.teams[sd.abbr];
  const owners = ownersOf(sd.abbr);
  const final = game.state === "post", dim = final && !sd.winner;
  return h("div", { class: "gside" + (dim ? " dim" : "") },
    Badge(team, sd.abbr || sd.espnAbbr, { w: 52, hgt: 42, stripe: 4, fs: 12 }),
    h("div", { class: "gname" },
      h("div", { class: "gt" }, sd.name, sd.record ? h("span", { class: "grec" }, " " + sd.record) : null),
      owners.length
        ? h("div", { class: "owners" }, owners.map(([m, n]) =>
            h("span", { class: "owner" + (me && m.id === me.id ? " me" : ""), title: me && m.id === me.id ? "Your team" : null },
              Avatar(m.name, m.color, 16), m.name + (n > 1 ? " ×" + n : ""))))
        : null),
    h("div", { class: "gscore num" + (final && sd.winner ? " win" : "") }, sd.score == null ? "" : sd.score));
}
// Where to watch: national networks if any, otherwise each team's first local channel (TV before streaming).
export function tvText(g) {
  const tv = g.tv || {};
  if ((tv.national || []).length) return tv.national.slice(0, 2).join(" · ");
  return [["away", g.away], ["home", g.home]]
    .filter(([k]) => (tv[k] || []).length)
    .map(([k, sd]) => `${sd.abbr || sd.espnAbbr} ${tv[k][0]}`)
    .join(" · ");
}
export function GameCard(g, me = null) {
  const live = g.state === "in";
  const status = g.state === "pre"
    ? new Date(g.start).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : g.detail || (g.state === "post" ? "Final" : "Live");
  const mine = [g.away, g.home].some((s) => ownersOf(s.abbr).length);
  const tv = g.state === "post" ? "" : tvText(g);
  return h("a", { class: "game" + (live ? " live" : "") + (mine ? "" : " nomine"), href: "#/game/" + encodeURIComponent(g.id), "aria-label": `${g.away.name} at ${g.home.name}, ${status}${tv ? ", on " + tv : ""}. Open game details` },
    h("div", { class: "gstatus" }, live ? h("i", { class: "pulse" }) : null, h("span", {}, status),
      tv ? h("span", { class: "gtv", title: tv }, tv) : null),
    GameSide(g.away, g, me), GameSide(g.home, g, me));
}
export function ScoresView() {
  const root = h("div", {}, h("div", { class: "pagehead" }, h("h1", {}, "Scores")));
  const pad = h("div", { class: "pad", style: "margin-top:10px" });
  root.append(pad);
  if (!scores.data) {
    pad.append(scores.error
      ? h("div", { class: "card" }, h("p", { class: "err" }, scores.error), h("button", { class: "btn", onclick: loadScores }, "Try again"))
      : h("p", { class: "muted", style: "text-align:center;padding:40px 0" }, "Loading scores…"));
    return root;
  }
  const days = scores.data.days;
  const seg = h("div", { class: "seg", role: "tablist" }, days.map((d) => {
    const [name, date] = dayLabel(d, d.offset);
    return h("button", { role: "tab", "aria-selected": String(d.offset === scores.offset), class: d.offset === scores.offset ? "on" : "",
      onclick: () => { scores.offset = d.offset; render(); } }, h("b", {}, name), h("small", {}, date));
  }));
  pad.append(seg);
  const day = days.find((d) => d.offset === scores.offset) || days[0];
  const me = myManager();
  const filtering = !!me && scores.mine;
  const shown = filtering ? day.games.filter((g) => touchesManager(g, me)) : day.games;
  const liveN = shown.filter((g) => g.state === "in").length;
  const countText = `${shown.length} game${shown.length === 1 ? "" : "s"}` + (liveN ? `, ${liveN} live` : "");
  pad.append(h("div", { class: "statusline" },
    h("span", { class: "note" }, day.games.length ? countText : ""),
    me ? h("button", { class: "chiptoggle" + (scores.mine ? " on" : ""), "aria-pressed": String(scores.mine),
      onclick: () => { scores.mine = !scores.mine; lsSet("league.scoresMine", scores.mine ? "1" : null); render(); } },
      scores.mine ? "✓ My teams" : "My teams") : null));
  if (day.error) pad.append(h("p", { class: "err" }, "Couldn't load this day: " + day.error));
  else if (!day.games.length) pad.append(h("div", { class: "card muted", style: "text-align:center" }, "No games scheduled."));
  else if (!shown.length) pad.append(h("div", { class: "card muted", style: "text-align:center" },
    "None of your teams play " + (scores.offset === 0 ? "today." : scores.offset < 0 ? "yesterday." : "tomorrow.")));
  shown.forEach((g) => pad.append(GameCard(g, me)));
  pad.append(h("div", { class: "pillwrap" }, SyncPill("Updates every 30 seconds", scores.at),
    h("p", { class: "note" }, "Times are in your time zone.")));
  return root;
}

export function todaysGames() { return scores.data?.days?.find((d) => d.offset === 0)?.games || []; }
export function gameFor(abbr) { return todaysGames().find((g) => g.away.abbr === abbr || g.home.abbr === abbr); }
