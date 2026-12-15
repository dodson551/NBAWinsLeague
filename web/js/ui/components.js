// Building blocks used across screens: avatars, team badges, rank arrows, the header and footer,
// and the "updated X ago" pills that tick on their own.
import { BASE, CFG } from "../core/config.js";
import { h } from "../core/dom.js";
import { isDark } from "../core/theme.js";
import { state, profileOf, lastUpdated, ownersOf } from "../core/state.js";
import { formOf } from "../core/stats.js";
import { showWhatsNew } from "./whatsnew.js";

// ---------------------------------------------------------------- pieces
export function Avatar(name, color, size) {
  const url = profileOf(name)?.avatar_url;
  const ok = url && url.startsWith(BASE + "/storage/");
  const el = h("div", { class: "avatar", style: `width:${size}px;height:${size}px;font-size:${size * .42}px;background-color:${color}`, "aria-hidden": "true" },
    ok ? null : (name[0] || "?").toUpperCase());
  if (ok) el.style.backgroundImage = `url("${url}")`;
  return el;
}
export const LOGO_HOST = "https://a.espncdn.com/";
export function Badge(team, abbr, { w, hgt = 44, stripe = 5, fs = 14 } = {}) {
  const size = (w ? `width:${w}px;flex:none;` : "width:100%;") + `height:${hgt}px;`;
  const text = h("div", { class: "badge", style: size + `font-size:${fs}px;background:${team ? team.primary_color : "var(--raised)"};` + (team ? "" : "color:var(--muted);") },
    h("span", {}, abbr || "—"),
    team ? h("i", { style: `height:${stripe}px;background:${team.secondary_color}` }) : null);
  if (!team || !team.logo_url || !team.logo_url.startsWith(LOGO_HOST)) return text;
  // ESPN publishes dark-background versions of each logo; use them in dark mode so
  // black logos (Nets, Spurs) stay visible. Fall back to the regular logo, then the badge.
  const dark = isDark();
  const darkUrl = team.logo_url.replace("/500/", "/500-dark/");
  const img = h("img", { src: dark ? darkUrl : team.logo_url, alt: "", loading: "lazy", decoding: "async", referrerpolicy: "no-referrer" });
  const tile = h("div", { class: "badge logo", style: size, title: team.name }, img);
  img.addEventListener("error", () => {
    if (img.src === darkUrl && darkUrl !== team.logo_url) img.src = team.logo_url;
    else tile.replaceWith(text);
  });
  return tile;
}
export function Delta(d) {
  if (d === undefined) return null;
  if (d == null) return h("span", { class: "delta" }, "NEW");
  if (d > 0) return h("span", { class: "delta up", "aria-label": `Up ${d}` }, "▲ +" + d);
  if (d < 0) return h("span", { class: "delta down", "aria-label": `Down ${-d}` }, "▼ " + d);
  return h("span", { class: "delta", "aria-label": "No change" }, "—");
}
export const recText = (abbr) => { const r = abbr && state.records[abbr]; return r ? `${r.wins}-${r.losses}` : "–"; };

// ---------------------------------------------------------------- views
export function Hero() {
  const upd = lastUpdated();
  return h("header", { class: "hero" },
    h("h1", {},
      h("img", { class: "logo", src: "icons/icon-192.png?v=2", alt: "", width: 40, height: 40 }),
      CFG.title),
    h("div", { class: "sub" },
      h("span", {}, state.season ? `${state.season.name} season` : "")),
    h("div", { class: "sync" + (isStale(upd) ? " stale" : "") },
      h("svg", { viewBox: "0 0 24 24", "aria-hidden": "true" }, h("circle", { cx: 12, cy: 12, r: 9 }), h("path", { d: "M12 7v5l3 2" })),
      h("span", { class: "since", "data-ts": upd ? String(upd.getTime()) : "" }, syncText(upd))));
}

