// NBA Wins League web app: routes between screens and starts everything up.
import { h, lsGet, lsSet, toast } from "./core/dom.js";
import { setRenderer } from "./core/render.js";
import { theme, applyTheme } from "./core/theme.js";
import { session, setSession } from "./core/api.js";
import { state, load, loadUser, loadCached, myProfile } from "./core/state.js";
import { registerServiceWorker } from "./core/sw.js";
import { maybeShowWhatsNew } from "./ui/whatsnew.js";
import { pullToRefresh, repinFixedBars } from "./core/gestures.js";
import { startSinceTicker } from "./ui/components.js";
import { StandingsView } from "./views/standings.js";
import { ManagerView } from "./views/manager.js";
import { scores, loadScores, startScoresPolling, stopScoresPolling, ScoresView } from "./views/scores.js";
import { NbaView } from "./views/nba.js";
import { game, nav, loadGame, startGamePolling, stopGamePolling, GameView } from "./views/game.js";
import { MeView } from "./views/me.js";
import { RecapView } from "./views/recap.js";
import { RostersView, InvitesView, LinesView, SeasonView } from "./views/admin.js";

const $app = document.getElementById("app");

function render() {
  const hash = location.hash || "#/";
  if (hash === "#/nba") nav.gameFrom = "nba";
  else if (hash === "#/scores") nav.gameFrom = "scores";
  else if (!hash.startsWith("#/game/")) nav.gameFrom = "scores";
  let view, tab = "standings";
  if (state.loading && !state.managers.length) view = h("div", { class: "boot" }, "Loading…");
  else if (hash.startsWith("#/m/")) view = ManagerView(hash.slice(4));
  else if (hash === "#/recap") view = RecapView();
  else if (hash.startsWith("#/game/")) {
    tab = nav.gameFrom;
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
  showOffline();
}

// "Offline" pill above the tab bar while the app is showing its saved copy.
function showOffline() {
  const el = document.getElementById("offline");
  if (!el) return;
  const off = state.offline || navigator.onLine === false;
  el.hidden = !off || !state.managers.length;
  if (el.hidden) return;
  const at = state.loadedAt ? new Date(state.loadedAt) : null;
  const sameDay = at && at.toDateString() === new Date().toDateString();
  const when = at && (sameDay ? at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : at.toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }));
  el.querySelector("span").textContent = "Offline" + (when ? ` · showing ${when} data` : "");
}
window.addEventListener("offline", () => { state.offline = true; render(); });
window.addEventListener("online", async () => {
  await Promise.all([load(), loadUser()]); render();
  if (["#/scores", "#/nba"].includes(location.hash)) loadScores();
});
// A tapped notification for an already-open app (browsers that can't navigate the window themselves).
navigator.serviceWorker?.addEventListener("message", (e) => {
  if (e.data?.type === "open" && e.data.url) location.href = e.data.url;
});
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

setRenderer(render);

// Pull down from the top of any screen to reload what it shows.
async function refreshView() {
  const hash = location.hash || "#/";
  if (hash === "#/scores") await loadScores();
  else if (hash.startsWith("#/game/")) await loadGame(decodeURIComponent(hash.slice(7)));
  else { await load(); render(); }
}
startSinceTicker();
pullToRefresh(refreshView);
repinFixedBars();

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
      lsSet("league.userCache.v1", null);
    } else setTimeout(() => toast(p.get("error_description").replace(/\+/g, " "), true), 400);
  }
  const fromLink = !!session && lsGet("league.justLinked") === "1";
  loadCached();   // last saved data, so the app opens instantly (and works offline)
  render();
  await Promise.all([load(), loadUser()]);
  if (state.user) await load();
  render();
  if (fromLink && state.user) { lsSet("league.justLinked", null); toast(myProfile() ? `Welcome, ${myProfile().manager_name}!` : "Signed in."); }
  registerServiceWorker();
  maybeShowWhatsNew();     // release notes, once per update
})();
