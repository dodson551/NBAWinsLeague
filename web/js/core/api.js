// Supabase access over plain fetch: the signed-in session, token refresh, and REST calls.
import { BASE, KEY } from "./config.js";
import { lsGet, lsSet, now } from "./dom.js";
import { state } from "./state.js";

// ---------------------------------------------------------------- session + requests
export let session = null;
try { session = JSON.parse(lsGet("league.session") || "null"); } catch {}
export function setSession(s) {
  session = s ? { access_token: s.access_token, refresh_token: s.refresh_token,
                  expires_at: s.expires_at || (now() + (s.expires_in || 3600)) } : null;
  lsSet("league.session", session ? JSON.stringify(session) : null);
}
export let refreshing = null;
export async function refreshSession() {
  if (!session) return;
  refreshing ??= (async () => {
    try {
      const r = await fetch(`${BASE}/auth/v1/token?grant_type=refresh_token`, {
        method: "POST", headers: { apikey: KEY, "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: session.refresh_token })
      });
      if (!r.ok) throw new Error("expired");
      setSession(await r.json());
    } catch (e) {
      // No connection: keep the session and try again later. Anything else means it really expired.
      if (e instanceof TypeError) return;
      setSession(null); state.user = null; state.isCommish = false;
    }
    finally { refreshing = null; }
  })();
  await refreshing;
}
export async function req(path, { method = "GET", body, headers = {}, raw = false } = {}) {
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
export const rest = (p, o) => req("/rest/v1/" + p, o);
export const MIN = { Prefer: "return=minimal" };
