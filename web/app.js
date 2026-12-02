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

function standings() {
  const totals = state.managers.map((m) => ({ m, total: totalOf(m) }));
  return totals.map((x, i) => ({ ...x, i }))
    .sort((a, b) => b.total - a.total || a.i - b.i)
    .map(({ m, total }) => {
      const rank = 1 + totals.filter((o) => o.total > total).length;
      const tied = totals.filter((o) => o.total === total).length > 1;
      const p = state.prev[m.id];
      return { manager: m, total, rank, tied, delta: p == null ? null : p - rank,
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
      rest(`team_records?season_id=${sid}&select=team_abbr,wins,losses,updated_at`),
      rest(`weekly_snapshots?season_id=${sid}&select=week,manager_id,rank&order=week.desc&limit=60`),
      rest("profiles?select=manager_name,avatar_url,user_id")
    ]);
    state.season = season;
    state.teams = Object.fromEntries(teams.map((t) => [t.abbr, t]));
    state.managers = managers.map((m) => {
      const slots = Array(5).fill(null);
      for (const s of m.roster_slots) if (s.slot >= 1 && s.slot <= 5) slots[s.slot - 1] = s.team_abbr;
      return { id: m.id, name: m.name, color: m.color, sort: m.sort_order, teams: slots };
    });
    state.records = Object.fromEntries(records.map((r) => [r.team_abbr, r]));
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
function Badge(team, abbr, { w, hgt = 44, stripe = 5, fs = 14 } = {}) {
  const b = h("div", { class: "badge", style: `height:${hgt}px;font-size:${fs}px;background:${team ? team.primary_color : "var(--raised)"};` +
    (w ? `width:${w}px;flex:none;` : "width:100%;") + (team ? "" : "color:var(--muted);") },
    h("span", {}, abbr || "—"),
    team ? h("i", { style: `height:${stripe}px;background:${team.secondary_color}` }) : null);
  return b;
}
function Delta(d) {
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
      h("span", {}, state.season ? `${state.season.name} season` : ""),
      h("span", {}, upd ? "Updated " + relTime(upd) : "")));
}

function StandingsView() {
  const root = h("div", {}, Hero());
  if (state.error && !state.managers.length) {
    root.append(h("div", { class: "pad card" }, h("p", { class: "err" }, state.error),
      h("button", { class: "btn", onclick: reloadAll }, "Try again")));
    return root;
  }
  root.append(h("div", { class: "cols" }, h("span", { class: "r" }, "RANK"), h("span", {}, "MANAGER"), h("span", { class: "w" }, "WINS")));
  for (const r of standings()) {
    root.append(h("a", { class: "row", href: "#/m/" + r.manager.id, "aria-label": `${r.manager.name}, rank ${r.label}, ${r.total} wins` },
      h("div", { class: "rank" }, h("b", {}, r.label), Delta(r.delta)),
      Avatar(r.manager.name, r.manager.color, 44),
      h("div", { class: "who" },
        h("div", { class: "name" }, r.manager.name),
        h("div", { class: "chips" }, r.manager.teams.map((a) =>
          h("div", { class: "chip" }, Badge(a && state.teams[a], a || "", { hgt: 20, stripe: 3, fs: 10 }),
            h("div", { class: "rec num" }, recText(a)))))),
      h("div", { class: "wins num" }, r.total)));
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
      h("div", { class: "note" }, `Rank ${row.label} of ${rows.length}` + (behind > 0 ? ` · ${behind} behind the lead` : " · League leader"))),
    h("div", { class: "big" }, h("b", { class: "num" }, row.total), h("small", {}, "TOTAL WINS"))));
  row.manager.teams.forEach((abbr, i) => {
    const team = abbr && state.teams[abbr];
    const w = winsOf(abbr), share = row.total > 0 ? w / row.total : 0;
    root.append(h("div", { class: "trow", style: team ? `background:linear-gradient(90deg,${team.primary_color}1f,${team.primary_color}1f,${team.secondary_color}1f)` : "" },
      h("div", { class: "idx" }, i + 1),
      Badge(team, abbr || "", { w: 52, hgt: 44, stripe: 6 }),
      h("div", { class: "mid" },
        h("div", { class: "top" }, h("span", { class: "tn" }, team ? team.name : "No team picked"),
          h("span", { class: "rec num" }, abbr && state.records[abbr] ? recText(abbr) : "0-0")),
        h("div", { class: "bar" }, h("i", { style: `width:${Math.round(share * 100)}%;background:${team ? team.primary_color : "var(--accent)"}` })),
        h("small", {}, `${Math.round(share * 100)}% of total`))));
  });
  return root;
}

