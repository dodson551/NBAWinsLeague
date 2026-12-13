import { h } from "../core/dom.js";
import { render } from "../core/render.js";
import { state, winsOf } from "../core/state.js";
import { standings, signed, signClass, vegasExact, paceTotalOf, vegasTotalOf, SEASON_GAMES } from "../core/stats.js";
import { barVars } from "../ui/colors.js";
import { Avatar, Badge, recText } from "../ui/components.js";
import { RaceChart } from "../ui/race.js";

export function ManagerView(id) {
  const rows = standings(), row = rows.find((r) => r.manager.id === id);
  if (!row) return h("div", { class: "pagehead" }, h("a", { class: "back", href: "#/" }, "‹ Standings"), h("p", { class: "muted" }, "Manager not found."));
  const lead = rows[0]?.total ?? row.total, behind = lead - row.total;
  const root = h("div", {});
  root.append(h("div", { class: "pagehead", style: "padding-bottom:12px" }, h("a", { class: "back", href: "#/" }, "‹ Standings")));
  root.append(h("div", { class: "banner" },
    Avatar(row.manager.name, row.manager.color, 64),
    h("div", { style: "min-width:0" }, h("h2", {}, row.manager.name),
      h("div", { class: "note" }, `Rank ${row.label} of ${rows.length}` + (behind > 0 ? ` · ${behind} behind the lead` : " · League leader")),
      h("div", { class: "note" }, `Projected to finish with ${paceTotalOf(row.manager)} wins`),
      Object.keys(state.lines || {}).length ? h("div", { class: "note" },
        h("b", { class: signClass(vegasTotalOf(row.manager)) }, signed(vegasTotalOf(row.manager))), " vs Vegas") : null),
    h("div", { class: "big" }, h("b", { class: "num" }, row.total), h("small", {}, "wins"))));
  row.manager.teams.forEach((abbr, i) => {
    const team = abbr && state.teams[abbr];
    const w = winsOf(abbr), share = row.total > 0 ? w / row.total : 0;
    root.append(h("div", { class: "trow", style: team ? `background:linear-gradient(90deg,color-mix(in srgb,${team.primary_color} var(--wash),transparent),color-mix(in srgb,${team.primary_color} var(--wash),transparent),color-mix(in srgb,${team.secondary_color} var(--wash),transparent))` : "" },
      h("div", { class: "idx" }, i + 1),
      Badge(team, abbr || "", { w: 52, hgt: 44, stripe: 6 }),
      h("div", { class: "mid" },
        h("div", { class: "top" }, h("span", { class: "tn" }, team ? team.name : "No team picked"),
          h("span", { class: "rec num" }, abbr && state.records[abbr] ? recText(abbr) : "0-0")),
        h("div", { class: "bar" }, h("i", { style: `width:${Math.round(share * 100)}%;` + (team ? barVars(team.primary_color, team.secondary_color) : "--bl:var(--accent);--bd:var(--accent)") })),
        h("small", {}, `${Math.round(share * 100)}% of total`,
          state.lines?.[abbr] != null ? ` · line ${state.lines[abbr]}` : "",
          vegasExact(abbr) != null ? h("span", { class: "vv " + signClass(vegasExact(abbr)) }, ` · ${signed(vegasExact(abbr))} vs Vegas`) : null))));
  });
  root.append(VegasChart(row.manager));
  root.append(RaceChart(row.manager.id, "Wins behind 1st") || "");
  return root;
}


