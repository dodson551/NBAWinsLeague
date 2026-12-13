// Registers the service worker (sw.js), which keeps the app's files on the device for offline use
// and receives push notifications.
export function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return Promise.resolve(null);
  return navigator.serviceWorker.register("sw.js").then(async (reg) => {
    const ready = await navigator.serviceWorker.ready;
    // Hand over every file this page loaded (all the js/ modules, styles, icons) so the first
    // offline launch has the whole app, not just the files listed in sw.js.
    const urls = performance.getEntriesByType("resource").map((e) => e.name)
      .filter((u) => u.startsWith(location.origin) && !u.includes("/rest/") && !u.includes("/functions/"));
    ready.active?.postMessage({ type: "cache", urls: [location.origin + location.pathname, ...urls] });
    return ready;
  }).catch(() => null);
}
