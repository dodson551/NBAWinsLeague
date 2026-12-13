(() => {
"use strict";
const CFG = window.LEAGUE_CONFIG;
const BASE = CFG.supabaseUrl, KEY = CFG.supabaseAnonKey;
const MANAGER_COLORS = ["#BE185D", "#0E7490", "#4D7C0F", "#B45309", "#4338CA", "#A21CAF"];

// ---------------------------------------------------------------- tiny DOM helper
function h(tag, attrs, ...kids) {
  const el = ["svg", "circle", "path"].includes(tag)
    ? document.createElementNS("http://www.w3.org/2000/svg", tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v == null) continue;
    if (k === "class") el.className = v;
    else if (k === "style") el.style.cssText = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, "");
    else el.setAttribute(k, v);
  }
  const add = (kid) => {
    if (kid == null || kid === false) return;
    if (Array.isArray(kid)) kid.forEach(add);
    else el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  };
  kids.forEach(add);
  return el;
}
const $app = document.getElementById("app");
let toastTimer;
function toast(msg, bad = false) {
  const t = document.getElementById("toast");
  t.textContent = msg; t.className = "toast show" + (bad ? " bad" : "");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.className = "toast", bad ? 4200 : 2400);
}
const now = () => Math.floor(Date.now() / 1000);
const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} };

// ---------------------------------------------------------------- theme
const THEMES = ["system", "light", "dark"];
let theme = THEMES.includes(lsGet("league.theme")) ? lsGet("league.theme") : "system";
const darkQuery = matchMedia("(prefers-color-scheme: dark)");
const isDark = () => theme === "dark" || (theme === "system" && darkQuery.matches);
function applyTheme(t) {
  theme = THEMES.includes(t) ? t : "system";
  if (theme === "system") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.setAttribute("data-theme", theme);
  lsSet("league.theme", theme === "system" ? null : theme);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", isDark() ? "#070B1A" : "#F2F5FB");
}
darkQuery.addEventListener("change", () => { if (theme === "system") { applyTheme("system"); render(); } });

// ---------------------------------------------------------------- session + requests
let session = null;
try { session = JSON.parse(lsGet("league.session") || "null"); } catch {}
function setSession(s) {
  session = s ? { access_token: s.access_token, refresh_token: s.refresh_token,
                  expires_at: s.expires_at || (now() + (s.expires_in || 3600)) } : null;
  lsSet("league.session", session ? JSON.stringify(session) : null);
}
let refreshing = null;
async function refreshSession() {
  if (!session) return;
  refreshing ??= (async () => {
    try {
      const r = await fetch(`${BASE}/auth/v1/token?grant_type=refresh_token`, {
        method: "POST", headers: { apikey: KEY, "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: session.refresh_token })
      });
      if (!r.ok) throw new Error("expired");
      setSession(await r.json());
    } catch { setSession(null); state.user = null; state.isCommish = false; }
    finally { refreshing = null; }
  })();
  await refreshing;
}
async function req(path, { method = "GET", body, headers = {}, raw = false } = {}) {
  if (session && session.expires_at - 60 < now()) await refreshSession();
  const res = await fetch(BASE + path, {
    method,
    headers: { apikey: KEY, Authorization: "Bearer " + (session?.access_token || KEY),
               ...(raw ? {} : { "Content-Type": "application/json" }), ...headers },
    body: body === undefined ? undefined : (raw ? body : JSON.stringify(body))
  });
  const text = await res.text();
  let json = null; try { json = text ? JSON.parse(text) : null; } catch {}
  if (!res.ok) throw new Error(json?.message || json?.msg || json?.error_description || json?.error || res.statusText || "Request failed");
  return json;
}
const rest = (p, o) => req("/rest/v1/" + p, o);
const MIN = { Prefer: "return=minimal" };

// ---------------------------------------------------------------- state
const state = {
  loading: true, error: null, season: null, teams: {}, managers: [], records: {}, prev: {},
  profiles: [], user: null, isCommish: false, invites: []
};
const profileOf = (name) => state.profiles.find((p) => p.manager_name === name);
const winsOf = (abbr) => (abbr && state.records[abbr]?.wins) || 0;
const totalOf = (m) => m.teams.reduce((s, a) => s + winsOf(a), 0);
const myProfile = () => state.user && state.profiles.find((p) => p.user_id === state.user.id);

// 82-game pace: what a team's (or a roster's) current win rate adds up to over a full season.
const SEASON_GAMES = 82;
function paceExact(abbr) {
  const r = abbr && state.records[abbr];
  const gp = r ? r.wins + r.losses : 0;
  return gp ? (r.wins / gp) * SEASON_GAMES : null;
}
// Projected: real wins so far, plus the games left at a blended win rate.
// The blend starts at Vegas's preseason rate and shifts toward the team's actual rate as games pile up:
// the line counts as VEGAS_WEIGHT games of evidence (after 20 games it's 50/50).
const VEGAS_WEIGHT = 20;
function projExact(abbr) {
  const r = abbr && state.records[abbr], line = abbr && state.lines?.[abbr];
  if (!r) return null;
  const gp = r.wins + r.losses;
  if (line == null) return paceExact(abbr);
  const rate = (r.wins + (line / SEASON_GAMES) * VEGAS_WEIGHT) / (gp + VEGAS_WEIGHT);
  return r.wins + rate * Math.max(0, SEASON_GAMES - gp);
}
// vs Vegas: actual wins minus what the preseason line expected by now.
function vegasExact(abbr) {
  const r = abbr && state.records[abbr], line = abbr && state.lines?.[abbr];
  if (!r || line == null) return null;
  return r.wins - (line / SEASON_GAMES) * (r.wins + r.losses);
}
const paceOf = (abbr) => { const p = projExact(abbr); return p == null ? null : Math.round(p); };
const paceTotalOf = (m) => Math.round(m.teams.reduce((s, a) => s + (projExact(a) ?? 0), 0));
const vegasTotalOf = (m) => Math.round(m.teams.reduce((s, a) => s + (vegasExact(a) ?? 0), 0) * 10) / 10;
// Progress-bar color that stays visible on the track in both themes. Per theme: the team's primary
// color if it has enough contrast with the track (--bd on the dark track, --bl on the light one),
// otherwise its secondary color if that does, otherwise the primary nudged toward white or black.
const TRACK = { dark: "#18223F", light: "#E7ECF6" };
function barVars(primary, secondary) {
  const parse = (hex) => { const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || "").trim()); return m ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) : null; };
  const lum = (c) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const hex = (c) => "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("");
  const P = parse(primary), S = parse(secondary);
  if (!P) return "--bl:var(--accent);--bd:var(--accent)";
  const pick = (track) => {
    const T = parse(track);
    if (contrast(P, T) >= 2.4) return hex(P);
    if (S && contrast(S, T) >= 2.4) return hex(S);
    const target = lum(T) < 0.5 ? 255 : 0;
    let c = P, t = 0;
    while (contrast(c, T) < 4.5 && t < 1) { t += 0.05; c = P.map((v) => Math.round(v + (target - v) * t)); }
    return hex(c);
  };
  return `--bd:${pick(TRACK.dark)};--bl:${pick(TRACK.light)}`;
}
const signed = (n) => (n > 0 ? "+" : n < 0 ? "−" : "") + Math.abs(n).toFixed(1);
const signClass = (n) => (n > 0.05 ? "up" : n < -0.05 ? "down" : "");
let standMode = ["pace", "vegas"].includes(lsGet("league.standMode")) ? lsGet("league.standMode") : "wins";

