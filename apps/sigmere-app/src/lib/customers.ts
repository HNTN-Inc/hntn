import "server-only";
import { supabaseServer } from "@hntn/core/supabase/server";
import { buildVisits, typeFromPath, type EventIn, type SessionIn, type Visit } from "@hntn/sigmere";

/** Event types a journey needs (page views, scrolls, form steps, the actions that count). */
const JOURNEY_EVENTS = [
  "pageview", "scroll", "form_start", "form_submit", "form_field_exit", "booking_click", "booking_confirm",
  "tel_tap", "sms_tap", "whatsapp_tap", "mailto_tap", "rage_click", "dead_click",
];
const DAY = 86_400_000;

/** "Visitor #4821"-style label from the anonymous id: never a name. */
export const visitorLabel = (id: string | null | undefined) => {
  if (!id) return "Visitor";
  if (id.startsWith("offline:")) return "Offline customer";
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `Visitor #${String(h % 10000).padStart(4, "0")}`;
};

/** "Sarah M." from what the person typed. Only the first name and an initial are shown in lists. */
export const shortName = (fields: Record<string, unknown> | null | undefined) => {
  const raw = typeof fields?.name === "string" ? fields.name.trim() : "";
  if (!raw) return null;
  const [first, ...rest] = raw.split(/\s+/);
  const last = rest.pop();
  return last ? `${first} ${last[0]!.toUpperCase()}.` : first!;
};

/** Page types for a site: the owner's word, then detection, then URL rules. */
async function typeResolver(siteId: string) {
  const db = await supabaseServer();
  const { data } = await db.from("page_types").select("path, type").eq("site_id", siteId).limit(2000);
  const known = new Map((data ?? []).map((r) => [r.path as string, r.type as string]));
  return (path: string) => {
    const p = (path.split(/[?#]/)[0] || "/").toLowerCase().replace(/(.)\/+$/, "$1");
    return known.get(p) ?? typeFromPath(path);
  };
}

/**
 * Visits for each visitor, oldest first, up to `until` (the lead time + 1 hour), at most 90 days back.
 * Built from the tag's sessions and events; RLS applies (runs as the signed-in user).
 */
export async function visitsFor(siteId: string, ends: Map<string, Date>, opts: { maxVisits?: number } = {}): Promise<Map<string, Visit[]>> {
  const out = new Map<string, Visit[]>();
  const ids = [...ends.keys()].filter((v) => v && !v.startsWith("offline:"));
  if (!ids.length) return out;
  const latest = Math.max(...[...ends.values()].map((d) => d.getTime()));
  const earliest = Math.min(...[...ends.values()].map((d) => d.getTime()));
  const since = new Date(earliest - 90 * DAY).toISOString();
  const until = new Date(latest + 3_600_000).toISOString();
  const db = await supabaseServer();
  const [{ data: sess }, { data: ev }, typeOf] = await Promise.all([
    db.from("sessions").select("id, visitor_id, started_at, ended_at, pages, engaged_ms, device, source_id")
      .eq("site_id", siteId).in("visitor_id", ids).gte("started_at", since).lte("started_at", until).order("started_at").limit(3000),
    db.from("events").select("session_id, visitor_id, ts, type, path, props")
      .eq("site_id", siteId).in("visitor_id", ids).in("type", JOURNEY_EVENTS).gte("ts", since).lte("ts", until).order("ts").limit(20000),
    typeResolver(siteId),
  ]);
  const srcIds = [...new Set((sess ?? []).map((s) => s.source_id as string | null).filter(Boolean))] as string[];
  const { data: srcs } = srcIds.length
    ? await db.from("sources").select("id, channel, platform, campaign_id, keyword").in("id", srcIds)
    : { data: [] as { id: string; channel: string; platform: string | null; campaign_id: string | null; keyword: string | null }[] };
  const src = new Map((srcs ?? []).map((s) => [s.id as string, s]));
  const byVisitor = new Map<string, SessionIn[]>();
  for (const s of sess ?? []) {
    const end = ends.get(s.visitor_id as string);
    if (!end || new Date(s.started_at as string).getTime() > end.getTime() + 3_600_000) continue;
    if (new Date(s.started_at as string).getTime() < end.getTime() - 90 * DAY) continue;
    const so = s.source_id ? src.get(s.source_id as string) : undefined;
    const row: SessionIn = {
      id: s.id as string, visitor_id: s.visitor_id as string, started_at: s.started_at as string, ended_at: (s.ended_at as string | null) ?? null,
      pages: (s.pages as number) ?? 0, engaged_ms: Number(s.engaged_ms ?? 0), device: (s.device as string | null) ?? null,
      channel: (so?.channel as string) ?? "direct", platform: (so?.platform as string | null) ?? null,
      campaign_id: (so?.campaign_id as string | null) ?? null, keyword: (so?.keyword as string | null) ?? null,
    };
    (byVisitor.get(row.visitor_id) ?? byVisitor.set(row.visitor_id, []).get(row.visitor_id)!).push(row);
  }
  const evBy = new Map<string, EventIn[]>();
  for (const e of ev ?? []) {
    const k = e.visitor_id as string;
    (evBy.get(k) ?? evBy.set(k, []).get(k)!).push({ session_id: e.session_id as string, ts: e.ts as string, type: e.type as string, path: (e.path as string | null) ?? null, props: (e.props as Record<string, unknown> | null) ?? null });
  }
  for (const [v, list] of byVisitor) {
    const visits = buildVisits(list, evBy.get(v) ?? [], typeOf);
    out.set(v, opts.maxVisits ? visits.slice(-opts.maxVisits) : visits);
  }
  return out;
}

/** Campaign names for ids (from the ad platform sync). */
export async function campaignNames(siteId: string, ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const db = await supabaseServer();
  const { data } = await db.from("ad_spend_daily").select("campaign_id, campaign_name").eq("site_id", siteId).in("campaign_id", ids).not("campaign_name", "is", null).limit(500);
  return new Map((data ?? []).map((r) => [r.campaign_id as string, r.campaign_name as string]));
}
