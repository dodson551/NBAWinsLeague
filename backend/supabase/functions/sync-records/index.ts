// Supabase Edge Function: sync-records
//
// Pulls NBA regular-season records (plus seed, games back, streak and last 10)
// from ESPN's public standings feed, saves them
// for the current season, and (when asked) saves the weekly rank snapshot that
// drives the up/down arrows in the app.
//
//   POST .../sync-records              sync records
//   POST .../sync-records?snapshot=1   sync records, then save this week's snapshot
//   POST .../sync-records?dry=1        parse the feed and return it without saving
//
// Every call needs the header  x-sync-secret: <SYNC_SECRET>.
// ESPN's feed is unofficial and can change without notice. Use ?dry=1 to check it.

import { createClient } from "jsr:@supabase/supabase-js@2";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

// ---- ESPN feed ------------------------------------------------------------

async function fetchStandings(espnSeason: number): Promise<any> {
  const url =
    `https://site.api.espn.com/apis/v2/sports/basketball/nba/standings?season=${espnSeason}&seasontype=2`;
  const res = await fetch(url, { headers: { "User-Agent": "win-total-league/1.0" } });
  if (!res.ok) throw new Error(`ESPN responded with ${res.status}`);
  return await res.json();
}

// The feed groups teams by conference. Walk the whole document and collect
// every standings.entries array instead of depending on the exact nesting.
function collectEntries(node: any, out: any[] = []): any[] {
  if (Array.isArray(node)) {
    for (const item of node) collectEntries(item, out);
    return out;
  }
  if (node && typeof node === "object") {
    if (Array.isArray(node.standings?.entries)) out.push(...node.standings.entries);
    for (const value of Object.values(node)) {
      if (value && typeof value === "object") collectEntries(value, out);
    }
  }
  return out;
}

function statNumber(entry: any, names: string[]): number | null {
  for (const stat of entry.stats ?? []) {
    if (names.includes(stat.name) || names.includes(stat.type)) {
      const n = Number(stat.value ?? stat.displayValue);
      if (Number.isFinite(n)) return n;
    }
  }
  return null;
}

// Fallback: an "overall" stat shaped like "8-2".
function overallRecord(entry: any): { wins: number; losses: number } | null {
  for (const stat of entry.stats ?? []) {
    if (stat.name === "overall" || stat.type === "total") {
      const m = String(stat.displayValue ?? stat.summary ?? "").match(/^(\d+)-(\d+)/);
      if (m) return { wins: Number(m[1]), losses: Number(m[2]) };
    }
  }
  return null;
}

// Text stats such as streak ("W3") and last ten games ("7-3").
function statText(entry: any, names: string[]): string | null {
  for (const stat of entry.stats ?? []) {
    if (names.includes(stat.name) || names.includes(stat.type)) {
      const v = String(stat.displayValue ?? stat.summary ?? "").trim();
      if (v) return v;
    }
  }
  return null;
}

type TeamRow = { abbr: string; name: string; espn_abbr: string | null };
type RecordRow = {
  team_abbr: string; wins: number; losses: number;
  seed: number | null; games_back: number | null; streak: string | null; last_ten: string | null;
};

function parseStandings(feed: any, teams: TeamRow[]) {
  const found = new Map<string, RecordRow>();
  const unmatched: string[] = [];

  for (const entry of collectEntries(feed)) {
    const espnAbbr = String(entry.team?.abbreviation ?? "").toUpperCase();
    const espnName = String(entry.team?.displayName ?? entry.team?.name ?? "").toLowerCase();

    const team = teams.find((t) => t.abbr === espnAbbr) ??
      teams.find((t) => (t.espn_abbr ?? "").toUpperCase() === espnAbbr) ??
      teams.find((t) => t.name.toLowerCase() === espnName);

    if (!team) {
      unmatched.push(`${espnAbbr} ${espnName}`.trim());
      continue;
    }

    let wins = statNumber(entry, ["wins"]);
    let losses = statNumber(entry, ["losses"]);
    if (wins === null || losses === null) {
      const overall = overallRecord(entry);
      if (overall) {
        wins = overall.wins;
        losses = overall.losses;
      }
    }
    if (wins === null || losses === null) {
      unmatched.push(`${team.abbr} (no record found)`);
      continue;
    }
    // Extra stats for the NBA tab. Optional: a missing one never blocks saving records.
    const gbText = statText(entry, ["gamesBehind"]);
    const gb = gbText === "-" ? 0 : statNumber(entry, ["gamesBehind"]);
    const streak = statText(entry, ["streak"]);
    const lastTen = statText(entry, ["Last Ten Games", "lasttengames", "lastTenGames"]);
    found.set(team.abbr, {
      team_abbr: team.abbr,
      wins,
      losses,
      seed: statNumber(entry, ["playoffSeed"]),
      games_back: gb,
      streak: streak && /^[WL]\d+$/.test(streak) ? streak : null,
      last_ten: lastTen && /^\d+-\d+$/.test(lastTen) ? lastTen : null,
    });
  }

  return { records: [...found.values()], unmatched };
}