function standings(mode = "wins") {
  const totals = state.managers.map((m) => ({ m, total: mode === "pace" ? paceTotalOf(m) : mode === "vegas" ? vegasTotalOf(m) : totalOf(m) }));
  return totals.map((x, i) => ({ ...x, i }))
    .sort((a, b) => b.total - a.total || a.i - b.i)
    .map(({ m, total }) => {
      const rank = 1 + totals.filter((o) => o.total > total).length;
      const tied = totals.filter((o) => o.total === total).length > 1;
      const p = mode !== "wins" ? null : state.prev[m.id];
      return { manager: m, total, rank, tied, delta: mode !== "wins" ? undefined : (p == null ? null : p - rank),
               label: (tied ? "T-" : "") + rank };
    });
}
const lastUpdated = () => {
  const t = Object.values(state.records).map((r) => Date.parse(r.updated_at)).filter(Number.isFinite);
  return t.length ? new Date(Math.max(...t)) : null;
};
function relTime(d) {
  const s = (d - Date.now()) / 1000, f = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  const a = Math.abs(s);
  if (a < 60) return "just now";
  if (a < 3600) return f.format(Math.round(s / 60), "minute");
  if (a < 86400) return f.format(Math.round(s / 3600), "hour");
  return f.format(Math.round(s / 86400), "day");
}

async function load() {
  state.loading = true;
  try {
    const seasons = await rest("seasons?is_current=eq.true&select=*");
    const season = seasons[0];
    if (!season) throw new Error("No season is set up yet.");
    const sid = "eq." + season.id;
    const [teams, managers, records, snaps, profiles] = await Promise.all([
      rest("teams?select=*"),
      rest(`managers?season_id=${sid}&select=id,name,color,sort_order,roster_slots(slot,team_abbr)&order=sort_order.asc`),
      rest(`team_records?season_id=${sid}&select=team_abbr,wins,losses,updated_at,seed,games_back,streak,last_ten`),
      rest(`weekly_snapshots?season_id=${sid}&select=week,manager_id,rank&order=week.desc&limit=60`),
      rest("profiles?select=manager_name,avatar_url,user_id")
    ]);
    // Vegas lines and day-by-day history (optional: the app works without them).
    try {
      const [lines, daily] = await Promise.all([
        rest(`team_lines?season_id=${sid}&select=team_abbr,win_total`),
        rest(`team_daily?season_id=${sid}&select=day,team_abbr,wins,games&order=day.asc`)
      ]);
      state.lines = Object.fromEntries(lines.map((l) => [l.team_abbr, Number(l.win_total)]));
      state.daily = daily;
    } catch { state.lines = {}; state.daily = []; }
    state.season = season;
    state.teams = Object.fromEntries(teams.map((t) => [t.abbr, t]));
    state.managers = managers.map((m) => {
      const slots = Array(5).fill(null);
      for (const s of m.roster_slots) if (s.slot >= 1 && s.slot <= 5) slots[s.slot - 1] = s.team_abbr;
      return { id: m.id, name: m.name, color: m.color, sort: m.sort_order, teams: slots };
    });
    state.records = Object.fromEntries(records.map((r) => [r.team_abbr,
      { ...r, gb: r.games_back == null ? null : Number(r.games_back), l10: r.last_ten }]));
    const latest = Math.max(0, ...snaps.map((s) => s.week));
    state.prev = Object.fromEntries(snaps.filter((s) => s.week === latest).map((s) => [s.manager_id, s.rank]));
    state.profiles = profiles;
    state.error = null;
  } catch (e) { state.error = e.message; }
  state.loading = false;
}

async function loadUser() {
  if (!session) { state.user = null; state.isCommish = false; state.invites = []; return; }
  try {
    const u = await req("/auth/v1/user");
    state.user = { id: u.id, email: u.email };
    const saved = u.user_metadata?.theme;
    if (THEMES.includes(saved) && saved !== theme) applyTheme(saved);
    try { await rest("rpc/claim_profile", { method: "POST", body: {} }); } catch (e) { toast(e.message, true); }
    const c = await rest("commissioners?select=user_id");
    state.isCommish = c.length > 0;
    if (state.isCommish) state.invites = await rest("invites?select=*&order=created_at.asc");
  } catch { state.user = null; state.isCommish = false; }
}

async function reloadAll() { await load(); await loadUser(); await load(); render(); }

