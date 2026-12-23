import { h, lsGet, lsSet } from "../core/dom.js";
import { render } from "../core/render.js";
import { state, myManager, ownersOf } from "../core/state.js";
import { paceOf } from "../core/stats.js";
import { Badge, FormIcon, OwnerChips } from "../ui/components.js";
import { todaysGames, gameFor } from "./scores.js";

// ---- NBA tab: conference standings with league owners
export let nbaConf = lsGet("league.nbaConf") === "West" ? "West" : "East";
export let nbaMore = lsGet("league.nbaMore") === "1";

export function TodayStrip() {
  const games = todaysGames();
  if (!games.length) return null;
  return h("section", { class: "gsec" }, h("div", { class: "secrow" }, h("h2", {}, "Today"), h("a", { class: "more", href: "#/scores" }, "All scores")),
    h("div", { class: "strip" }, games.map((g) => {
      const live = g.state === "in";
      const st = g.state === "pre" ? new Date(g.start).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : (g.detail || "Final");
      const line = (sd) => h("div", { class: "sline" + (g.state === "post" && !sd.winner ? " dim" : "") },
        h("span", {}, sd.abbr || sd.espnAbbr), h("b", { class: "num" }, sd.score ?? ""));
      return h("a", { class: "mini" + (live ? " live" : ""), href: "#/game/" + encodeURIComponent(g.id) },
        h("div", { class: "mstat" }, live ? h("i", { class: "pulse" }) : null, st), line(g.away), line(g.home));
    })));
}

export function NbaView() {
  const root = h("div", {}, h("div", { class: "pagehead" }, h("h1", {}, "NBA")));
  const pad = h("div", { class: "pad", style: "margin-top:6px" });
  root.append(pad);
  pad.append(TodayStrip() || "");
  const me = myManager();
  pad.append(h("div", { class: "modebar" },
    h("div", { class: "seg two small mode", role: "radiogroup", "aria-label": "Conference" },
      ["East", "West"].map((c) => h("button", { role: "radio", "aria-checked": String(nbaConf === c), class: nbaConf === c ? "on" : "",
        onclick: () => { nbaConf = c; lsSet("league.nbaConf", c === "West" ? "West" : null); render(); } }, h("b", {}, c)))),
    h("button", { class: "chiptoggle" + (nbaMore ? " on" : ""), "aria-pressed": String(nbaMore), style: "margin-left:auto",
      onclick: () => { nbaMore = !nbaMore; lsSet("league.nbaMore", nbaMore ? "1" : null); render(); } }, nbaMore ? "✓ More stats" : "More stats")));
  const teams = Object.values(state.teams).filter((t) => t.conference === nbaConf)
    .map((t) => ({ t, r: state.records[t.abbr] || { wins: 0, losses: 0 } }))
    .sort((a, b) => (a.r.seed ?? 99) - (b.r.seed ?? 99) || b.r.wins - a.r.wins);
  const table = h("div", { class: "ntable" },
    h("div", { class: "nhead" }, h("span", {}, "Team"), h("span", { class: "c" }, "W-L"), h("span", { class: "c" }, "GB")));
  teams.forEach((x, i) => {
    const seed = x.r.seed ?? i + 1;
    if (seed === 7) table.append(h("div", { class: "cut" }, h("span", {}, "Play-in")));
    if (seed === 11) table.append(h("div", { class: "cut" }, h("span", {}, "Lottery")));
    const g = gameFor(x.t.abbr), live = g && g.state === "in";
    const drafted = ownersOf(x.t.abbr).length > 0;
    const mine = me && me.teams.includes(x.t.abbr);
    const proj = paceOf(x.t.abbr);
    table.append(h(g ? "a" : "div", { class: "nrow" + (drafted ? "" : " undrafted-row") + (mine ? " mine" : ""), href: g ? "#/game/" + encodeURIComponent(g.id) : null },
      h("span", { class: "seed num" }, seed),
      Badge(x.t, x.t.abbr, { w: 34, hgt: 30, stripe: 3, fs: 10 }),
      h("div", { class: "nmid" },
        h("div", { class: "nname" }, x.t.name, FormIcon(x.r), live ? h("span", { class: "livetag" }, h("i", { class: "pulse" }), g.detail) : null),
        OwnerChips(x.t.abbr, me)),
      h("span", { class: "c num nrec" }, `${x.r.wins}-${x.r.losses}`),
      h("span", { class: "c num ngb" }, x.r.gb == null || x.r.gb === 0 || x.r.gb === "-" ? "–" : x.r.gb),
      nbaMore ? h("div", { class: "nmore" },
        h("span", {}, "Last 10 ", h("b", {}, x.r.l10 || "–")), h("span", {}, "Streak ", h("b", {}, x.r.streak || "–")),
        h("span", {}, "Projected ", h("b", {}, proj ?? "–"))) : null));
  });
  pad.append(table);
  pad.append(h("p", { class: "note legend" }, "🔥 8+ wins in the last 10, or a 5+ game win streak", h("br"), "🧊 2 or fewer wins in the last 10, or a 5+ game losing streak"),
    h("p", { class: "note", style: "text-align:center;margin:4px 0 0" }, "Top 6 make the playoffs. Seeds 7–10 go to the play-in."));
  return root;
}
