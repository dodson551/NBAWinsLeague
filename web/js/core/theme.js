import { lsGet, lsSet } from "./dom.js";
import { render } from "./render.js";

// ---------------------------------------------------------------- theme
export const THEMES = ["system", "light", "dark"];
export let theme = THEMES.includes(lsGet("league.theme")) ? lsGet("league.theme") : "system";
export const darkQuery = matchMedia("(prefers-color-scheme: dark)");
export const isDark = () => theme === "dark" || (theme === "system" && darkQuery.matches);
export function applyTheme(t) {
  theme = THEMES.includes(t) ? t : "system";
  if (theme === "system") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.setAttribute("data-theme", theme);
  lsSet("league.theme", theme === "system" ? null : theme);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", isDark() ? "#070B1A" : "#F2F5FB");
}
darkQuery.addEventListener("change", () => { if (theme === "system") { applyTheme("system"); render(); } });
