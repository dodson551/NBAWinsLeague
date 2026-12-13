// Weekly recap: a pill in the Standings header, and a full page at #/recap.
import { h } from "../core/dom.js";
import { render } from "../core/render.js";
import { state, myManager, ownersOf } from "../core/state.js";
import { signed, signClass } from "../core/stats.js";
import { fmtDay } from "../core/history.js";
import { recapWeeks, recapFor, ordinal } from "../core/recap.js";
import { Avatar, Badge, Delta } from "../ui/components.js";

let weekIdx = 0; // 0 = the most recent finished week
const range = (w) => `${fmtDay(w.start)} – ${fmtDay(w.end)}`;
const teamName = (abbr) => state.teams[abbr]?.name || abbr;
const shortName = (abbr) => (state.teams[abbr]?.name || abbr).split(" ").slice(-1)[0];
const ownerNames = (abbr) => ownersOf(abbr).map(([m]) => m.name).join(", ");

// Small pill in the Standings header: last week's winner, tap for the full recap.
export function RecapPill() {
  const weeks = recapWeeks();
  if (!weeks.length) return null;
  const r = recapFor(weeks[0]);
  if (r.quiet) return null;
  const tops = r.managers.filter((x) => x.w === r.managers[0].w);
  const text = tops.length === 1 ? `${tops[0].m.name} won the week, ${tops[0].w}-${tops[0].l}`
    : tops.length <= 3 ? `${tops.map((x) => x.m.name).join(", ")} tied, +${tops[0].w}` : `${tops.length}-way tie, +${tops[0].w}`;
  return h("a", { class: "recappill", href: "#/recap", "aria-label": `Weekly recap: ${text}. Open the recap.` },
    h("span", { "aria-hidden": "true" }, "🏆"), h("span", {}, h("b", {}, "Weekly recap"), " · " + text), h("span", { class: "chev", "aria-hidden": "true" }, "›"));
}

export function RecapCard() {
  const weeks = recapWeeks();
  if (!weeks.length) return null;
  const r = recapFor(weeks[0]);
  if (r.quiet) return null;
  const tops = r.managers.filter((x) => x.w === r.managers[0].w);
  const mover = r.movers[0];
  const line = (label, value) => h("div", { class: "rline2" }, h("span", { class: "muted" }, label), h("span", {}, value));
  return h("div", { class: "pad", style: "margin-top:16px" }, h("a", { class: "card recapcard", href: "#/recap", "aria-label": `Last week's recap, ${range(r.week)}` },
    h("div", { class: "rhead" }, h("b", {}, "Last week"), h("span", { class: "note" }, range(r.week)), h("span", { class: "chev", "aria-hidden": "true" }, "›")),
    line(tops.length > 1 ? "Tied for the week" : "Won the week",
      tops.length > 1 ? `${tops.length > 3 ? tops.length + " managers" : tops.map((x) => x.m.name).join(", ")} · +${tops[0].w}` : `${tops[0].m.name} · ${tops[0].w}-${tops[0].l}`),
    mover ? line(mover.rank < mover.was ? "Biggest climb" : "Biggest drop", `${mover.m.name} · ${ordinal(mover.was)} → ${ordinal(mover.rank)}`)
          : line("Standings", "No one changed places"),
    r.best ? line("Best team", `${shortName(r.best.abbr)} · ${r.best.w}-${r.best.l}`) : null));
}

export function RecapView() {
  const root = h("div", {}, h("div", { class: "pagehead", style: "padding-bottom:4px" }, h("a", { class: "back", href: "#/" }, "‹ Standings")),
    h("div", { class: "pagehead", style: "padding-top:0" }, h("h1", {}, "Weekly recap")));
  const pad = h("div", { class: "pad", style: "margin-top:6px" });
  root.append(pad);
  const weeks = recapWeeks();
  if (!weeks.length) { pad.append(h("div", { class: "card muted", style: "text-align:center" }, "The first recap shows up after the first full week.")); return root; }
  weekIdx = Math.min(weekIdx, weeks.length - 1);
  const r = recapFor(weeks[weekIdx]);
  const me = myManager();
  pad.append(h("div", { class: "weeknav" },
    h("button", { class: "btn link", disabled: weekIdx >= weeks.length - 1, "aria-label": "Earlier week", onclick: () => { weekIdx++; render(); } }, "‹"),
    h("div", {}, h("b", {}, range(r.week)), h("small", { class: "note" }, weekIdx === 0 ? "Last week" : `${weekIdx + 1} weeks ago`)),
    h("button", { class: "btn link", disabled: weekIdx === 0, "aria-label": "Later week", onclick: () => { weekIdx--; render(); } }, "›")));
  if (r.quiet) { pad.append(h("div", { class: "card muted", style: "text-align:center" }, "No games this week.")); return root; }

  pad.append(h("section", { class: "gsec" }, h("h2", {}, "Wins this week"),
    h("div", { class: "card list" }, r.managers.map((x, i) =>
      h("a", { class: "wrow" + (me && x.m.id === me.id ? " me" : ""), href: "#/m/" + x.m.id },
        h("span", { class: "idx num" }, i + 1),
        Avatar(x.m.name, x.m.color, 32),
        h("span", { class: "wname" }, h("b", {}, x.m.name),
          h("small", { class: "note" }, `${x.w}-${x.l} · now ${ordinal(x.rank)}`, x.was != null && x.was !== x.rank ? [" ", Delta(x.was - x.rank)] : null)),
        h("b", { class: "num wgain" }, "+" + x.w))))));

  const teamRow = (label, t) => t && h("div", { class: "trowr" },
    Badge(state.teams[t.abbr], t.abbr, { w: 40, hgt: 34, stripe: 3, fs: 11 }),
    h("span", { class: "wname" }, h("small", { class: "note" }, label), h("b", {}, teamName(t.abbr)), h("small", { class: "note" }, ownerNames(t.abbr))),
    h("b", { class: "num" }, `${t.w}-${t.l}`));
  pad.append(h("section", { class: "gsec" }, h("h2", {}, "Drafted teams"),
    h("div", { class: "card list" }, teamRow("Best", r.best), teamRow("Worst", r.worst))));

  if (r.vegasUp) {
    const vrow = (label, x) => x && h("div", { class: "trowr" }, Avatar(x.m.name, x.m.color, 32),
      h("span", { class: "wname" }, h("small", { class: "note" }, label), h("b", {}, x.m.name)),
      h("b", { class: "num " + signClass(x.vegas) }, signed(x.vegas)));
    pad.append(h("section", { class: "gsec" }, h("h2", {}, "vs Vegas this week"),
      h("div", { class: "card list" }, vrow("Gained the most", r.vegasUp), vrow("Lost the most", r.vegasDown)),
      h("p", { class: "note" }, "Wins above or below what the preseason lines expected from that week's games.")));
  }
  return root;
}
