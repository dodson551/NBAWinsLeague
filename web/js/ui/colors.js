// Team colors that stay readable in both themes.

// Progress-bar color that stays visible on the track in both themes. Per theme: the team's primary
// color if it has enough contrast with the track (--bd on the dark track, --bl on the light one),
// otherwise its secondary color if that does, otherwise the primary nudged toward white or black.
export const TRACK = { dark: "#18223F", light: "#E7ECF6" };
export function barVars(primary, secondary) {
  const parse = (hex) => { const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || "").trim()); return m ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) : null; };
  const lum = (c) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const hex = (c) => "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("");
  const P = parse(primary), S = parse(secondary);
  if (!P) return "--bl:var(--accent);--bd:var(--accent)";
  const pick = (track) => {
    const T = parse(track);
    if (contrast(P, T) >= 2.4) return hex(P);
    if (S && contrast(S, T) >= 2.4) return hex(S);
    const target = lum(T) < 0.5 ? 255 : 0;
    let c = P, t = 0;
    while (contrast(c, T) < 4.5 && t < 1) { t += 0.05; c = P.map((v) => Math.round(v + (target - v) * t)); }
    return hex(c);
  };
  return `--bd:${pick(TRACK.dark)};--bl:${pick(TRACK.light)}`;
}