// ---- weekly snapshot ------------------------------------------------------

async function writeSnapshot(seasonId: string): Promise<number> {
  const { data: managers, error: mErr } = await supabase
    .from("managers")
    .select("id, roster_slots(team_abbr)")
    .eq("season_id", seasonId);
  if (mErr) throw mErr;

  const { data: records, error: rErr } = await supabase
    .from("team_records")
    .select("team_abbr, wins")
    .eq("season_id", seasonId);
  if (rErr) throw rErr;

  const wins = new Map<string, number>((records ?? []).map((r: any) => [r.team_abbr, r.wins]));
  const totals = (managers ?? []).map((m: any) => ({
    id: m.id as string,
    total: (m.roster_slots ?? []).reduce(
      (sum: number, slot: any) => sum + (slot.team_abbr ? (wins.get(slot.team_abbr) ?? 0) : 0),
      0,
    ),
  }));

  const { data: last, error: lErr } = await supabase
    .from("weekly_snapshots")
    .select("week")
    .eq("season_id", seasonId)
    .order("week", { ascending: false })
    .limit(1);
  if (lErr) throw lErr;
  const week = ((last ?? [])[0]?.week ?? 0) + 1;

  const rows = totals.map((t: { id: string; total: number }) => ({
    season_id: seasonId,
    week,
    manager_id: t.id,
    total: t.total,
    rank: 1 + totals.filter((o: { total: number }) => o.total > t.total).length,
  }));

  const { error } = await supabase
    .from("weekly_snapshots")
    .upsert(rows, { onConflict: "season_id,week,manager_id" });
  if (error) throw error;
  return week;
}

// ---- handler --------------------------------------------------------------

Deno.serve(async (req) => {
  const secret = Deno.env.get("SYNC_SECRET");
  if (!secret || req.headers.get("x-sync-secret") !== secret) {
    return json({ error: "Unauthorized" }, 401);
  }

  const params = new URL(req.url).searchParams;
  const dry = params.get("dry") === "1";
  const snapshot = params.get("snapshot") === "1";

  try {
    const { data: season, error: sErr } = await supabase
      .from("seasons")
      .select("id, name, espn_season")
      .eq("is_current", true)
      .single();
    if (sErr || !season) throw new Error("No current season found.");

    const { data: teams, error: tErr } = await supabase
      .from("teams")
      .select("abbr, name, espn_abbr");
    if (tErr) throw tErr;

    const feed = await fetchStandings(season.espn_season);
    const { records, unmatched } = parseStandings(feed, (teams ?? []) as TeamRow[]);

    // Never write a partial table. If the feed changed shape, stop and say so.
    if (records.length !== (teams ?? []).length) {
      return json({
        error: `Expected ${(teams ?? []).length} teams but parsed ${records.length}. Nothing was saved.`,
        unmatched,
      }, 502);
    }

    if (dry) return json({ season: season.name, saved: false, records, unmatched });

    const now = new Date().toISOString();
    const { error: uErr } = await supabase.from("team_records").upsert(
      records.map((r) => ({ season_id: season.id, ...r, updated_at: now })),
      { onConflict: "season_id,team_abbr" },
    );
    if (uErr) throw uErr;

    let week: number | null = null;
    if (snapshot) week = await writeSnapshot(season.id);

    return json({ season: season.name, saved: true, teams: records.length, snapshotWeek: week });
  } catch (err) {
    return json({ error: String((err as Error)?.message ?? err) }, 500);
  }
});
