import { BASE, KEY } from "../core/config.js";
import { h } from "../core/dom.js";
import { render } from "../core/render.js";
import { state, ownersOf } from "../core/state.js";
import { Avatar, Badge, SyncPill } from "../ui/components.js";

// The tab a game page was opened from (Scores or NBA), so "back" returns there. Set by the router.
export const nav = { gameFrom: "scores" };

// ---- game page
export const game = { id: null, data: null, error: null, loading: false, tab: 0, timer: null };
export async function loadGame(id) {
  if (game.id !== id) { game.id = id; game.data = null; game.error = null; game.tab = 0; }
  game.loading = true;
  try {
    const res = await fetch(`${BASE}/functions/v1/scores?game=${encodeURIComponent(id)}`, { headers: { apikey: KEY, Authorization: "Bearer " + KEY } });
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || "Couldn't load this game.");
    if (game.id === id) { game.data = body; game.error = null; game.at = Date.now(); }
  } catch (e) { if (game.id === id && !game.data) game.error = e.message; }
  game.loading = false;
  if (location.hash === "#/game/" + encodeURIComponent(id)) render();
}
export function startGamePolling() {
  stopGamePolling();
  game.timer = setInterval(() => {
    if (document.visibilityState === "visible" && game.data?.state === "in" && location.hash.startsWith("#/game/")) loadGame(game.id);
  }, 30000);
}
export function stopGamePolling() { clearInterval(game.timer); game.timer = null; }

export function GameHeaderSide(t, d) {
  const team = t.abbr && state.teams[t.abbr];
  const final = d.state === "post", dim = final && !t.winner;
  return h("div", { class: "gside big" + (dim ? " dim" : "") },
    Badge(team, t.abbr || t.espnAbbr, { w: 60, hgt: 52, stripe: 5, fs: 14 }),
    h("div", { class: "gname" },
      h("div", { class: "gt" }, t.name, t.record ? h("span", { class: "grec" }, " " + t.record) : null),
      (() => { const o = ownersOf(t.abbr); return o.length ? h("div", { class: "owners" }, o.map(([m, n]) =>
        h("span", { class: "owner" }, Avatar(m.name, m.color, 16), m.name + (n > 1 ? " ×" + n : "")))) : null; })()),
    h("div", { class: "gscore num" + (final && t.winner ? " win" : "") }, t.score == null ? "" : t.score));
}
export const section = (title, ...kids) => h("section", { class: "gsec" }, h("h2", {}, title), ...kids);

export function LineScore(d) {
  const n = Math.max(...d.teams.map((t) => t.linescores.length));
  if (!n) return null;
  const heads = Array.from({ length: n }, (_, i) => (i < 4 ? `Q${i + 1}` : n === 5 && i === 4 ? "OT" : `OT${i - 3}`));
  return section("Score by quarter", h("div", { class: "tablewrap" }, h("table", { class: "lines num" },
    h("thead", {}, h("tr", {}, h("th", {}, ""), heads.map((x) => h("th", {}, x)), h("th", {}, "T"))),
    h("tbody", {}, d.teams.map((t) => h("tr", {},
      h("th", {}, t.abbr || t.espnAbbr),
      heads.map((_, i) => h("td", {}, t.linescores[i] ?? "")),
      h("td", { class: "tot" }, t.score ?? "")))))));
}

export function Leaders(d) {
  if (!d.leaders.length) return null;
  const [away, home] = d.teams;
  const pick = (t) => d.leaders.find((l) => l.abbr && l.abbr === t.abbr) || { cats: [] };
  const A = pick(away), H = pick(home);
  const names = [...new Set([...A.cats, ...H.cats].map((c) => c.name))];
  const cell = (c, align) => c ? h("div", { class: "lead " + align },
    h("b", { class: "num" }, c.value), h("div", {}, c.player), h("small", {}, c.summary)) : h("div", {});
  return section(d.state === "pre" ? "Season leaders" : "Game leaders",
    h("div", { class: "leaders" },
      h("div", { class: "lhead" }, h("span", {}, away.abbr || away.espnAbbr), h("span", {}), h("span", {}, home.abbr || home.espnAbbr)),
      names.map((nm) => h("div", { class: "lrow" },
        cell(A.cats.find((c) => c.name === nm), "l"),
        h("div", { class: "lcat" }, nm),
        cell(H.cats.find((c) => c.name === nm), "r")))));
}

export function TeamStats(d) {
  if (d.state === "pre" || !d.teamStats) return null;
  const ts = d.teamStats;
  const rows = ts.labels.map((l, i) => [l, ts.away[i], ts.home[i]]).filter(([, a, b]) => a || b);
  if (!rows.length) return null;
  const [away, home] = d.teams;
  return section("Team stats", h("div", { class: "tstats num" },
    h("div", { class: "trow2 head" }, h("span", {}, away.abbr || away.espnAbbr), h("span", {}), h("span", {}, home.abbr || home.espnAbbr)),
    rows.map(([l, a, b]) => h("div", { class: "trow2" }, h("span", {}, a), h("span", { class: "lbl" }, l), h("span", {}, b)))));
}

