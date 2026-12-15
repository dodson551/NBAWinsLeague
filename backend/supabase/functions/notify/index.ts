// Supabase Edge Function: notify
//
// Sends the league's push notifications. Runs every minute during game hours (every 5 overnight) and checks for:
//   rank    your place in the standings changed (at most one alert per 30 minutes)
//   final   a game with one of your teams just ended
//   tipoff  one of your teams tips off within 15 minutes
//   close   one of your teams is within 5 points with under 2:00 left in the 4th or overtime
//   recap   Monday morning: the weekly recap is ready
//   stale   (commissioners only) the record sync hasn't run for 2+ hours
//
//   POST .../notify                 cron run (needs the x-sync-secret header)
//   POST .../notify?dry=1           same, but only reports what it would send (needs the secret)
//   POST .../notify?test=1          sends a test to the signed-in caller's devices (needs their login)
//   GET  .../notify?key=1           the public push key the app subscribes with
//
// The first run only records what already happened, so turning this on never sends a burst of old news.
// Deploy with:  supabase functions deploy notify --no-verify-jwt

import { createClient } from "jsr:@supabase/supabase-js@2";
import { generateVapidKeys, sendPush, type VapidKeys } from "./webpush.ts";
import { isCloseFinish, closeText } from "./alerts.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const SUBJECT = "https://github.com/dodson551/NBAWinsLeague";
const RANK_COOLDOWN_MS = 30 * 60 * 1000;
const TIPOFF_WINDOW_MS = 15 * 60 * 1000;

// ---------------------------------------------------------------- helpers

