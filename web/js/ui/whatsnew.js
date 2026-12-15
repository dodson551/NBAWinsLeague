// "What's new" panel: shown once after the app updates, and from the Me tab's footer.
import { CFG } from "../core/config.js";
import { h, lsGet, lsSet } from "../core/dom.js";
import { RELEASES, compareVersions } from "../core/releases.js";

const SEEN_KEY = "league.seenVersion";
// Anything here means this phone used the app before 1.8, when the "seen" marker didn't exist yet.
const USED_BEFORE = ["league.cache.v1", "league.session", "league.theme", "league.standMode", "league.scoresCache.v1"];
// Checked when the app starts, before this visit saves anything of its own.
const usedBefore = USED_BEFORE.some((k) => lsGet(k));

// Call once the app has drawn its first screen.
export function maybeShowWhatsNew() {
  const current = CFG.version;
  if (!current) return;
  let seen = lsGet(SEEN_KEY);
  if (!seen) {
    // Brand-new phone: nothing is "new" to them, so just remember the version.
    if (!usedBefore) { lsSet(SEEN_KEY, current); return; }
    seen = null; // updated from before 1.8: show this version's notes only
  }
  if (seen && compareVersions(seen, current) >= 0) return;
  const missed = RELEASES.filter((r) => r.items.length && compareVersions(r.version, current) <= 0
    && (seen ? compareVersions(r.version, seen) > 0 : r.version === current));
  if (!missed.length) { lsSet(SEEN_KEY, current); return; }
  showWhatsNew(missed.slice(0, 3), true);
}

// releases: the entries to show (newest first). markSeen: remember the current version when closed.
export function showWhatsNew(releases = RELEASES.filter((r) => r.items.length).slice(0, 3), markSeen = false) {
  if (document.querySelector(".wn-backdrop")) return;
  const opener = document.activeElement;
  const close = () => {
    if (markSeen) lsSet(SEEN_KEY, CFG.version);
    backdrop.classList.add("closing");
    document.documentElement.classList.remove("wn-open");
    document.removeEventListener("keydown", onKey);
    setTimeout(() => backdrop.remove(), 180);
    opener?.focus?.();
  };
  const onKey = (e) => {
    if (e.key === "Escape") close();
    if (e.key === "Tab") { e.preventDefault(); ok.focus(); }   // only one control inside
  };
  const ok = h("button", { class: "btn wn-ok", onclick: close }, "Got it");
  const first = releases[0];
  const sheet = h("div", { class: "wn-sheet", role: "dialog", "aria-modal": "true", "aria-labelledby": "wn-title" },
    h("div", { class: "wn-grip", "aria-hidden": "true" }),
    h("h2", { id: "wn-title" }, releases.length > 1 || !markSeen ? "What's new" : `What's new in ${first.version}`),
    h("div", { class: "wn-body" }, releases.map((r) =>
      h("section", {},
        releases.length > 1 || !markSeen ? h("h3", {}, `Version ${r.version}`, h("small", {}, r.date ? ` · ${r.date}` : "")) : null,
        h("ul", {}, r.items.map(([title, text]) => h("li", {}, h("b", {}, title), h("span", {}, text))))))),
    ok);
  const backdrop = h("div", { class: "wn-backdrop", onclick: (e) => { if (e.target === backdrop) close(); } }, sheet);
  document.body.append(backdrop);
  document.documentElement.classList.add("wn-open");
  document.addEventListener("keydown", onKey);
  requestAnimationFrame(() => ok.focus({ preventScroll: true }));
}