export function BoxScore(d) {
  if (!d.box.length) return null;
  const order = d.teams.map((t) => d.box.find((b) => b.abbr && b.abbr === t.abbr)).filter(Boolean);
  const boxes = order.length ? order : d.box;
  const cur = boxes[Math.min(game.tab, boxes.length - 1)];
  const tabs = h("div", { class: "seg two", role: "tablist" }, boxes.map((b, i) =>
    h("button", { role: "tab", "aria-selected": String(b === cur), class: b === cur ? "on" : "", onclick: () => { game.tab = i; render(); } },
      h("b", {}, (b.abbr && state.teams[b.abbr]?.name) || b.abbr || "Team"))));
  const cols = cur.labels.length;
  const starters = cur.players.filter((p) => p.starter), bench = cur.players.filter((p) => !p.starter);
  const prow = (p) => h("tr", { class: p.dnp ? "dnp" : "" },
    h("th", { scope: "row" }, h("span", { class: "pn" }, p.short), p.pos ? h("span", { class: "pp" }, " " + p.pos) : null),
    p.dnp ? h("td", { colspan: cols, class: "reason" }, p.reason ? p.reason.toLowerCase().replace(/^\w/, (c) => c.toUpperCase()) : "Did not play")
          : p.stats.map((v) => h("td", {}, v)));
  const group = (label) => h("tr", { class: "grp" }, h("th", { scope: "row" }, label), h("td", { colspan: cols }));
  return section("Box score", tabs, h("div", { class: "tablewrap" }, h("table", { class: "box num" },
    h("thead", {}, h("tr", {}, h("th", {}, "Player"), cur.labels.map((l) => h("th", {}, l)))),
    h("tbody", {},
      starters.length ? group("Starters") : null, starters.map(prow),
      bench.length ? group("Bench") : null, bench.map(prow),
      cur.totals.some((x) => x) ? h("tr", { class: "totals" }, h("th", { scope: "row" }, "Totals"), cur.totals.map((v) => h("td", {}, v))) : null))));
}

export function Preview(d) {
  if (d.state !== "pre") return null;
  const parts = [];
  if (d.series) parts.push(section("Season series", h("p", { class: "plain" }, d.series)));
  const injOrder = [...d.injuries].sort((a, b) => d.teams.findIndex((t) => t.abbr === a.abbr) - d.teams.findIndex((t) => t.abbr === b.abbr));
  if (injOrder.length) parts.push(section("Injury report", injOrder.map((t) =>
    h("div", { class: "inj" }, h("h3", {}, (t.abbr && state.teams[t.abbr]?.name) || t.abbr || "Team"),
      t.items.map((i) => h("div", { class: "injrow" }, h("span", {}, i.name),
        h("span", { class: "muted" }, [i.status, i.detail].filter(Boolean).join(" · "))))))));
  return parts;
}

export function GameView(id) {
  const root = h("div", {}, h("div", { class: "pagehead", style: "padding-bottom:12px" }, h("a", { class: "back", href: nav.gameFrom === "nba" ? "#/nba" : "#/scores" }, nav.gameFrom === "nba" ? "‹ NBA" : "‹ Scores")));
  const pad = h("div", { class: "pad" });
  root.append(pad);
  const d = game.id === id ? game.data : null;
  if (!d) {
    pad.append(game.error && game.id === id
      ? h("div", { class: "card" }, h("p", { class: "err" }, game.error), h("button", { class: "btn", onclick: () => loadGame(id) }, "Try again"))
      : h("p", { class: "muted", style: "text-align:center;padding:40px 0" }, "Loading game…"));
    return root;
  }
  const live = d.state === "in";
  const status = d.state === "pre"
    ? new Date(d.start).toLocaleString([], { weekday: "short", month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" })
    : d.detail || (d.state === "post" ? "Final" : "Live");
  pad.append(h("div", { class: "game head" + (live ? " live" : "") },
    h("div", { class: "gstatus" }, live ? h("i", { class: "pulse" }) : null, h("span", {}, status)),
    d.teams.map((t) => GameHeaderSide(t, d)),
    d.venue ? h("div", { class: "venue" }, d.venue) : null));
  pad.append(...[LineScore(d), Leaders(d), TeamStats(d), BoxScore(d), Preview(d)].flat().filter(Boolean));
  if (d.state !== "pre" && d.series) pad.append(h("p", { class: "note", style: "text-align:center" }, d.series));
  if (live) pad.append(h("div", { class: "pillwrap" }, SyncPill("Updates every 30 seconds", game.at)));
  return root;
}
