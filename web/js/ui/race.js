// "Wins behind 1st": how far each manager trails the leader, day by day. Ranks barely move once the
// season settles, but the gaps keep changing, so this shows the race better than a rank chart.
import { h, lsGet, lsSet } from "../core/dom.js";
import { render } from "../core/render.js";
import { state } from "../core/state.js";
import { history, managerOn, fmtDay } from "../core/history.js";

let raceRange = lsGet("league.raceRange") === "4w" ? "4w" : "season";
const NS = "http://www.w3.org/2000/svg";
const el = (tag, attrs, parent) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.append(e);
  return e;
};

// highlightId: the manager to draw on top in bold (yourself on Standings, that manager on their page).
export function RaceChart(highlightId, title = "Race for 1st") {
  const H = history();
  if (!H || H.days.length < 3 || state.managers.length < 2) return null;
  const days = raceRange === "4w" ? H.days.slice(-28) : H.days;
  const series = state.managers.map((m) => ({ m, totals: days.map((d) => managerOn(m, d)) }));
  const leadOn = days.map((_, i) => Math.max(...series.map((s) => s.totals[i])));
  for (const s of series) s.gap = s.totals.map((t, i) => leadOn[i] - t);

  const W = 360, Hh = 220, L = 24, R = 58, T = 8, B = 20;
  const max = Math.max(4, ...series.flatMap((s) => s.gap));
  const step = max > 24 ? 10 : 5;
  const top = Math.ceil(max / step) * step;
  const x = (i) => L + ((W - L - R) * i) / Math.max(1, days.length - 1);
  const y = (v) => T + ((Hh - T - B) * v) / top;

  const me = series.find((s) => s.m.id === highlightId);
  const leader = [...series].sort((a, b) => a.gap.at(-1) - b.gap.at(-1))[0];
  const svg = el("svg", { viewBox: `0 0 ${W} ${Hh}`, class: "race", role: "img",
    "aria-label": me ? `${me.m.name} is ${me.gap.at(-1) ? me.gap.at(-1) + " wins behind " + leader.m.name : "in 1st"}.` : `${leader.m.name} leads.` });
  for (let v = 0; v <= top; v += step) {
    el("line", { x1: L, x2: W - R, y1: y(v), y2: y(v), class: "grid" }, svg);
    el("text", { x: L - 6, y: y(v) + 3, class: "axis", "text-anchor": "end" }, svg).textContent = v;
  }
  [0, Math.floor((days.length - 1) / 2), days.length - 1].forEach((i, k) => {
    el("text", { x: x(i), y: Hh - 5, class: "axis", "text-anchor": k === 0 ? "start" : k === 2 ? "end" : "middle" }, svg).textContent = fmtDay(days[i]);
  });
  const order = [...series].sort((a, b) => (a === me) - (b === me));
  for (const s of order) {
    const d = s.gap.map((g, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(g).toFixed(1)}`).join("");
    el("path", { d, class: "rline" + (s === me ? " me" : me ? " dim" : ""), stroke: s.m.color }, svg);
  }
  // End labels, nudged apart so they don't overlap.
  const ends = series.map((s) => ({ s, y: y(s.gap.at(-1)) })).sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 10) ends[i].y = ends[i - 1].y + 10;
  const over = ends.at(-1).y - (Hh - B + 2);
  if (over > 0) ends.forEach((e) => (e.y -= over));
  for (const e of ends) {
    const t = el("text", { x: W - R + 6, y: e.y + 3.5, class: "rlab" + (e.s === me ? " me" : ""), fill: e.s.m.color }, svg);
    t.textContent = e.s.m.name;
  }
  const pick = (k, label) => h("button", { class: "chiptoggle" + (raceRange === k ? " on" : ""), "aria-pressed": String(raceRange === k),
    onclick: () => { raceRange = k; lsSet("league.raceRange", k === "4w" ? "4w" : null); render(); } }, label);
  const now = me ? me.gap.at(-1) : null;
  return h("section", { class: "gsec", style: "margin-top:18px" },
    h("h2", { class: "pad" }, title),
    h("div", { class: "vcard band" },
      h("p", { class: "note", style: "margin:0 0 4px" },
        me ? (now === 0 ? `${me.m.name} is in 1st.` : `${me.m.name} is ${now} ${now === 1 ? "win" : "wins"} behind ${leader.m.name}.`) : `Wins behind ${leader.m.name}, day by day.`),
      svg),
    h("div", { class: "vpick pad" }, pick("season", "Season"), pick("4w", "Last 4 weeks")));
}
