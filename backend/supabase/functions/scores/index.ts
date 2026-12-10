// Supabase Edge Function: scores
//
// Public, read-only proxy for ESPN's NBA scoreboard. Returns yesterday, today and tomorrow
// (US Pacific dates) with team abbreviations mapped to the league's own. Responses are
// cached briefly so many phones never hit ESPN directly.
//
//   GET .../functions/v1/scores            -> { days: [yesterday, today, tomorrow], fetchedAt }
//                                             (each game includes tv: { national, away, home })
//   GET .../functions/v1/scores?offsets=0  -> only the listed day offsets (-1, 0, 1)
//   GET .../functions/v1/scores?game=<id>  -> one game: line score, leaders, team stats,
//                                             box score, season series, injuries
//
// Deploy with:  supabase functions deploy scores --no-verify-jwt

import { createClient } from "jsr:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};

function json(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json", ...extra },
  });
}

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

// ESPN abbreviation -> our abbreviation. Loaded from the teams table, cached for an hour.
let abbrMap: Map<string, string> | null = null;
let abbrMapAt = 0;
async function loadAbbrMap(): Promise<Map<string, string>> {
  if (abbrMap && Date.now() - abbrMapAt < 3600_000) return abbrMap;
  const { data, error } = await supabase.from("teams").select("abbr, espn_abbr");
  if (error) throw error;
  const m = new Map<string, string>();
  for (const t of data ?? []) {
    m.set(String(t.abbr).toUpperCase(), t.abbr);
    if (t.espn_abbr) m.set(String(t.espn_abbr).toUpperCase(), t.abbr);
  }
  abbrMap = m;
  abbrMapAt = Date.now();
  return m;
}

// ---- dates (US Pacific, so late games still count as that evening) ----------