// ---------------------------------------------------------------- pieces
function Avatar(name, color, size) {
  const url = profileOf(name)?.avatar_url;
  const ok = url && url.startsWith(BASE + "/storage/");
  const el = h("div", { class: "avatar", style: `width:${size}px;height:${size}px;font-size:${size * .42}px;background-color:${color}`, "aria-hidden": "true" },
    ok ? null : (name[0] || "?").toUpperCase());
  if (ok) el.style.backgroundImage = `url("${url}")`;
  return el;
}
const LOGO_HOST = "https://a.espncdn.com/";
function Badge(team, abbr, { w, hgt = 44, stripe = 5, fs = 14 } = {}) {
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
function Delta(d) {
  if (d === undefined) return null;
  if (d == null) return h("span", { class: "delta" }, "NEW");
  if (d > 0) return h("span", { class: "delta up", "aria-label": `Up ${d}` }, "▲ +" + d);
  if (d < 0) return h("span", { class: "delta down", "aria-label": `Down ${-d}` }, "▼ " + d);
  return h("span", { class: "delta", "aria-label": "No change" }, "—");
}
const recText = (abbr) => { const r = abbr && state.records[abbr]; return r ? `${r.wins}-${r.losses}` : "–"; };

// ---------------------------------------------------------------- views
function Hero() {
  const upd = lastUpdated();
  return h("header", { class: "hero" },
    h("h1", {},
      h("img", { class: "logo", src: "icons/icon-192.png?v=2", alt: "", width: 40, height: 40 }),
      CFG.title),
    h("div", { class: "sub" },
      h("span", {}, state.season ? `${state.season.name} season` : "")),
    h("div", { class: "sync" },
      h("svg", { viewBox: "0 0 24 24", "aria-hidden": "true" }, h("circle", { cx: 12, cy: 12, r: 9 }), h("path", { d: "M12 7v5l3 2" })),
      h("span", { class: "since", "data-ts": upd ? String(upd.getTime()) : "" }, syncText(upd))));
}

function StandingsView() {
  const root = h("div", {}, Hero());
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
  root.append(h("p", { class: "note pad", style: "text-align:center;margin-top:16px" },
    h("button", { class: "btn link", onclick: async () => { await load(); render(); toast("Updated"); } }, "Refresh")));
  return root;
}

function ManagerView(id) {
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
  return root;
}


// ---- "Season vs Vegas" chart: bars = actual wins by day, dashed line = what Vegas expected.
let chartTeam = null;
function seriesFor(abbrs) {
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
function VegasChart(m) {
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

// ---- rosters
const backToMe = () => h("div", { class: "pagehead", style: "padding-bottom:4px" }, h("a", { class: "back", href: "#/me" }, "‹ Me"));
function LockCard() {
  const locked = state.season?.rosters_locked ?? true;
  const lock = h("div", { class: "card lock" },
    h("span", { "aria-hidden": "true" }, locked ? "🔒" : "🔓"),
    h("div", { class: "txt" }, locked ? "Rosters are locked." : "Rosters are unlocked."));
  lock.append(locked
    ? h("button", { class: "btn outline", onclick: async () => {
        if (!confirm("Unlock rosters? Changes update the standings for everyone right away.")) return;
        await setLocked(false); } }, "Unlock")
    : h("button", { class: "btn", onclick: () => setLocked(true) }, "Lock rosters"));
  return lock;
}
function RostersView() {
  const locked = state.season?.rosters_locked ?? true;
  const edit = state.isCommish && !locked;
  const teamList = Object.values(state.teams).sort((a, b) => a.abbr.localeCompare(b.abbr));
  const root = h("div", {}, backToMe(), h("div", { class: "pagehead", style: "padding-top:0" }, h("h1", {}, "Rosters")));
  const pad = h("div", { class: "pad", style: "margin-top:10px" });
  root.append(pad);

  pad.append(LockCard());

  for (const m of state.managers) {
    const card = h("div", { class: "card" },
      h("div", { class: "head" }, Avatar(m.name, m.color, 32), h("b", {}, m.name),
        h("span", { class: "tot num" }, `${totalOf(m)} wins`)));
    if (!edit) {
      card.append(h("div", { class: "rlist" }, m.teams.map((abbr) => {
        const team = abbr && state.teams[abbr];
        return h("div", { class: "ritem" },
          Badge(team, abbr || "", { w: 36, hgt: 30, stripe: 3, fs: 10 }),
          h("span", { class: "rname" }, team ? team.name : "No team"),
          h("span", { class: "rrec num" }, abbr ? recText(abbr) : ""));
      })));
      pad.append(card);
      continue;
    }
    const grid = h("div", { class: "grid2" });
    m.teams.forEach((abbr, i) => {
      const team = abbr && state.teams[abbr];
      const label = team ? team.name : "No team";
      let control;
      if (edit) {
        control = h("select", { "aria-label": `${m.name} team ${i + 1}`, onchange: (e) => setTeam(m, i + 1, e.target.value || null, e.target) },
          h("option", { value: "" }, "Choose team"),
          teamList.map((t) => h("option", { value: t.abbr, selected: t.abbr === abbr }, `${t.abbr} · ${t.name}`)));
      } else control = h("div", { class: "field" }, label);
      const mini = () => Badge(abbr && state.teams[abbr], abbr || "", { w: 40, hgt: 34, stripe: 3, fs: 11 });
      let badgeEl = mini();
      if (edit) control.addEventListener("change", (e) => {
        const next = e.target.value; const t = next && state.teams[next];
        const fresh = Badge(t || null, next || "", { w: 40, hgt: 34, stripe: 3, fs: 11 });
        badgeEl.replaceWith(fresh); badgeEl = fresh;
      });
      grid.append(h("div", { class: "slot" },
        h("div", { class: "slotctl" }, badgeEl, control)));
    });
    card.append(grid);
    pad.append(card);
  }

  if (edit) {
    const nameIn = h("input", { type: "text", placeholder: "Name", maxlength: 30, "aria-label": "New manager name" });
    pad.append(h("div", { class: "card" }, h("h3", {}, "New manager"),
      h("div", { class: "inline" }, h("div", { style: "flex:1;min-width:140px" }, nameIn),
        h("button", { class: "btn", onclick: () => addManager(nameIn.value) }, "Add"))));
  }
  return root;
}

function InvitesView() {
  const root = h("div", {}, backToMe(), h("div", { class: "pagehead", style: "padding-top:0" }, h("h1", {}, "Who can sign in")));
  root.append(h("div", { class: "pad", style: "margin-top:10px" }, InvitesCard()));
  return root;
}
function LinesView() {
  const root = h("div", {}, backToMe(), h("div", { class: "pagehead", style: "padding-top:0" }, h("h1", {}, "Vegas lines")));
  const pad = h("div", { class: "pad", style: "margin-top:6px" });
  root.append(pad);
  pad.append(h("p", { class: "note", style: "margin:0 0 12px" },
    `Each team's preseason over/under win total for ${state.season?.name || "this season"}. Enter them once before opening night. They drive Projected and vs Vegas.`));
  const inputs = {};
  for (const conf of ["East", "West"]) {
    const card = h("div", { class: "card" }, h("h3", {}, conf));
    Object.values(state.teams).filter((t) => t.conference === conf).sort((a, b) => a.name.localeCompare(b.name)).forEach((t) => {
      const inp = h("input", { type: "number", inputmode: "decimal", step: "0.5", min: "0", max: "82", value: state.lines?.[t.abbr] ?? "",
        placeholder: "–", "aria-label": `${t.name} win total`, class: "lineinput" });
      inputs[t.abbr] = inp;
      card.append(h("label", { class: "lineitem" }, Badge(t, t.abbr, { w: 34, hgt: 30, stripe: 3, fs: 10 }), h("span", { class: "rname" }, t.name), inp));
    });
    pad.append(card);
  }
  pad.append(h("button", { class: "btn", style: "width:100%", onclick: async (e) => {
    const rows = [];
    for (const [abbr, inp] of Object.entries(inputs)) {
      if (inp.value === "") continue;
      const v = Number(inp.value);
      if (!Number.isFinite(v) || v < 0 || v > 82) return toast(`${state.teams[abbr].name}: enter a number from 0 to 82.`, true);
      rows.push({ season_id: state.season.id, team_abbr: abbr, win_total: v, source: "Entered by commissioner", updated_at: new Date().toISOString() });
    }
    if (!rows.length) return toast("Enter at least one line.", true);
    e.target.disabled = true;
    try {
      await rest("team_lines?on_conflict=season_id,team_abbr", { method: "POST", body: rows, headers: { Prefer: "resolution=merge-duplicates,return=minimal" } });
      await load(); render(); toast(`Saved ${rows.length} lines.`);
    } catch (err) { toast(err.message, true); e.target.disabled = false; }
  } }, "Save lines"));
  return root;
}
function SeasonView() {
  const root = h("div", {}, backToMe(), h("div", { class: "pagehead", style: "padding-top:0" }, h("h1", {}, "New season")));
  const pad = h("div", { class: "pad", style: "margin-top:10px" });
  root.append(pad);
    const nm = h("input", { type: "text", placeholder: "Season name, e.g. 2027-28" });
    const yr = h("input", { type: "number", inputmode: "numeric", placeholder: "Ending year, e.g. 2028" });
    pad.append(h("div", { class: "card stack" }, h("h3", { style: "margin:0" }, "Start a new season"),
      h("p", { class: "note", style: "margin:0" }, "Keeps the same managers, clears every roster, resets records to 0-0 and unlocks rosters. The old season is kept."),
      nm, yr,
      h("button", { class: "btn outline", onclick: async () => {
        const n = nm.value.trim(), y = parseInt(yr.value, 10);
        if (!n || !y) return toast("Enter a name and ending year.", true);
        if (!confirm(`Start ${n}? Everyone will see empty rosters.`)) return;
        try { await rest("rpc/start_new_season", { method: "POST", body: { new_name: n, new_espn_season: y } });
              toast(`${n} is live. Fill in the rosters.`); await reloadAll(); } catch (e) { toast(e.message, true); } } }, "Start season")));
  
  return root;
}

function InvitesCard() {
  const names = state.managers.map((m) => m.name);
  const mail = h("input", { type: "email", placeholder: "friend@example.com", autocomplete: "off", "aria-label": "Email to invite" });
  const sel = h("select", { "aria-label": "Manager" }, names.map((n) => h("option", { value: n }, n)));
  const card = h("div", { class: "card" }, h("h3", {}, "Who can sign in"),
    h("p", { class: "note", style: "margin-top:-4px" }, "Link each manager's email. When they sign in with it, their account connects to that manager and they can set a photo."));
  for (const p of state.profiles.filter((p) => names.includes(p.manager_name))) {
    const inv = state.invites.filter((i) => i.manager_name === p.manager_name);
    card.append(h("div", { class: "invrow" }, Avatar(p.manager_name, state.managers.find((m) => m.name === p.manager_name)?.color || "#888", 28),
      h("span", {}, h("b", {}, p.manager_name), inv.map((i) => h("div", { class: "note" }, "Invited: " + i.email))),
      h("span", { class: "pill" + (p.user_id ? " on" : ""), style: "flex:none" }, p.user_id ? "Linked" : "Not linked")));
    inv.forEach((i) => card.append(h("div", { class: "invrow", style: "border:0;padding:0 0 6px 36px" },
      h("span", { class: "note" }, i.email),
      h("button", { class: "btn link", onclick: () => removeInvite(i.email) }, "Remove"))));
  }
  card.append(h("div", { class: "stack", style: "margin-top:12px" }, sel, mail,
    h("button", { class: "btn", onclick: () => addInvite(sel.value, mail.value) }, "Add invite")));
  return card;
}


// ---- scores
const scores = { data: null, loading: false, error: null, offset: 0, timer: null, mine: lsGet("league.scoresMine") === "1" };
// The signed-in manager, when their account is linked.
const myManager = () => { const p = myProfile(); return p ? state.managers.find((m) => m.name === p.manager_name) : null; };
const touchesManager = (g, m) => [g.away.abbr, g.home.abbr].some((a) => a && m.teams.includes(a));
async function loadScores() {
  scores.loading = true;
  try {
    const res = await fetch(`${BASE}/functions/v1/scores`, { headers: { apikey: KEY, Authorization: "Bearer " + KEY } });
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || "Couldn't load scores.");
    scores.data = body; scores.error = null; scores.at = Date.now();
  } catch (e) { scores.error = scores.data ? null : e.message; }
  scores.loading = false;
  if (["#/scores", "#/nba"].includes(location.hash || "")) render();
}
function startScoresPolling() {
  stopScoresPolling();
  scores.timer = setInterval(() => {
    if (document.visibilityState === "visible" && location.hash === "#/scores") loadScores();
  }, 30000);
}
function stopScoresPolling() { clearInterval(scores.timer); scores.timer = null; }

function ownersOf(abbr) {
  if (!abbr) return [];
  const counts = new Map();
  for (const m of state.managers) for (const a of m.teams) if (a === abbr) counts.set(m, (counts.get(m) || 0) + 1);
  return [...counts.entries()];
}
const dayLabel = (d, offset) => {
  const dt = new Date(+d.date.slice(0, 4), +d.date.slice(4, 6) - 1, +d.date.slice(6, 8));
  return [offset === 0 ? "Today" : offset < 0 ? "Yesterday" : "Tomorrow",
          dt.toLocaleDateString([], { weekday: "short", month: "numeric", day: "numeric" })];
};
function GameSide(sd, game, me = null) {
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
function tvText(g) {
  const tv = g.tv || {};
  if ((tv.national || []).length) return tv.national.slice(0, 2).join(" · ");
  return [["away", g.away], ["home", g.home]]
    .filter(([k]) => (tv[k] || []).length)
    .map(([k, sd]) => `${sd.abbr || sd.espnAbbr} ${tv[k][0]}`)
    .join(" · ");
}
function GameCard(g, me = null) {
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
function ScoresView() {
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


// ---- NBA tab: conference standings with league owners
let nbaConf = lsGet("league.nbaConf") === "West" ? "West" : "East";
let nbaMore = lsGet("league.nbaMore") === "1";
function todaysGames() { return scores.data?.days?.find((d) => d.offset === 0)?.games || []; }
function gameFor(abbr) { return todaysGames().find((g) => g.away.abbr === abbr || g.home.abbr === abbr); }
function OwnerChips(abbr, me) {
  const owners = ownersOf(abbr);
  if (!owners.length) return h("span", { class: "undrafted" }, "Undrafted");
  return h("div", { class: "owners" }, owners.map(([m, n]) =>
    h("span", { class: "owner" + (me && m.id === me.id ? " me" : "") }, Avatar(m.name, m.color, 16), m.name + (n > 1 ? " ×" + n : ""))));
}
function TodayStrip() {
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
// 🔥 8+ wins in the last 10 or a 5+ game win streak; 🧊 2 or fewer, or a 5+ game losing streak.
function formOf(r) {
  if (!r) return null;
  const w10 = parseInt(r.l10, 10), m = /^([WL])(\d+)$/.exec(r.streak || "");
  if ((Number.isFinite(w10) && w10 >= 8) || (m && m[1] === "W" && +m[2] >= 5)) return "hot";
  if ((Number.isFinite(w10) && w10 <= 2) || (m && m[1] === "L" && +m[2] >= 5)) return "cold";
  return null;
}
const FormIcon = (r) => {
  const f = formOf(r);
  if (!f) return null;
  const label = f === "hot" ? `Hot: ${r.l10} in the last 10${r.streak ? ", streak " + r.streak : ""}` : `Cold: ${r.l10} in the last 10${r.streak ? ", streak " + r.streak : ""}`;
  return h("span", { class: "form", role: "img", "aria-label": label, title: label }, f === "hot" ? "🔥" : "🧊");
};
function NbaView() {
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
  pad.append(h("p", { class: "note legend" }, "🔥 8+ wins in the last 10   🧊 2 or fewer"),
    h("p", { class: "note", style: "text-align:center;margin:4px 0 0" }, "Top 6 make the playoffs. Seeds 7–10 go to the play-in."));
  return root;
}

// ---- appearance
async function chooseTheme(t) {
  applyTheme(t); render();
  if (state.user) {
    try { await req("/auth/v1/user", { method: "PUT", body: { data: { theme: t } } }); }
    catch { toast("Couldn't save to your account. It's saved on this device.", true); }
  }
}
function AppearanceCard() {
  const labels = { system: "System", light: "Light", dark: "Dark" };
  return h("div", { class: "card stack" }, h("h3", { style: "margin:0" }, "Appearance"),
    h("div", { class: "seg small", role: "radiogroup", "aria-label": "Appearance" }, THEMES.map((t) =>
      h("button", { role: "radio", "aria-checked": String(theme === t), class: theme === t ? "on" : "", onclick: () => chooseTheme(t) }, h("b", {}, labels[t])))),
    h("p", { class: "note", style: "margin:0" }, state.user
      ? "Saved to your account, so it follows you to any device."
      : "Saved on this device. Sign in to keep it on every device."));
}

function AboutFooter() {
  const repo = CFG.repoUrl && /^https:\/\/github\.com\//.test(CFG.repoUrl) ? CFG.repoUrl : null;
  return h("footer", { class: "about" },
    h("span", {}, `${CFG.title} v${CFG.version || "1.0"}`),
    repo ? h("a", { href: repo, target: "_blank", rel: "noopener" },
      h("svg", { viewBox: "0 0 16 16", "aria-hidden": "true" }, h("path", { d: "M8 0C3.58 0 0 3.58 0 8a8 8 0 0 0 5.47 7.59c.4.07.55-.17.55-.38v-1.33c-2.23.48-2.7-1.07-2.7-1.07-.36-.92-.89-1.17-.89-1.17-.73-.5.06-.49.06-.49.8.06 1.23.83 1.23.83.72 1.23 1.88.87 2.34.67.07-.52.28-.87.5-1.07-1.78-.2-3.65-.89-3.65-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.6 7.6 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.28.82 2.15 0 3.07-1.87 3.75-3.66 3.95.29.25.54.73.54 1.48v2.2c0 .21.15.46.55.38A8 8 0 0 0 16 8c0-4.42-3.58-8-8-8Z" })),
      "View on GitHub") : null);
}


// ---- game page
const game = { id: null, data: null, error: null, loading: false, tab: 0, timer: null };
async function loadGame(id) {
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
function startGamePolling() {
  stopGamePolling();
  game.timer = setInterval(() => {
    if (document.visibilityState === "visible" && game.data?.state === "in" && location.hash.startsWith("#/game/")) loadGame(game.id);
  }, 30000);
}
function stopGamePolling() { clearInterval(game.timer); game.timer = null; }

function GameHeaderSide(t, d) {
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
const section = (title, ...kids) => h("section", { class: "gsec" }, h("h2", {}, title), ...kids);

function LineScore(d) {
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

function Leaders(d) {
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

function TeamStats(d) {
  if (d.state === "pre" || !d.teamStats) return null;
  const ts = d.teamStats;
  const rows = ts.labels.map((l, i) => [l, ts.away[i], ts.home[i]]).filter(([, a, b]) => a || b);
  if (!rows.length) return null;
  const [away, home] = d.teams;
  return section("Team stats", h("div", { class: "tstats num" },
    h("div", { class: "trow2 head" }, h("span", {}, away.abbr || away.espnAbbr), h("span", {}), h("span", {}, home.abbr || home.espnAbbr)),
    rows.map(([l, a, b]) => h("div", { class: "trow2" }, h("span", {}, a), h("span", { class: "lbl" }, l), h("span", {}, b)))));
}

function BoxScore(d) {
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

function Preview(d) {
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

function GameView(id) {
  const root = h("div", {}, h("div", { class: "pagehead", style: "padding-bottom:12px" }, h("a", { class: "back", href: gameFrom === "nba" ? "#/nba" : "#/scores" }, gameFrom === "nba" ? "‹ NBA" : "‹ Scores")));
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

// ---- me / sign in
let signInStage = { step: "email", email: "", mode: "link" };
function MeView() {
  const root = h("div", {}, h("div", { class: "pagehead" }, h("h1", {}, state.user ? "Me" : "Sign in")));
  const pad = h("div", { class: "pad", style: "margin-top:10px" });
  root.append(pad);
  if (!state.user) { pad.append(SignInCard(), AppearanceCard(), AboutFooter()); return root; }

  const prof = myProfile();
  const mgr = prof && state.managers.find((m) => m.name === prof.manager_name);
  const color = mgr?.color || "#64748B";
  const label = h("label", { style: "cursor:pointer;position:relative;display:inline-block" },
    Avatar(prof?.manager_name || state.user.email, color, 96),
    h("input", { class: "file", type: "file", accept: "image/*", onchange: (e) => e.target.files[0] && uploadAvatar(e.target.files[0]), "aria-label": "Choose a profile photo", disabled: !prof }));
  pad.append(h("div", { class: "me-hero" }, label,
    h("h2", {}, prof ? prof.manager_name : "Not linked yet"),
    h("div", { class: "note" }, state.user.email),
    h("div", { class: "inline", style: "justify-content:center" },
      state.isCommish ? h("span", { class: "pill on" }, "Commissioner") : null,
      prof ? h("span", { class: "pill" }, "Linked") : null)));

  if (prof) {
    pad.append(h("div", { class: "card stack" }, h("h3", { style: "margin:0" }, "Profile photo"),
      h("p", { class: "note", style: "margin:0" }, "Tap your picture, or use the button below. It's cropped to a square and shrunk automatically."),
      h("div", { class: "inline" },
        h("label", { class: "btn", style: "display:inline-flex;align-items:center;position:relative;cursor:pointer" }, "Choose photo",
          h("input", { class: "file", type: "file", accept: "image/*", onchange: (e) => e.target.files[0] && uploadAvatar(e.target.files[0]) })),
        prof.avatar_url ? h("button", { class: "btn danger", onclick: removeAvatar }, "Remove") : null)));
  } else {
    pad.append(h("div", { class: "card stack" }, h("h3", { style: "margin:0" }, "Waiting for an invite"),
      h("p", { class: "note", style: "margin:0" }, `Ask the commissioner to add ${state.user.email} next to your name under Rosters › Who can sign in. Then check again.`),
      h("button", { class: "btn outline", onclick: async () => { await reloadAll(); toast(myProfile() ? "Linked!" : "Still not linked."); } }, "Check again")));
  }

  if (state.isCommish) {
    const locked = state.season?.rosters_locked ?? true;
    const link = (href, title, sub) => h("a", { class: "clink", href },
      h("span", {}, h("b", {}, title), h("small", {}, sub)), h("span", { class: "chev", "aria-hidden": "true" }, "›"));
    pad.append(h("div", { class: "card commish" },
      h("div", { class: "chead" }, h("h3", { style: "margin:0" }, "Commissioner"), h("span", { class: "pill on" }, "Only you see this")),
      link("#/admin/rosters", "Rosters", locked ? "Locked · unlock to edit teams or add managers" : "Unlocked · editing is open"),
      link("#/admin/invites", "Who can sign in", `${state.profiles.filter((p) => p.user_id).length} of ${state.managers.length} managers linked`),
      link("#/admin/lines", "Vegas lines", `${Object.keys(state.lines || {}).length} of ${Object.keys(state.teams).length} teams entered`),
      link("#/admin/season", "Start a new season", state.season ? `Current season: ${state.season.name}` : "")));
  }
  pad.append(AppearanceCard());
  const pw = h("input", { type: "password", placeholder: "New password (8+ characters)", autocomplete: "new-password", minlength: 8 });
  pad.append(h("div", { class: "card stack" }, h("h3", { style: "margin:0" }, "Password (optional)"),
    h("p", { class: "note", style: "margin:0" }, "Sign-in links work fine on their own. Set a password if you'd like a second way in."), pw,
    h("button", { class: "btn outline", onclick: async () => {
      if (pw.value.length < 8) return toast("Use at least 8 characters.", true);
      try { await req("/auth/v1/user", { method: "PUT", body: { password: pw.value } }); pw.value = ""; toast("Password saved."); }
      catch (e) { toast(e.message, true); } } }, "Save password")));
  pad.append(h("button", { class: "btn danger", style: "width:100%", onclick: signOut }, "Sign out"));
  pad.append(AboutFooter());
  return root;
}

function SignInCard() {
  const card = h("div", { class: "card stack" });
  const s = signInStage;
  const email = h("input", { type: "email", placeholder: "you@example.com", autocomplete: "email", inputmode: "email", value: s.email, "aria-label": "Email" });
  if (s.mode === "password") {
    const pw = h("input", { type: "password", placeholder: "Password", autocomplete: "current-password", "aria-label": "Password" });
    card.append(email, pw,
      h("button", { class: "btn", onclick: async () => {
        try { setSession(await req("/auth/v1/token?grant_type=password", { method: "POST", body: { email: email.value.trim(), password: pw.value } }));
              await afterSignIn(); } catch (e) { toast(e.message, true); } } }, "Sign in"),
      h("button", { class: "btn link", onclick: () => { s.mode = "link"; s.email = email.value; render(); } }, "Email me a link instead"));
    return card;
  }
  if (s.step === "email") {
    card.append(h("p", { class: "note", style: "margin:0" }, "Enter your email and we'll send you a sign-in link. No password needed."), email,
      h("button", { class: "btn", onclick: async (e) => {
        const addr = email.value.trim().toLowerCase();
        if (!addr.includes("@")) return toast("Enter a valid email.", true);
        e.target.disabled = true;
        try {
          await req("/auth/v1/otp?redirect_to=" + encodeURIComponent(location.origin + location.pathname), { method: "POST", body: { email: addr, create_user: true } });
          s.email = addr; s.step = "sent"; render();
        } catch (err) { toast(err.message, true); e.target.disabled = false; } } }, "Email me a sign-in link"),
      h("button", { class: "btn link", onclick: () => { s.mode = "password"; s.email = email.value; render(); } }, "Use a password instead"));
    return card;
  }
  const code = h("input", { type: "text", inputmode: "numeric", autocomplete: "one-time-code", placeholder: "Code from the email", maxlength: 10, "aria-label": "Code from the email" });
  card.append(h("h3", { style: "margin:0" }, "Check your email"),
    h("p", { class: "note", style: "margin:0" }, `We sent a link to ${s.email}. Tap it to finish signing in. If you installed this app on your Home Screen and the link opens Safari instead, type the code from the email here.`),
    code,
    h("button", { class: "btn", onclick: async () => {
      try { setSession(await req("/auth/v1/verify", { method: "POST", body: { type: "email", email: s.email, token: code.value.trim() } }));
            await afterSignIn(); } catch (e) { toast(e.message, true); } } }, "Sign in with code"),
    h("button", { class: "btn link", onclick: () => { s.step = "email"; render(); } }, "Use a different email"));
  return card;
}

async function afterSignIn() {
  signInStage = { step: "email", email: "", mode: "link" };
  await loadUser(); await load();
  location.hash = "#/me"; render();
  toast(myProfile() ? `Welcome, ${myProfile().manager_name}!` : "Signed in.");
}
async function signOut() {
  try { await req("/auth/v1/logout", { method: "POST" }); } catch {}
  setSession(null); state.user = null; state.isCommish = false; state.invites = [];
  await load(); render(); toast("Signed out.");
}

// ---------------------------------------------------------------- actions
async function setLocked(v) {
  try { await rest(`seasons?id=eq.${state.season.id}`, { method: "PATCH", body: { rosters_locked: v }, headers: MIN });
        toast(v ? "Rosters locked." : "Rosters unlocked."); await load(); render(); }
  catch (e) { toast(e.message, true); }
}
async function setTeam(m, slot, abbr, selectEl) {
  const before = m.teams[slot - 1];
  m.teams[slot - 1] = abbr;
  try { await rest(`roster_slots?manager_id=eq.${m.id}&slot=eq.${slot}`, { method: "PATCH", body: { team_abbr: abbr }, headers: MIN });
        toast("Saved"); }
  catch (e) { m.teams[slot - 1] = before; selectEl.value = before || ""; toast(e.message, true); }
}
async function addManager(name) {
  name = name.trim();
  if (!name) return toast("Enter a name first.", true);
  try {
    const created = await rest("managers", { method: "POST", body: { season_id: state.season.id, name, color: MANAGER_COLORS[state.managers.length % MANAGER_COLORS.length],
      sort_order: Math.max(-1, ...state.managers.map((m) => m.sort)) + 1 }, headers: { Prefer: "return=representation" } });
    await rest("roster_slots", { method: "POST", body: [1, 2, 3, 4, 5].map((slot) => ({ manager_id: created[0].id, slot, team_abbr: null })), headers: MIN });
    await rest("profiles?on_conflict=manager_name", { method: "POST", body: { manager_name: name }, headers: { Prefer: "resolution=ignore-duplicates,return=minimal" } });
    toast(`${name} added. Pick five teams.`); await reloadAll();
  } catch (e) { toast(e.message, true); }
}
async function addInvite(manager_name, email) {
  email = email.trim().toLowerCase();
  if (!email.includes("@")) return toast("Enter a valid email.", true);
  try { await rest("invites?on_conflict=email", { method: "POST", body: { email, manager_name }, headers: { Prefer: "resolution=merge-duplicates,return=minimal" } });
        toast("Invite saved."); state.invites = await rest("invites?select=*&order=created_at.asc"); render(); }
  catch (e) { toast(e.message, true); }
}
async function removeInvite(email) {
  try { await rest("invites?email=eq." + encodeURIComponent(email), { method: "DELETE", headers: MIN });
        state.invites = state.invites.filter((i) => i.email !== email); render(); }
  catch (e) { toast(e.message, true); }
}

async function squarePhoto(file, size = 256) {
  const bmp = await createImageBitmap(file);
  const side = Math.min(bmp.width, bmp.height);
  const c = document.createElement("canvas"); c.width = c.height = size;
  c.getContext("2d").drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, size, size);
  return await new Promise((res, rej) => c.toBlob((b) => b ? res(b) : rej(new Error("Couldn't read that image.")), "image/jpeg", 0.85));
}
async function uploadAvatar(file) {
  try {
    toast("Uploading…");
    const blob = await squarePhoto(file);
    const path = `${state.user.id}/avatar.jpg`;
    await req(`/storage/v1/object/avatars/${path}`, { method: "POST", body: blob, raw: true, headers: { "Content-Type": "image/jpeg", "x-upsert": "true" } });
    const url = `${BASE}/storage/v1/object/public/avatars/${path}?v=${Date.now()}`;
    await rest(`profiles?user_id=eq.${state.user.id}`, { method: "PATCH", body: { avatar_url: url, updated_at: new Date().toISOString() }, headers: MIN });
    await load(); render(); toast("Photo updated.");
  } catch (e) { toast(e.message || "Upload failed.", true); }
}
async function removeAvatar() {
  try {
    await req(`/storage/v1/object/avatars/${state.user.id}/avatar.jpg`, { method: "DELETE" }).catch(() => {});
    await rest(`profiles?user_id=eq.${state.user.id}`, { method: "PATCH", body: { avatar_url: null, updated_at: new Date().toISOString() }, headers: MIN });
    await load(); render(); toast("Photo removed.");
  } catch (e) { toast(e.message, true); }
}

function shortAgo(d) {
  const m = Math.max(0, Math.round((Date.now() - d) / 60000));
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const hrs = Math.round(m / 60);
  if (hrs < 24) return `${hrs} hr${hrs > 1 ? "s" : ""} ago`;
  const days = Math.round(hrs / 24);
  return `${days} day${days > 1 ? "s" : ""} ago`;
}
function SyncPill(prefix, when) {
  return h("div", { class: "syncpill" },
    h("svg", { viewBox: "0 0 24 24", "aria-hidden": "true" }, h("circle", { cx: 12, cy: 12, r: 9 }), h("path", { d: "M12 7v5l3 2" })),
    h("span", { class: "since", "data-ts": when ? String(when) : "", "data-prefix": prefix }, pillText(prefix, when ? new Date(when) : null)));
}
function pillText(prefix, d) { return prefix + (d ? " · Last update " + shortAgo(d) : ""); }
function syncText(d) { return "Every 5 min during games" + (d ? " · Updated " + shortAgo(d) : ""); }
setInterval(() => {
  document.querySelectorAll(".since[data-ts]").forEach((el) => {
    if (!el.dataset.ts) return;
    const d = new Date(+el.dataset.ts);
    el.textContent = el.dataset.prefix ? pillText(el.dataset.prefix, d) : syncText(d);
  });
}, 30000);

// ---------------------------------------------------------------- pull to refresh
// Drag down from the top of any screen to reload what it shows.
(function pullToRefresh() {
  const el = document.getElementById("ptr");
  if (!el) return;
  const PULL = 70;
  let startY = null, dist = 0, busy = false;
  const show = (d) => {
    const t = Math.min(d, PULL * 1.4);
    el.style.opacity = String(Math.min(1, t / PULL));
    el.style.transform = `translateY(${t - 50}px) rotate(${t * 4}deg)`;
  };
  const reset = () => { el.style.transition = "transform .2s, opacity .2s"; el.style.opacity = "0"; el.style.transform = "translateY(-60px)";
    setTimeout(() => { el.style.transition = ""; }, 220); };
  async function refreshView() {
    const hash = location.hash || "#/";
    if (hash === "#/scores") await loadScores();
    else if (hash.startsWith("#/game/")) await loadGame(decodeURIComponent(hash.slice(7)));
    else { await load(); render(); }
  }
  window.addEventListener("touchstart", (e) => {
    if (busy || window.scrollY > 0 || e.touches.length !== 1) { startY = null; return; }
    startY = e.touches[0].clientY; dist = 0;
  }, { passive: true });
  window.addEventListener("touchmove", (e) => {
    if (startY == null) return;
    dist = e.touches[0].clientY - startY;
    if (dist > 0 && window.scrollY <= 0) show(dist * 0.6); else { dist = 0; reset(); }
  }, { passive: true });
  window.addEventListener("touchend", async () => {
    if (startY == null) return;
    startY = null;
    if (dist * 0.6 < PULL) { reset(); return; }
    busy = true; el.classList.add("spin"); el.style.transform = "translateY(10px)"; el.style.opacity = "1";
    try { await refreshView(); } finally { busy = false; el.classList.remove("spin"); reset(); }
  });
})();

// ---------------------------------------------------------------- keep pinned bars in place
// Some Android browsers (seen on Surface Duo) leave fixed elements at their old position
// after rotating or moving between screens. After any resize, make the browser re-place them.
(function repinFixedBars() {
  let t;
  const repin = () => {
    clearTimeout(t);
    t = setTimeout(() => {
      for (const id of ["tabs", "toast", "ptr"]) {
        const el = document.getElementById(id);
        if (!el) continue;
        el.style.position = "absolute";
        void el.offsetHeight;          // force a layout pass
        el.style.position = "";
      }
    }, 120);
  };
  window.addEventListener("resize", repin);
  window.addEventListener("orientationchange", repin);
  window.visualViewport?.addEventListener("resize", repin);
  screen.orientation?.addEventListener?.("change", repin);
})();

// ---------------------------------------------------------------- router
// The tab a game page was opened from (Scores or NBA), so "back" returns there.
let gameFrom = "scores";
function render() {
  const hash = location.hash || "#/";
  if (hash === "#/nba") gameFrom = "nba";
  else if (hash === "#/scores") gameFrom = "scores";
  else if (!hash.startsWith("#/game/")) gameFrom = "scores";
  let view, tab = "standings";
  if (state.loading && !state.managers.length) view = h("div", { class: "boot" }, "Loading…");
  else if (hash.startsWith("#/m/")) view = ManagerView(hash.slice(4));
  else if (hash.startsWith("#/game/")) {
    tab = gameFrom;
    const id = decodeURIComponent(hash.slice(7));
    if (game.id !== id && !game.loading) loadGame(id);
    view = GameView(id); startGamePolling();
  }
  else if (hash === "#/scores") { tab = "scores"; view = ScoresView(); if (!scores.data && !scores.loading && !scores.error) loadScores(); startScoresPolling(); }
  else if (hash === "#/nba") { tab = "nba"; view = NbaView(); if (!scores.data && !scores.loading) loadScores(); }
  else if (hash === "#/admin/rosters" || hash === "#/rosters") { tab = "me"; view = state.isCommish ? RostersView() : MeView(); }
  else if (hash === "#/admin/invites") { tab = "me"; view = state.isCommish ? InvitesView() : MeView(); }
  else if (hash === "#/admin/season") { tab = "me"; view = state.isCommish ? SeasonView() : MeView(); }
  else if (hash === "#/admin/lines") { tab = "me"; view = state.isCommish ? LinesView() : MeView(); }
  else if (hash === "#/me") { tab = "me"; view = MeView(); }
  else view = StandingsView();
  if (tab !== "scores" || hash.startsWith("#/game/")) stopScoresPolling();
  if (!hash.startsWith("#/game/")) stopGamePolling();
  $app.replaceChildren(view);
  document.querySelectorAll("#tabs a").forEach((a) => a.classList.toggle("on", a.dataset.tab === tab));
}
let lastRoute = "";
window.addEventListener("hashchange", () => {
  const prevTop = lastRoute; lastRoute = location.hash;
  if (location.hash === "#/scores" && prevTop !== location.hash) { scores.error = null; loadScores(); }
  if (location.hash.startsWith("#/game/") && prevTop !== location.hash) {
    const id = decodeURIComponent(location.hash.slice(7));
    if (game.id === id) loadGame(id);
  }
  render(); if (prevTop !== location.hash) window.scrollTo(0, 0);
});
document.addEventListener("visibilitychange", async () => { if (document.visibilityState === "visible" && state.managers.length) { await load(); render(); } });

// ---------------------------------------------------------------- start
(async function start() {
  applyTheme(theme);
  // Coming back from a magic link: tokens arrive in the URL hash.
  if (location.hash.includes("access_token=") || location.hash.includes("error_description=")) {
    const p = new URLSearchParams(location.hash.slice(1));
    history.replaceState(null, "", location.pathname + "#/me");
    if (p.get("access_token")) {
      setSession({ access_token: p.get("access_token"), refresh_token: p.get("refresh_token"), expires_in: +p.get("expires_in") || 3600 });
      lsSet("league.justLinked", "1");
    } else setTimeout(() => toast(p.get("error_description").replace(/\+/g, " "), true), 400);
  }
  const fromLink = !!session && lsGet("league.justLinked") === "1";
  render();
  await Promise.all([load(), loadUser()]);
  if (state.user) await load();
  render();
  if (fromLink && state.user) { lsSet("league.justLinked", null); toast(myProfile() ? `Welcome, ${myProfile().manager_name}!` : "Signed in."); }
})();
})();
