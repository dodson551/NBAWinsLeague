import { BASE } from "../core/config.js";
import { h, toast, lsSet } from "../core/dom.js";
import { render } from "../core/render.js";
import { THEMES, theme, applyTheme } from "../core/theme.js";
import { req, rest, setSession, MIN } from "../core/api.js";
import { state, load, loadUser, reloadAll, myProfile } from "../core/state.js";
import { Avatar, AboutFooter } from "../ui/components.js";
import { push, KINDS, refreshPush, turnOn, turnOff, setPref, sendTest, forgetDevice } from "../core/push.js";

// ---- appearance
export async function chooseTheme(t) {
  applyTheme(t); render();
  if (state.user) {
    try { await req("/auth/v1/user", { method: "PUT", body: { data: { theme: t } } }); }
    catch { toast("Couldn't save to your account. It's saved on this device.", true); }
  }
}
export function AppearanceCard() {
  const labels = { system: "System", light: "Light", dark: "Dark" };
  return h("div", { class: "card stack" }, h("h3", { style: "margin:0" }, "Appearance"),
    h("div", { class: "seg small", role: "radiogroup", "aria-label": "Appearance" }, THEMES.map((t) =>
      h("button", { role: "radio", "aria-checked": String(theme === t), class: theme === t ? "on" : "", onclick: () => chooseTheme(t) }, h("b", {}, labels[t])))),
    h("p", { class: "note", style: "margin:0" }, state.user
      ? "Saved to your account, so it follows you to any device."
      : "Saved on this device. Sign in to keep it on every device."));
}

// ---- me / sign in
export let signInStage = { step: "email", email: "", mode: "link" };
export function MeView() {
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
    pad.append(NotificationsCard());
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

export function SignInCard() {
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

export async function afterSignIn() {
  signInStage = { step: "email", email: "", mode: "link" };
  await loadUser(); await load();
  location.hash = "#/me"; render();
  toast(myProfile() ? `Welcome, ${myProfile().manager_name}!` : "Signed in.");
}
export async function signOut() {
  await forgetDevice();
  try { await req("/auth/v1/logout", { method: "POST" }); } catch {}
  setSession(null); state.user = null; state.isCommish = false; state.invites = [];
  try { localStorage.removeItem("league.userCache.v1"); } catch {}
  await load(); render(); toast("Signed out.");
}

export async function squarePhoto(file, size = 256) {
  const bmp = await createImageBitmap(file);
  const side = Math.min(bmp.width, bmp.height);
  const c = document.createElement("canvas"); c.width = c.height = size;
  c.getContext("2d").drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, size, size);
  return await new Promise((res, rej) => c.toBlob((b) => b ? res(b) : rej(new Error("Couldn't read that image.")), "image/jpeg", 0.85));
}
export async function uploadAvatar(file) {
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
export async function removeAvatar() {
  try {
    await req(`/storage/v1/object/avatars/${state.user.id}/avatar.jpg`, { method: "DELETE" }).catch(() => {});
    await rest(`profiles?user_id=eq.${state.user.id}`, { method: "PATCH", body: { avatar_url: null, updated_at: new Date().toISOString() }, headers: MIN });
    await load(); render(); toast("Photo removed.");
  } catch (e) { toast(e.message, true); }
}

// ---- notifications
export function NotificationsCard() {
  const card = h("div", { class: "card stack notif" }, h("h3", { style: "margin:0" }, "Notifications"));
  const busy = (fn) => async (e) => {
    if (push.busy) return;
    push.busy = true; if (e?.target) e.target.disabled = true;
    try { await fn(); } catch (err) { toast(err.message || "Something went wrong.", true); }
    push.busy = false; render();
  };
  if (push.status === "unknown") {
    refreshPush().then(render, () => { push.status = "unsupported"; render(); });
    card.append(h("p", { class: "note", style: "margin:0" }, "Checking this device…"));
    return card;
  }
  if (push.status === "home") {
    card.append(h("p", { class: "note", style: "margin:0" },
      "On iPhone, notifications only work from the Home Screen app. In Safari, tap Share, then Add to Home Screen. Open the app from there and turn them on here."));
    return card;
  }
  if (push.status === "unsupported") {
    card.append(h("p", { class: "note", style: "margin:0" }, "This browser can't show notifications. Try the app from your phone's Home Screen."));
    return card;
  }
  if (push.status === "denied") {
    card.append(h("p", { class: "note", style: "margin:0" },
      "Notifications are blocked for this app. To allow them, open your phone's Settings, find Notifications, then this app. Then come back here."));
    return card;
  }
  if (push.status === "off") {
    card.append(h("p", { class: "note", style: "margin:0" }, "Get an alert when your rank changes, when your teams' games start and end, and when the weekly recap is ready. You can pick which ones."),
      h("button", { class: "btn", onclick: busy(async () => { if (await turnOn()) toast("Notifications are on."); }) }, "Turn on notifications"));
    return card;
  }
  // on
  const prefs = push.prefs || {};
  card.append(h("p", { class: "note", style: "margin:0" }, "On for this device. Choose what you get:"),
    h("div", { class: "switches" }, KINDS.map(([k, label, sub]) =>
      h("label", { class: "switchrow" },
        h("span", {}, h("b", {}, label), h("small", { class: "note" }, sub)),
        h("input", { type: "checkbox", role: "switch", class: "switch", checked: prefs[k] !== false, "aria-label": label,
          onchange: async (e) => { const on = e.target.checked; try { await setPref(k, on); } catch (err) { e.target.checked = !on; toast(err.message, true); } } })))),
    state.isCommish ? h("p", { class: "note", style: "margin:0" }, "As commissioner, you'll also get an alert if the standings stop updating.") : null,
    h("div", { class: "inline" },
      h("button", { class: "btn outline", onclick: busy(async () => { await sendTest(); toast("Test sent. It should arrive in a few seconds."); }) }, "Send a test"),
      h("button", { class: "btn link", onclick: busy(async () => { await turnOff(); toast("Notifications are off on this device."); }) }, "Turn off on this device")));
  return card;
}