// ---- rosters
function RostersView() {
  const locked = state.season?.rosters_locked ?? true;
  const edit = state.isCommish && !locked;
  const teamList = Object.values(state.teams).sort((a, b) => a.abbr.localeCompare(b.abbr));
  const root = h("div", {}, h("div", { class: "pagehead" }, h("h1", {}, "Rosters")));
  const pad = h("div", { class: "pad", style: "margin-top:10px" });
  root.append(pad);

  const lock = h("div", { class: "card lock" },
    h("span", { "aria-hidden": "true" }, locked ? "🔒" : "🔓"),
    h("div", { class: "txt" }, locked ? "Rosters are locked." : "Rosters are unlocked.",
      !state.isCommish && locked ? h("div", { class: "note" }, "Only the commissioner can change them.") : null));
  if (state.isCommish) {
    lock.append(locked
      ? h("button", { class: "btn outline", onclick: async () => {
          if (!confirm("Unlock rosters for a new season? Changes update the standings for everyone right away.")) return;
          await setLocked(false); } }, "Edit for new season")
      : h("button", { class: "btn", onclick: () => setLocked(true) }, "Lock rosters"));
  }
  pad.append(lock);

  for (const m of state.managers) {
    const card = h("div", { class: "card" },
      h("div", { class: "head" }, Avatar(m.name, m.color, 32), h("b", {}, m.name),
        h("span", { class: "tot num" }, `${totalOf(m)} wins`)));
    const grid = h("div", { class: "grid2" });
    m.teams.forEach((abbr, i) => {
      const team = abbr && state.teams[abbr];
      const label = team ? `${abbr} · ${team.name}` : "No team";
      let control;
      if (edit) {
        control = h("select", { "aria-label": `${m.name} team ${i + 1}`, onchange: (e) => setTeam(m, i + 1, e.target.value || null, e.target) },
          h("option", { value: "" }, "Choose team"),
          teamList.map((t) => h("option", { value: t.abbr, selected: t.abbr === abbr }, `${t.abbr} · ${t.name}`)));
      } else control = h("div", { class: "field" }, label);
      grid.append(h("div", { class: "slot" },
        h("label", {}, h("span", { class: "dot", style: team ? `background:${team.primary_color};border-color:${team.secondary_color}` : "" }), `TEAM ${i + 1}`),
        control));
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
  if (state.isCommish) {
    pad.append(InvitesCard());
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
  }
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

// ---- me / sign in
let signInStage = { step: "email", email: "", mode: "link" };
function MeView() {
  const root = h("div", {}, h("div", { class: "pagehead" }, h("h1", {}, state.user ? "Me" : "Sign in")));
  const pad = h("div", { class: "pad", style: "margin-top:10px" });
  root.append(pad);
  if (!state.user) { pad.append(SignInCard()); return root; }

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

  const pw = h("input", { type: "password", placeholder: "New password (8+ characters)", autocomplete: "new-password", minlength: 8 });
  pad.append(h("div", { class: "card stack" }, h("h3", { style: "margin:0" }, "Password (optional)"),
    h("p", { class: "note", style: "margin:0" }, "Sign-in links work fine on their own. Set a password if you'd like a second way in."), pw,
    h("button", { class: "btn outline", onclick: async () => {
      if (pw.value.length < 8) return toast("Use at least 8 characters.", true);
      try { await req("/auth/v1/user", { method: "PUT", body: { password: pw.value } }); pw.value = ""; toast("Password saved."); }
      catch (e) { toast(e.message, true); } } }, "Save password")));
  pad.append(h("button", { class: "btn danger", style: "width:100%", onclick: signOut }, "Sign out"));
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

// ---------------------------------------------------------------- router
function render() {
  const hash = location.hash || "#/";
  let view, tab = "standings";
  if (state.loading && !state.managers.length) view = h("div", { class: "boot" }, "Loading…");
  else if (hash.startsWith("#/m/")) view = ManagerView(hash.slice(4));
  else if (hash === "#/rosters") { tab = "rosters"; view = RostersView(); }
  else if (hash === "#/me") { tab = "me"; view = MeView(); }
  else view = StandingsView();
  $app.replaceChildren(view);
  document.querySelectorAll("#tabs a").forEach((a) => a.classList.toggle("on", a.dataset.tab === tab));
}
let lastRoute = "";
window.addEventListener("hashchange", () => {
  const prevTop = lastRoute; lastRoute = location.hash;
  render(); if (prevTop !== location.hash) window.scrollTo(0, 0);
});
document.addEventListener("visibilitychange", async () => { if (document.visibilityState === "visible" && state.managers.length) { await load(); render(); } });

// ---------------------------------------------------------------- start
(async function start() {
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