// ---- "Season vs Vegas" chart: bars = actual wins by day, dashed line = what Vegas expected.
export let chartTeam = null;
export function seriesFor(abbrs) {
  const byDay = new Map();
  for (const r of state.daily || []) {
    if (!abbrs.includes(r.team_abbr)) continue;
    if (!byDay.has(r.day)) byDay.set(r.day, new Map());
    byDay.get(r.day).set(r.team_abbr, r);
  }
  const days = [...byDay.keys()].sort();
  const last = new Map();
  return days.map((day) => {
    for (const [a, r] of byDay.get(day)) last.set(a, r);
    let actual = 0, expected = 0;
    for (const a of abbrs) {
      const r = last.get(a); if (!r) continue;
      actual += r.wins;                                        // a team on the roster twice appears twice in abbrs
      expected += ((state.lines?.[a] ?? 0) / SEASON_GAMES) * r.games;
    }
    return { day, actual, expected };
  });
}
export function VegasChart(m) {
  if (!(state.daily || []).length || !Object.keys(state.lines || {}).length) return h("div");
  const teams = m.teams.filter(Boolean);
  if (chartTeam && !teams.includes(chartTeam)) chartTeam = null;
  const picked = chartTeam ? [chartTeam] : teams;
  const series = seriesFor(picked);
  if (!series.length) return h("div");
  const W = 340, H = 170, padL = 30, padB = 20, padT = 8;
  const diffs = series.map((p) => p.actual - p.expected);
  const span = Math.max(2, ...diffs.map(Math.abs));
  const step = span > 20 ? 10 : span > 8 ? 5 : span > 4 ? 2 : 1;
  const top = Math.ceil(span / step) * step;
  const x = (i) => padL + (i + 0.5) * ((W - padL) / series.length);
  const y = (v) => padT + (H - padT - padB) * (top - v) / (2 * top);
  const bw = Math.max(2, ((W - padL) / series.length) * 0.7);
  const NS = "http://www.w3.org/2000/svg";
  const el = (tag, attrs) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, class: "vchart", role: "img",
    "aria-label": `Wins above or below Vegas over the season, ${signed(diffs.at(-1))} now` });
  for (let v = -top; v <= top; v += step) {
    if (v !== 0) svg.append(el("line", { x1: padL, x2: W, y1: y(v), y2: y(v), class: "grid" }));
    const t = el("text", { x: padL - 5, y: y(v) + 3, class: "axis", "text-anchor": "end" }); t.textContent = v > 0 ? "+" + v : v; svg.append(t);
  }
  diffs.forEach((d, i) => svg.append(el("rect", { x: x(i) - bw / 2, y: d >= 0 ? y(d) : y(0), width: bw, height: Math.abs(y(d) - y(0)), rx: 1.5,
    class: d >= 0 ? "vbar up" : "vbar down" })));
  svg.append(el("line", { x1: padL, x2: W, y1: y(0), y2: y(0), class: "expect" }));
  const fmt = (d) => new Date(d + "T12:00:00").toLocaleDateString([], { month: "short", day: "numeric" });
  [0, Math.floor((series.length - 1) / 2), series.length - 1].forEach((i, k) => {
    const t = el("text", { x: x(i), y: H - 5, class: "axis", "text-anchor": k === 0 ? "start" : k === 2 ? "end" : "middle" });
    t.textContent = fmt(series[i].day); svg.append(t);
  });
  const now = series.at(-1), diff = now.actual - now.expected;
  const pick = (abbr, label) => h("button", { class: "chiptoggle" + ((chartTeam || null) === abbr ? " on" : ""), onclick: () => { chartTeam = abbr; render(); } }, label);
  return h("section", { class: "gsec", style: "margin-top:18px" },
    h("h2", { class: "pad" }, "Season vs Vegas"),
    h("div", { class: "vcard band" },
      h("div", { class: "vhead" },
        h("div", {}, h("b", { class: "vbig num " + signClass(diff) }, signed(diff)),
          h("div", { class: "note" }, `${Math.round(now.actual)} wins vs ${now.expected.toFixed(1)} expected by now`)),
      ),
      svg,
      h("div", { class: "vlegend" }, h("span", {}, h("i", { class: "sw up" }), "Ahead of Vegas"), h("span", {}, h("i", { class: "sw down" }), "Behind"),
        h("span", {}, h("i", { class: "sw line" }), "Right on Vegas's pace"))),
    h("div", { class: "vpick pad" }, pick(null, "All five"), [...new Set(teams)].map((a) => pick(a, a))));
}
