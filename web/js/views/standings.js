import { CFG } from "../core/config.js";
import { h, lsGet, lsSet, toast } from "../core/dom.js";
import { render } from "../core/render.js";
import { state, load, reloadAll, totalOf, myManager } from "../core/state.js";
import { standings, signed, signClass, vegasExact, paceOf } from "../core/stats.js";
import { Avatar, Badge, Delta, Hero, recText } from "../ui/components.js";
import { RaceChart } from "../ui/race.js";
import { RecapPill } from "./recap.js";

export let standMode = ["pace", "vegas"].includes(lsGet("league.standMode")) ? lsGet("league.standMode") : "wins";

export function StandingsView() {
  const hero = Hero();
  const pill = RecapPill();
  if (pill) hero.append(pill);
  const root = h("div", {}, hero);
  if (state.error && !state.managers.length) {
    root.append(h("div", { class: "pad card" }, h("p", { class: "err" }, state.error),
      h("button", { class: "btn", onclick: reloadAll }, "Try again")));
    return root;
  }
  const me = myManager();
  const pace = standMode === "pace", vegas = standMode === "vegas";
  const rows = standings(standMode);
  const leadTotal = rows[0]?.total ?? 0;
  root.append(h("div", { class: "modebar three pad" },
    h("div", { class: "seg three small mode", role: "radiogroup", "aria-label": "Rank by" },
      [["wins", "Wins"], ["pace", "Projected"], ["vegas", "vs Vegas"]].map(([k, label]) =>
        h("button", { role: "radio", "aria-checked": String(standMode === k), class: standMode === k ? "on" : "",
          onclick: () => { standMode = k; lsSet("league.standMode", k === "wins" ? null : k); render(); } }, h("b", {}, label)))),
    h("span", { class: "note" }, vegas ? "Wins above or below the preseason Vegas lines so far"
      : pace ? "Wins so far, then form blended with Vegas lines" : "Wins so far this season")));
  if (vegas && !Object.keys(state.lines || {}).length) {
    root.append(h("div", { class: "pad" }, h("div", { class: "card muted", style: "text-align:center" },
      "Vegas lines haven't been entered for this season yet.")));
    return root;
  }
  for (const r of rows) {
    const mine = !!me && r.manager.id === me.id;
    root.append(h("a", { class: "row" + (mine ? " me" : ""), href: "#/m/" + r.manager.id, "aria-label": `${r.manager.name}${mine ? " (you)" : ""}, rank ${r.label}, ${vegas ? signed(r.total) + " versus Vegas" : r.total + (pace ? " projected wins" : " wins")}` },
      h("div", { class: "rank" }, h("b", {}, r.label), Delta(r.delta)),
      Avatar(r.manager.name, r.manager.color, 44),
      h("div", { class: "who" },
        h("div", { class: "name" }, r.manager.name, mine ? h("span", { class: "you" }, "You") : null),
        h("div", { class: "chips" }, r.manager.teams.map((a) =>
          h("div", { class: "chip" }, Badge(a && state.teams[a], a || "", { hgt: 30, stripe: 3, fs: 10 }),
            vegas ? h("div", { class: "rec num " + signClass(vegasExact(a) ?? 0) }, vegasExact(a) == null ? "–" : signed(vegasExact(a)))
                  : h("div", { class: "rec num" }, pace ? (paceOf(a) ?? "–") : recText(a)))))),
      vegas
        ? h("div", { class: "winsbox" }, h("div", { class: "wins num " + signClass(r.total) }, signed(r.total)),
            h("div", { class: "gap" }, `${totalOf(r.manager)} wins`))
        : h("div", { class: "winsbox" }, h("div", { class: "wins num" }, r.total),
            h("div", { class: "gap" + (r.total === leadTotal ? " lead" : "") }, r.total === leadTotal ? "Leader" : `${leadTotal - r.total} back`))));
  }
  if (!pace && !vegas) root.append(RaceChart(me?.id) || "");
  root.append(h("p", { class: "note pad", style: "text-align:center;margin-top:16px" },
    h("button", { class: "btn link", onclick: async () => { await load(); render(); toast("Updated"); } }, "Refresh")));
  return root;
}