const ordinal = (n: number) => n + (n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");
const pacific = (d = new Date()) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit",
    day: "2-digit", hour: "2-digit", hour12: false, weekday: "short" }).formatToParts(d).map((x) => [x.type, x.value]));
  return { ymd: `${p.year}${p.month}${p.day}`, hour: Number(p.hour) % 24, weekday: p.weekday as string };
};
const shiftYmd = (ymd: string, days: number) => {
  const d = new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8) + days, 12));
  return d.toISOString().slice(0, 10).replace(/-/g, "");
};
const timeIn = (iso: string, tz: string) => {
  try { return new Date(iso).toLocaleTimeString("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }); }
  catch { return new Date(iso).toLocaleTimeString("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" }); }
};

async function getKeys(): Promise<VapidKeys> {
  const { data, error } = await sb.from("notify_keys").select("public_key, private_jwk").eq("id", 1).maybeSingle();
  if (error) throw new Error("Couldn't read push keys: " + error.message);
  if (data) return { publicKey: data.public_key, privateJwk: data.private_jwk };
  const keys = await generateVapidKeys();
  // ignoreDuplicates: if two runs race, both end up reading the one stored key.
  await sb.from("notify_keys").upsert({ id: 1, public_key: keys.publicKey, private_jwk: keys.privateJwk }, { onConflict: "id", ignoreDuplicates: true });
  const { data: again } = await sb.from("notify_keys").select("public_key, private_jwk").eq("id", 1).single();
  return { publicKey: again!.public_key, privateJwk: again!.private_jwk };
}

// logKey: the notify_log row that marks this alert as sent; a run only sends alerts whose row it inserted itself.
type Msg = { user_id: string; kind: string; title: string; body: string; url: string; tag: string; ttl?: number; urgency?: "normal" | "high"; logKey?: string };
type Prefs = { rank: boolean; final: boolean; recap: boolean; tipoff: boolean; close: boolean; tz: string };
const DEFAULT_PREFS: Prefs = { rank: true, final: true, recap: true, tipoff: true, close: true, tz: "America/Los_Angeles" };

async function deliver(msgs: Msg[], keys: VapidKeys) {
  const users = [...new Set(msgs.map((m) => m.user_id))];
  if (!users.length) return { sent: 0, failed: 0, removed: 0 };
  const { data: subs } = await sb.from("push_subscriptions").select("id, user_id, endpoint, p256dh, auth").in("user_id", users);
  let sent = 0, failed = 0, removed = 0;
  const ok: number[] = [], gone: number[] = [];
  await Promise.all(msgs.flatMap((m) => (subs ?? []).filter((s) => s.user_id === m.user_id).map(async (s) => {
    const r = await sendPush(s, { title: m.title, body: m.body, url: m.url, tag: m.tag }, keys, SUBJECT,
      { ttl: m.ttl, urgency: m.urgency, topic: m.tag });
    if (r.ok) { sent++; ok.push(s.id); }
    else { failed++; if (r.gone) gone.push(s.id); else console.warn("push failed", r.status, r.error); }
  })));
  if (ok.length) await sb.from("push_subscriptions").update({ last_ok_at: new Date().toISOString() }).in("id", [...new Set(ok)]);
  if (gone.length) { await sb.from("push_subscriptions").delete().in("id", [...new Set(gone)]); removed = new Set(gone).size; }
  return { sent, failed, removed };
}

// ---------------------------------------------------------------- ESPN scoreboard

type Side = { abbr: string | null; short: string; name: string; score: number | null; winner: boolean };
type Game = { id: string; start: string; state: string; completed: boolean; period: number; clock: number; away: Side; home: Side; tv: string[] };

async function games(ymd: string, espnToOurs: Map<string, string>): Promise<Game[]> {
  const res = await fetch(`https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=${ymd}`,
    { headers: { "User-Agent": "win-total-league/1.0" } });
  if (!res.ok) throw new Error(`ESPN responded with ${res.status}`);
  const feed = await res.json();
  return (feed?.events ?? []).map((ev: any) => {
    const comp = ev?.competitions?.[0] ?? {};
    const side = (c: any): Side => {
      const ab = String(c?.team?.abbreviation ?? "").toUpperCase();
      const sc = c?.score === undefined || c?.score === "" ? null : Number(c.score);
      return { abbr: espnToOurs.get(ab) ?? null, short: String(c?.team?.shortDisplayName ?? c?.team?.name ?? ab),
               name: String(c?.team?.displayName ?? ab), score: Number.isFinite(sc) ? sc : null, winner: c?.winner === true };
    };
    const comps: any[] = comp.competitors ?? [];
    const national = (comp.broadcasts ?? []).filter((b: any) => String(b?.market).toLowerCase() === "national").flatMap((b: any) => b?.names ?? []);
    return { id: String(ev.id), start: String(ev.date ?? comp.date ?? ""), state: String(ev?.status?.type?.state ?? "pre"),
             completed: ev?.status?.type?.completed === true,
             period: Number(ev?.status?.period ?? 0), clock: Number(ev?.status?.clock ?? 0),
             away: side(comps.find((c) => c.homeAway === "away")), home: side(comps.find((c) => c.homeAway === "home")), tv: national };
  });
}

// ---------------------------------------------------------------- each scheduled run

async function run(dry: boolean) {
  const now = Date.now();
  const { data: season } = await sb.from("seasons").select("id").eq("is_current", true).maybeSingle();
  if (!season) return { skipped: "no current season" };
  const results = await Promise.all([
    sb.from("teams").select("abbr, espn_abbr"),
    sb.from("managers").select("id, name, roster_slots(slot, team_abbr)").eq("season_id", season.id),
    sb.from("profiles").select("manager_name, user_id"),
    sb.from("team_records").select("team_abbr, wins, updated_at").eq("season_id", season.id),
    sb.from("notification_prefs").select("user_id, rank, final, recap, tipoff, close, tz"),
    sb.from("notify_rank").select("manager_id, rank, notified_at"),
    sb.from("notify_log").select("kind, key").gte("sent_at", new Date(now - 14 * 864e5).toISOString()),
    sb.from("weekly_snapshots").select("week").eq("season_id", season.id).order("week", { ascending: false }).limit(1),
    sb.from("commissioners").select("user_id"),
  ]);
  // A failed read must stop the run: treating it as "no rows" could resend old alerts.
  const bad = results.find((r) => r.error);
  if (bad) throw new Error("Database read failed: " + bad.error!.message);
  const [{ data: teams }, { data: managers }, { data: profiles }, { data: records }, { data: prefRows },
         { data: rankRows }, { data: logRows }, { data: snaps }, { data: commish }] = results as any[];
  const { count: everLogged, error: countErr } = await sb.from("notify_log").select("kind", { count: "exact", head: true });
  if (countErr) throw new Error("Database read failed: " + countErr.message);
  const baseline = !everLogged;      // first run ever: record the present, send nothing

  const espnToOurs = new Map<string, string>();
  for (const t of teams ?? []) { espnToOurs.set(t.abbr.toUpperCase(), t.abbr); if (t.espn_abbr) espnToOurs.set(t.espn_abbr.toUpperCase(), t.abbr); }
  const wins = new Map<string, number>((records ?? []).map((r: { team_abbr: string; wins: number }) => [r.team_abbr, r.wins]));
  const mgrs = (managers ?? []).map((m: any) => {
    const teamsOf = (m.roster_slots ?? []).map((s: any) => s.team_abbr).filter(Boolean) as string[];
    return { id: m.id as string, name: m.name as string, teams: teamsOf, total: teamsOf.reduce((s, a) => s + (wins.get(a) ?? 0), 0),
             user: (profiles ?? []).find((p: any) => p.manager_name === m.name)?.user_id as string | null };
  });
  const prefs = new Map<string, Prefs>((prefRows ?? []).map((p: any) => [p.user_id, { ...DEFAULT_PREFS, ...p }]));
  const prefOf = (uid: string) => prefs.get(uid) ?? DEFAULT_PREFS;
  const logged = new Set((logRows ?? []).map((l: any) => `${l.kind}:${l.key}`));
  const newLogs: { kind: string; key: string }[] = [];
  const log = (kind: string, key: string) => { if (!logged.has(`${kind}:${key}`)) { logged.add(`${kind}:${key}`); newLogs.push({ kind, key }); } };
  const msgs: Msg[] = [];

  // ---- rank changes
  const rankOf = (m: { total: number }) => 1 + mgrs.filter((o: any) => o.total > m.total).length;
  const byTotal = [...mgrs].sort((a: any, b: any) => b.total - a.total);
  type RankRow = { manager_id: string; rank: number; notified_at: string };
  const lastRank = new Map<string, RankRow>(((rankRows ?? []) as RankRow[]).map((r) => [r.manager_id, r]));
  const rankUpserts: { manager_id: string; rank: number; notified_at: string }[] = [];
  for (const m of mgrs) {
    const r = rankOf(m), prev = lastRank.get(m.id);
    if (!prev || baseline) { rankUpserts.push({ manager_id: m.id, rank: r, notified_at: new Date(now).toISOString() }); continue; }
    if (prev.rank === r || now - Date.parse(prev.notified_at) < RANK_COOLDOWN_MS) continue;
    rankUpserts.push({ manager_id: m.id, rank: r, notified_at: new Date(now).toISOString() });
    if (!m.user || !prefOf(m.user).rank) continue;
    const tied = mgrs.filter((o: any) => o.total === m.total).length > 1;
    const place = ordinal(r) + (tied ? " (tied)" : "");
    const leader = byTotal[0], next = byTotal.find((o: any) => o.id !== m.id && o.total < m.total) ?? null;
    const title = r === 1 ? (tied ? "You're tied for 1st" : "You're in 1st place") : r < prev.rank ? `You moved up to ${place}` : `You dropped to ${place}`;
    const body = r === 1
      ? `${m.total} wins` + (next && !tied ? ` · ${m.total - next.total} ahead of ${next.name}` : "")
      : `${m.total} wins · ${leader.total - m.total} behind ${leader.name}`;
    msgs.push({ user_id: m.user, kind: "rank", title, body, url: "#/", tag: "rank" });
  }

  // ---- games: finals and tip-offs (Pacific today and yesterday, for games that end after midnight)
  const today = pacific().ymd;
  let gameList: Game[] = [];
  try { gameList = (await Promise.all([games(shiftYmd(today, -1), espnToOurs), games(today, espnToOurs)])).flat(); }
  catch (e) { console.warn("scoreboard", e); }
  const ownersOf = (abbr: string | null) => abbr ? mgrs.filter((m: any) => m.teams.includes(abbr)) : [];
  for (const g of gameList) {
    const startMs = Date.parse(g.start);
    if (g.state === "post" && g.completed && g.away.score != null && g.home.score != null) {
      if (logged.has(`final:${g.id}`)) continue;
      log("final", g.id);
      if (baseline || now - startMs > 10 * 3600e3) continue;          // old news
      const owners = [...new Set([...ownersOf(g.away.abbr), ...ownersOf(g.home.abbr)])];
      const win = g.away.winner ? g.away : g.home, lose = win === g.away ? g.home : g.away;
      for (const m of owners) {
        if (!m.user || !prefOf(m.user).final) continue;
        const both = m.teams.includes(g.away.abbr!) && m.teams.includes(g.home.abbr!);
        const mine = both ? win : (m.teams.includes(g.away.abbr!) ? g.away : g.home);
        const opp = mine === g.away ? g.home : g.away;
        const title = both ? `${win.short} beat the ${lose.short} ${win.score}–${lose.score}`
          : mine.winner ? `${mine.short} won ${mine.score}–${opp.score}` : `${mine.short} lost ${mine.score}–${opp.score}`;
        const body = both ? "You have both teams · Final" : `${mine === g.away ? "at" : "vs"} ${opp.name} · Final`;
        msgs.push({ user_id: m.user, kind: "final", title, body, url: `#/game/${g.id}`, tag: `final-${g.id}`, logKey: `final:${g.id}` });
      }
    } else if (g.state === "pre" && startMs - now <= TIPOFF_WINDOW_MS && startMs - now > -5 * 60e3) {
      if (logged.has(`tipoff:${g.id}`)) continue;
      log("tipoff", g.id);
      if (baseline) continue;
      for (const m of [...new Set([...ownersOf(g.away.abbr), ...ownersOf(g.home.abbr)])]) {
        if (!m.user || !prefOf(m.user).tipoff) continue;
        msgs.push({ user_id: m.user, kind: "tipoff", title: `${g.away.short} at ${g.home.short} tips off at ${timeIn(g.start, prefOf(m.user).tz)}`,
          body: g.tv.length ? `On ${g.tv.slice(0, 2).join(" / ")}` : "Tap to see the matchup", url: `#/game/${g.id}`,
          tag: `tipoff-${g.id}`, ttl: 1200, urgency: "high", logKey: `tipoff:${g.id}` });
      }
    } else if (isCloseFinish(g)) {
      if (logged.has(`close:${g.id}`)) continue;
      log("close", g.id);
      if (baseline) continue;
      for (const m of [...new Set([...ownersOf(g.away.abbr), ...ownersOf(g.home.abbr)])]) {
        if (!m.user || !prefOf(m.user).close) continue;
        const { title, body } = closeText(g, m.teams);
        msgs.push({ user_id: m.user, kind: "close", title, body, url: `#/game/${g.id}`, tag: `close-${g.id}`, ttl: 300, urgency: "high", logKey: `close:${g.id}` });
      }
    }
  }

  // ---- weekly recap: Monday 8 AM to 9 PM Pacific, once per snapshot week
  const week = snaps?.[0]?.week;
  const p = pacific();
  if (week != null && !logged.has(`recap:${season.id}:${week}`)) {
    if (baseline) log("recap", `${season.id}:${week}`);
    else if (p.weekday === "Mon" && p.hour >= 8 && p.hour < 21) {
      log("recap", `${season.id}:${week}`);
      const leader = byTotal[0];
      for (const m of mgrs) {
        if (!m.user || !prefOf(m.user).recap) continue;
        const r = rankOf(m);
        msgs.push({ user_id: m.user, kind: "recap", title: "Your weekly recap is ready",
          body: r === 1 ? `You're in 1st with ${m.total} wins. See who won the week.` : `You're ${ordinal(r)}, ${leader.total - m.total} behind ${leader.name}. See who won the week.`,
          url: "#/recap", tag: "recap", logKey: `recap:${season.id}:${week}` });
      }
    }
  }

  // ---- record sync stuck for 2+ hours: tell commissioners, at most every 6 hours
  const newest = Math.max(0, ...(records ?? []).map((r: { updated_at: string }) => Date.parse(r.updated_at)).filter(Number.isFinite));
  if (newest && now - newest > 2 * 3600e3) {
    const key = String(Math.floor(now / (6 * 3600e3)));
    if (!logged.has(`stale:${key}`)) {
      log("stale", key);
      if (!baseline) for (const c of commish ?? []) msgs.push({ user_id: c.user_id, kind: "stale", title: "Standings sync looks stuck",
        body: `Records last updated ${Math.round((now - newest) / 3600e3)} hours ago. Check the sync-records function in Supabase.`, url: "#/", tag: "stale", logKey: `stale:${key}` });
    }
  }
  if (baseline) log("baseline", "v1");

  const preview = msgs.map(({ user_id, kind, title, body, url }) => ({ to: mgrs.find((m: any) => m.user === user_id)?.name ?? user_id, kind, title, body, url }));
  if (dry) return { dry: true, baseline, messages: preview, wouldLog: newLogs, rankUpdates: rankUpserts.length };
  // Claim each alert by inserting its log row. If another run got there first, its row already exists,
  // nothing comes back for it here, and this run skips that alert, so no one gets the same alert twice.
  const claimed = new Set<string>();
  if (newLogs.length) {
    const { data: ins, error } = await sb.from("notify_log").upsert(newLogs, { onConflict: "kind,key", ignoreDuplicates: true }).select("kind, key");
    if (error) throw new Error("Couldn't record sent alerts, so nothing was sent: " + error.message);
    for (const r of ins ?? []) claimed.add(`${r.kind}:${r.key}`);
  }
  const toSend = msgs.filter((m) => !m.logKey || claimed.has(m.logKey));
  if (rankUpserts.length) {
    const { error } = await sb.from("notify_rank").upsert(rankUpserts, { onConflict: "manager_id" });
    if (error) throw new Error("Couldn't save ranks, so nothing was sent: " + error.message);
  }
  const keys = await getKeys();
  const result = await deliver(toSend, keys);
  return { baseline, messages: toSend.length, ...result };
}

// ---------------------------------------------------------------- entry

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const url = new URL(req.url);
  try {
    if (req.method === "GET" && url.searchParams.has("key")) return json({ publicKey: (await getKeys()).publicKey });
    if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

    if (url.searchParams.has("test")) {
      const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
      const { data: u, error } = await sb.auth.getUser(token);
      if (error || !u?.user) return json({ error: "Sign in to send a test." }, 401);
      const { data: subs } = await sb.from("push_subscriptions").select("id").eq("user_id", u.user.id);
      if (!subs?.length) return json({ error: "Notifications aren't on for this account yet." }, 400);
      const r = await deliver([{ user_id: u.user.id, kind: "test", title: "Notifications are on",
        body: "This is what league alerts will look like.", url: "#/me", tag: "test" }], await getKeys());
      return json(r, r.sent ? 200 : 502);
    }

    const secret = Deno.env.get("SYNC_SECRET");
    if (!secret || req.headers.get("x-sync-secret") !== secret) return json({ error: "Unauthorized" }, 401);
    return json(await run(url.searchParams.has("dry")));
  } catch (err) {
    console.error(err);
    return json({ error: String((err as Error)?.message ?? err) }, 500);
  }
});
