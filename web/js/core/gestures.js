// Touch and layout fixes: pull to refresh, and re-pinning fixed bars after rotation.

export function pullToRefresh(refreshView) {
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
}

export function repinFixedBars() {
  let t;
  const repin = () => {
    clearTimeout(t);
    t = setTimeout(() => {
      for (const id of ["tabs", "toast", "ptr", "offline"]) {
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
}
