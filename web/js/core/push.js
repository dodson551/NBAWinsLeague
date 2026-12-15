// Push notifications on this device: turning them on and off, per-kind settings, and a test send.
// The server side is the notify Edge Function; the service worker (sw.js) shows what arrives.
import { BASE, KEY } from "./config.js";
import { req, rest } from "./api.js";
import { state } from "./state.js";

export const KINDS = [
  ["rank", "Your rank changes", "When you move up or down in the standings"],
  ["final", "Your games end", "Final score when one of your teams finishes"],
  ["tipoff", "Your games start", "A heads-up about 15 minutes before tip-off"],
  ["close", "Close finishes", "Your team is within 5 points with under 2 minutes left"],
  ["recap", "Weekly recap", "Monday morning, when last week's recap is ready"],
];

// status: unknown | home (iPhone, not on the Home Screen) | unsupported | denied | off | on
export const push = { status: "unknown", prefs: null, busy: false };

const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const standalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

function keyBytes(b64) {
  const s = atob(b64.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((b64.length + 3) % 4));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}
const sameKey = (buf, b64) => {
  if (!buf) return false;
  const a = new Uint8Array(buf), b = keyBytes(b64);
  return a.length === b.length && a.every((v, i) => v === b[i]);
};
async function currentSubscription() {
  const reg = await navigator.serviceWorker.getRegistration();
  return reg ? reg.pushManager.getSubscription() : null;
}

export async function refreshPush() {
  if (!supported()) { push.status = isIOS() && !standalone() ? "home" : "unsupported"; return; }
  if (Notification.permission === "denied") { push.status = "denied"; return; }
  const sub = await currentSubscription().catch(() => null);
  push.status = sub && Notification.permission === "granted" ? "on" : "off";
  push.prefs = null;
  if (push.status === "on") {
    try { push.prefs = (await rest("notification_prefs?select=rank,final,recap,tipoff,close,tz"))[0] || null; } catch {}
  }
}

export async function turnOn() {
  // Must start from a tap: iPhones only show the permission prompt for a direct user action.
  const perm = await Notification.requestPermission();
  if (perm !== "granted") { push.status = perm === "denied" ? "denied" : "off"; return false; }
  const res = await fetch(`${BASE}/functions/v1/notify?key=1`, { headers: { apikey: KEY } });
  const { publicKey, error } = await res.json();
  if (!res.ok || !publicKey) throw new Error(error || "Couldn't reach the notification server.");
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (sub && !sameKey(sub.options?.applicationServerKey, publicKey)) { await sub.unsubscribe(); sub = null; }
  sub = sub || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
  const j = sub.toJSON();
  await rest("rpc/save_push_subscription", { method: "POST",
    body: { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_user_agent: navigator.userAgent.slice(0, 300) } });
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (tz) await rest(`notification_prefs?user_id=eq.${state.user.id}`, { method: "PATCH", body: { tz, updated_at: new Date().toISOString() }, headers: { Prefer: "return=minimal" } });
  await refreshPush();
  return true;
}

// Stop alerts on this device (other devices keep theirs).
export async function turnOff() {
  const sub = await currentSubscription().catch(() => null);
  if (sub) {
    try { await rest("push_subscriptions?endpoint=eq." + encodeURIComponent(sub.endpoint), { method: "DELETE", headers: { Prefer: "return=minimal" } }); } catch {}
    await sub.unsubscribe().catch(() => {});
  }
  push.status = "off"; push.prefs = null;
}

export async function setPref(kind, on) {
  await rest(`notification_prefs?user_id=eq.${state.user.id}`, { method: "PATCH",
    body: { [kind]: on, updated_at: new Date().toISOString() }, headers: { Prefer: "return=minimal" } });
  if (push.prefs) push.prefs[kind] = on;
}

export async function sendTest() {
  return req("/functions/v1/notify?test=1", { method: "POST", body: {} });
}

// On sign-out: this device shouldn't keep getting the signed-out person's alerts.
export async function forgetDevice() {
  if (!supported()) return;
  try { await turnOff(); } catch {}
  push.status = "unknown";
}
