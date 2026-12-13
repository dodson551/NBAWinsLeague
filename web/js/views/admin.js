// Commissioner screens: rosters, sign-in invites, Vegas lines and new seasons.
import { h, toast } from "../core/dom.js";
import { render } from "../core/render.js";
import { MANAGER_COLORS } from "../core/config.js";
import { rest, MIN } from "../core/api.js";
import { state, load, reloadAll, totalOf } from "../core/state.js";
import { Avatar, Badge, recText } from "../ui/components.js";

// ---- rosters
export const backToMe = () => h("div", { class: "pagehead", style: "padding-bottom:4px" }, h("a", { class: "back", href: "#/me" }, "‹ Me"));
export function LockCard() {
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
export function RostersView() {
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

export function InvitesView() {
  const root = h("div", {}, backToMe(), h("div", { class: "pagehead", style: "padding-top:0" }, h("h1", {}, "Who can sign in")));
  root.append(h("div", { class: "pad", style: "margin-top:10px" }, InvitesCard()));
  return root;
}
export function LinesView() {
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
export function SeasonView() {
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

export function InvitesCard() {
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

// ---------------------------------------------------------------- actions
export async function setLocked(v) {
  try { await rest(`seasons?id=eq.${state.season.id}`, { method: "PATCH", body: { rosters_locked: v }, headers: MIN });
        toast(v ? "Rosters locked." : "Rosters unlocked."); await load(); render(); }
  catch (e) { toast(e.message, true); }
}
export async function setTeam(m, slot, abbr, selectEl) {
  const before = m.teams[slot - 1];
  m.teams[slot - 1] = abbr;
  try { await rest(`roster_slots?manager_id=eq.${m.id}&slot=eq.${slot}`, { method: "PATCH", body: { team_abbr: abbr }, headers: MIN });
        toast("Saved"); }
  catch (e) { m.teams[slot - 1] = before; selectEl.value = before || ""; toast(e.message, true); }
}
export async function addManager(name) {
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
export async function addInvite(manager_name, email) {
  email = email.trim().toLowerCase();
  if (!email.includes("@")) return toast("Enter a valid email.", true);
  try { await rest("invites?on_conflict=email", { method: "POST", body: { email, manager_name }, headers: { Prefer: "resolution=merge-duplicates,return=minimal" } });
        toast("Invite saved."); state.invites = await rest("invites?select=*&order=created_at.asc"); render(); }
  catch (e) { toast(e.message, true); }
}
export async function removeInvite(email) {
  try { await rest("invites?email=eq." + encodeURIComponent(email), { method: "DELETE", headers: MIN });
        state.invites = state.invites.filter((i) => i.email !== email); render(); }
  catch (e) { toast(e.message, true); }
}