export function AboutFooter() {
  const repo = CFG.repoUrl && /^https:\/\/github\.com\//.test(CFG.repoUrl) ? CFG.repoUrl : null;
  return h("footer", { class: "about" },
    h("span", {}, `${CFG.title} v${CFG.version || "1.0"}`),
    h("button", { class: "btn link", onclick: () => showWhatsNew() }, "What's new"),
    repo ? h("a", { href: repo, target: "_blank", rel: "noopener" },
      h("svg", { viewBox: "0 0 16 16", "aria-hidden": "true" }, h("path", { d: "M8 0C3.58 0 0 3.58 0 8a8 8 0 0 0 5.47 7.59c.4.07.55-.17.55-.38v-1.33c-2.23.48-2.7-1.07-2.7-1.07-.36-.92-.89-1.17-.89-1.17-.73-.5.06-.49.06-.49.8.06 1.23.83 1.23.83.72 1.23 1.88.87 2.34.67.07-.52.28-.87.5-1.07-1.78-.2-3.65-.89-3.65-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.6 7.6 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.28.82 2.15 0 3.07-1.87 3.75-3.66 3.95.29.25.54.73.54 1.48v2.2c0 .21.15.46.55.38A8 8 0 0 0 16 8c0-4.42-3.58-8-8-8Z" })),
      "View on GitHub") : null);
}

export const FormIcon = (r) => {
  const f = formOf(r);
  if (!f) return null;
  const label = f === "hot" ? `Hot: ${r.l10} in the last 10${r.streak ? ", streak " + r.streak : ""}` : `Cold: ${r.l10} in the last 10${r.streak ? ", streak " + r.streak : ""}`;
  return h("span", { class: "form", role: "img", "aria-label": label, title: label }, f === "hot" ? "🔥" : "🧊");
};

export function OwnerChips(abbr, me) {
  const owners = ownersOf(abbr);
  if (!owners.length) return h("span", { class: "undrafted" }, "Undrafted");
  return h("div", { class: "owners" }, owners.map(([m, n]) =>
    h("span", { class: "owner" + (me && m.id === me.id ? " me" : "") }, Avatar(m.name, m.color, 16), m.name + (n > 1 ? " ×" + n : ""))));
}

export function shortAgo(d) {
  const m = Math.max(0, Math.round((Date.now() - d) / 60000));
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const hrs = Math.round(m / 60);
  if (hrs < 24) return `${hrs} hr${hrs > 1 ? "s" : ""} ago`;
  const days = Math.round(hrs / 24);
  return `${days} day${days > 1 ? "s" : ""} ago`;
}
export function SyncPill(prefix, when) {
  return h("div", { class: "syncpill" },
    h("svg", { viewBox: "0 0 24 24", "aria-hidden": "true" }, h("circle", { cx: 12, cy: 12, r: 9 }), h("path", { d: "M12 7v5l3 2" })),
    h("span", { class: "since", "data-ts": when ? String(when) : "", "data-prefix": prefix }, pillText(prefix, when ? new Date(when) : null)));
}
export function pillText(prefix, d) { return prefix + (d ? " · Last update " + shortAgo(d) : ""); }
// Records sync every 5 minutes during games and hourly overnight, so 2+ hours without an update means it's stuck.
export const isStale = (d) => !!d && Date.now() - d > 2 * 3600 * 1000;
export function syncText(d) { return (isStale(d) ? "Standings may be behind" : "Every 5 min during games") + (d ? " · Updated " + shortAgo(d) : ""); }

// Keep every "… ago" label fresh without redrawing the screen.
export function startSinceTicker() {
setInterval(() => {
  document.querySelectorAll(".since[data-ts]").forEach((el) => {
    if (!el.dataset.ts) return;
    const d = new Date(+el.dataset.ts);
    el.textContent = el.dataset.prefix ? pillText(el.dataset.prefix, d) : syncText(d);
    if (!el.dataset.prefix) el.parentElement?.classList.toggle("stale", isStale(d));
  });
}, 30000);
}