function pacificToday(): { y: number; m: number; d: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date()).split("-").map(Number);
  return { y: parts[0], m: parts[1], d: parts[2] };
}
function shiftDay(base: { y: number; m: number; d: number }, offset: number): string {
  const dt = new Date(Date.UTC(base.y, base.m - 1, base.d + offset, 12));
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}${m}${d}`;
}

// ---- ESPN -------------------------------------------------------------------

type Side = {
  abbr: string | null;
  espnAbbr: string;
  name: string;
  score: number | null;
  record: string | null;
  winner: boolean;
};
type Game = {
  id: string;
  start: string;
  state: "pre" | "in" | "post";
  detail: string;
  away: Side;
  home: Side;
  tv: TV;
};
// Where to watch: channel names per market, TV channels before streaming, radio left out.
type TV = { national: string[]; away: string[]; home: string[] };

function tvFor(comp: any): TV {
  const tv: TV = { national: [], away: [], home: [] };
  const geo: any[] = comp?.geoBroadcasts ?? [];
  if (geo.length) {
    const rank = (g: any) => (String(g?.type?.shortName ?? "").toLowerCase() === "tv" ? 0 : 1);
    for (const g of [...geo].sort((a, b) => rank(a) - rank(b))) {
      const kind = String(g?.type?.shortName ?? "").toLowerCase();
      if (kind === "radio") continue;
      const market = String(g?.market?.type ?? "").toLowerCase() as keyof TV;
      const name = String(g?.media?.shortName ?? "").trim();
      if (name && tv[market] && !tv[market].includes(name)) tv[market].push(name);
    }
  } else {
    for (const b of comp?.broadcasts ?? []) {
      const market = String(b?.market ?? "").toLowerCase() as keyof TV;
      if (!tv[market]) continue;
      for (const n of b?.names ?? []) if (n && !tv[market].includes(String(n))) tv[market].push(String(n));
    }
  }
  return tv;
}

function side(c: any, map: Map<string, string>): Side {
  const espnAbbr = String(c?.team?.abbreviation ?? "").toUpperCase();
  const raw = c?.score;
  const score = raw === undefined || raw === null || raw === "" ? null : Number(raw);
  return {
    abbr: map.get(espnAbbr) ?? null,
    espnAbbr,
    name: String(c?.team?.displayName ?? c?.team?.name ?? espnAbbr),
    score: Number.isFinite(score) ? score : null,
    record: c?.records?.[0]?.summary ?? null,
    winner: c?.winner === true,
  };
}

function parseGames(feed: any, map: Map<string, string>): Game[] {
  const games: Game[] = [];
  for (const ev of feed?.events ?? []) {
    const comp = ev?.competitions?.[0];
    const comps: any[] = comp?.competitors ?? [];
    const home = comps.find((c) => c.homeAway === "home");
    const away = comps.find((c) => c.homeAway === "away");
    if (!home || !away) continue;
    const st = String(ev?.status?.type?.state ?? comp?.status?.type?.state ?? "pre");
    games.push({
      id: String(ev.id),
      start: String(ev.date ?? comp?.date ?? ""),
      state: st === "in" || st === "post" ? st : "pre",
      detail: String(ev?.status?.type?.shortDetail ?? comp?.status?.type?.shortDetail ?? ""),
      away: side(away, map),
      home: side(home, map),
      tv: tvFor(comp),
    });
  }
  games.sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || a.id.localeCompare(b.id));
  return games;
}

// Short cache per date. Days with live or upcoming games refresh fast; finished days rarely.
const cache = new Map<string, { at: number; games: Game[] }>();

async function gamesFor(date: string, map: Map<string, string>): Promise<Game[]> {
  const hit = cache.get(date);
  if (hit) {
    const settled = hit.games.length > 0 && hit.games.every((g) => g.state === "post");
    const ttl = settled ? 300_000 : 20_000;
    if (Date.now() - hit.at < ttl) return hit.games;
  }
  const url = `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=${date}`;
  const res = await fetch(url, { headers: { "User-Agent": "win-total-league/1.0" } });
  if (!res.ok) throw new Error(`ESPN responded with ${res.status}`);
  const games = parseGames(await res.json(), map);
  cache.set(date, { at: Date.now(), games });
  if (cache.size > 12) cache.delete(cache.keys().next().value!);
  return games;
}


// ---- one game -----------------------------------------------------------------

// Team stats shown on the game page, in this order: [ESPN label, label we show].
const TEAM_STATS: [string, string][] = [
  ["FG", "Field goals"], ["Field Goal %", "FG %"], ["3PT", "3-pointers"], ["Three Point %", "3P %"],
  ["FT", "Free throws"], ["Free Throw %", "FT %"], ["Rebounds", "Rebounds"],
  ["Offensive Rebounds", "Offensive reb."], ["Assists", "Assists"], ["Steals", "Steals"],
  ["Blocks", "Blocks"], ["Total Turnovers", "Turnovers"], ["Points in Paint", "Points in paint"],
  ["Fast Break Points", "Fast break pts"], ["Fouls", "Fouls"], ["Largest Lead", "Largest lead"],
];

function gameDetail(j: any, map: Map<string, string>, id: string) {
  const comp = j?.header?.competitions?.[0] ?? {};
  const st = String(comp?.status?.type?.state ?? "pre");
  const our = (a: any) => map.get(String(a ?? "").toUpperCase()) ?? null;

  const teams = (comp.competitors ?? []).map((c: any) => ({
    side: c.homeAway === "home" ? "home" : "away",
    abbr: our(c?.team?.abbreviation),
    espnAbbr: String(c?.team?.abbreviation ?? ""),
    name: String(c?.team?.displayName ?? c?.team?.name ?? ""),
    score: c?.score === undefined || c?.score === "" ? null : Number(c.score),
    record: c?.record?.[0]?.summary ?? c?.records?.[0]?.summary ?? null,
    winner: c?.winner === true,
    linescores: (c?.linescores ?? []).map((l: any) => String(l?.displayValue ?? l?.value ?? "")),
  })).sort((a: any, b: any) => (a.side === "away" ? -1 : 1) - (b.side === "away" ? -1 : 1));

  const leaders = (j?.leaders ?? []).map((t: any) => ({
    abbr: our(t?.team?.abbreviation),
    cats: (t?.leaders ?? []).slice(0, 3).map((cat: any) => {
      const top = cat?.leaders?.[0];
      return {
        name: String(cat?.displayName ?? cat?.name ?? ""),
        value: String(top?.displayValue ?? ""),
        player: String(top?.athlete?.shortName ?? top?.athlete?.displayName ?? ""),
        summary: String(top?.summary ?? ""),
      };
    }).filter((c: any) => c.player),
  })).filter((t: any) => t.cats.length);

  const statTeams = j?.boxscore?.teams ?? [];
  const statFor = (side: string) => {
    const t = statTeams.find((x: any) => our(x?.team?.abbreviation) === teams.find((y: any) => y.side === side)?.abbr);
    const byLabel = new Map<string, string>((t?.statistics ?? []).map((s: any) => [String(s.label), String(s.displayValue ?? "")]));
    return TEAM_STATS.map(([k]) => byLabel.get(k) ?? "");
  };
  const teamStats = statTeams.length
    ? { labels: TEAM_STATS.map(([, l]) => l), away: statFor("away"), home: statFor("home") }
    : null;

  const box = (j?.boxscore?.players ?? []).map((t: any) => {
    const block = t?.statistics?.[0] ?? {};
    return {
      abbr: our(t?.team?.abbreviation),
      labels: block.labels ?? [],
      totals: block.totals ?? [],
      players: (block.athletes ?? []).map((a: any) => ({
        name: String(a?.athlete?.displayName ?? ""),
        short: String(a?.athlete?.shortName ?? a?.athlete?.displayName ?? ""),
        pos: String(a?.athlete?.position?.abbreviation ?? ""),
        starter: a?.starter === true,
        dnp: a?.didNotPlay === true || !(a?.stats ?? []).length,
        reason: a?.reason ? String(a.reason) : null,
        stats: (a?.stats ?? []).map(String),
      })),
    };
  }).filter((t: any) => t.players.length);

  const series = j?.seasonseries?.[0]?.summary ?? null;
  const injuries = (j?.injuries ?? []).map((t: any) => ({
    abbr: our(t?.team?.abbreviation),
    items: (t?.injuries ?? []).map((i: any) => ({
      name: String(i?.athlete?.displayName ?? ""),
      status: String(i?.status ?? i?.type?.description ?? ""),
      detail: String(i?.details?.type ?? ""),
    })).filter((i: any) => i.name),
  })).filter((t: any) => t.items.length);

  return {
    id,
    state: st === "in" || st === "post" ? st : "pre",
    detail: String(comp?.status?.type?.shortDetail ?? ""),
    start: String(comp?.date ?? ""),
    venue: j?.gameInfo?.venue?.fullName ?? null,
    teams, leaders, teamStats, box, series, injuries,
  };
}

const gameCache = new Map<string, { at: number; data: any }>();
async function gameFor(id: string, map: Map<string, string>) {
  const hit = gameCache.get(id);
  if (hit) {
    const ttl = hit.data.state === "post" ? 300_000 : hit.data.state === "in" ? 20_000 : 120_000;
    if (Date.now() - hit.at < ttl) return hit.data;
  }
  const url = `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=${id}`;
  const res = await fetch(url, { headers: { "User-Agent": "win-total-league/1.0" } });
  if (!res.ok) throw new Error(`ESPN responded with ${res.status}`);
  const data = gameDetail(await res.json(), map, id);
  gameCache.set(id, { at: Date.now(), data });
  if (gameCache.size > 40) gameCache.delete(gameCache.keys().next().value!);
  return data;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "GET") return json({ error: "Method not allowed" }, 405);

  try {
    const game = new URL(req.url).searchParams.get("game");
    if (game !== null) {
      if (!/^\d{1,12}$/.test(game)) return json({ error: "Bad game id" }, 400);
      const data = await gameFor(game, await loadAbbrMap());
      const age = data.state === "in" ? 15 : 60;
      return json(data, 200, { "Cache-Control": `public, max-age=${age}` });
    }
    const wanted = (new URL(req.url).searchParams.get("offsets") ?? "-1,0,1")
      .split(",")
      .map((s) => parseInt(s, 10))
      .filter((n) => n >= -1 && n <= 1);
    const offsets = wanted.length ? wanted : [-1, 0, 1];

    const map = await loadAbbrMap();
    const today = pacificToday();
    const days = await Promise.all(offsets.map(async (offset) => {
      const date = shiftDay(today, offset);
      try {
        return { offset, date, games: await gamesFor(date, map), error: null };
      } catch (e) {
        return { offset, date, games: [] as Game[], error: String((e as Error)?.message ?? e) };
      }
    }));

    return json({ days, fetchedAt: new Date().toISOString() }, 200, { "Cache-Control": "public, max-age=15" });
  } catch (err) {
    return json({ error: String((err as Error)?.message ?? err) }, 500);
  }
});
