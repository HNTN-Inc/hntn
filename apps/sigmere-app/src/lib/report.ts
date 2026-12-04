import "server-only";
import { supabaseServer } from "@hntn/core/supabase/server";
import { geoCode, type BenchmarkRow, type DateRange, type Place } from "@hntn/sigmere";

export interface Overview {
  visits: number;
  visitors: number;
  engaged: number;
  reached_out: number;
  leads: number;
  calls: number;
  forms: number;
  bookings: number;
  booked: number;
  won: number;
  won_cents: number | null;
  with_outcome: number;
  spam_blocked: number;
  duplicates_removed: number;
  spend_cents: number | null;
  by_channel: { channel: string; leads: number; booked: number }[];
  by_hour: number[];
  by_dow: number[];
}

export interface SourcesReport {
  channels: { channel: string; visits: number; leads: number; booked: number; won: number; won_cents: number | null }[];
  ai_assistants: { platform: string; visits: number }[];
  spend: Record<string, number>;
}

export interface WebsiteReport {
  pages: { path: string; visits: number; leads: number }[];
  devices: { device: string; visits: number; leads: number }[];
  forms: { form: string | null; started: number; sent: number; drop_fields: { field: string | null; n: number }[] | null }[];
  clicks: { kind: "rage_click" | "dead_click"; element: string | null; n: number }[];
  errors: { message: string | null; n: number; sessions: number; example_path: string | null }[];
  exits: { path: string | null; n: number }[];
  speed: { n: number; lcp_p75: number | null; inp_p75: number | null; cls_p75: number | null };
}

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const db = await supabaseServer();
  const { data, error } = await db.rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data as T;
}

/** Filters (p_f) come from the URL via pageFilters(); {} = everything. Every report takes the same shape. */
export type PF = Record<string, string>;
const span = (siteId: string, from: Date, to: Date, pf: PF = {}) => ({ p_site: siteId, p_from: from.toISOString(), p_to: to.toISOString(), p_f: pf });

export async function overview(siteId: string, r: DateRange, pf: PF = {}): Promise<{ cur: Overview; prev: Overview | null }> {
  const [cur, prev] = await Promise.all([
    rpc<Overview>("report_overview", span(siteId, r.from, r.to, pf)),
    r.compare ? rpc<Overview>("report_overview", span(siteId, r.prevFrom, r.prevTo, pf)) : Promise.resolve(null),
  ]);
  return { cur, prev };
}

export const sourcesReport = (siteId: string, r: DateRange, pf: PF = {}) => rpc<SourcesReport>("report_sources", span(siteId, r.from, r.to, pf));
export const websiteReport = (siteId: string, r: DateRange, pf: PF = {}) => rpc<WebsiteReport>("report_website", span(siteId, r.from, r.to, pf));

export interface NavStats { visits: number; consented: number; hosts: number; unverified: number }
export const navStats = (siteId: string) => rpc<NavStats>("site_nav_stats", { p_site: siteId });

/** The benchmark rows for this place only (own industry + census "all"). */
export async function benchmarksFor(place: Place): Promise<BenchmarkRow[]> {
  const codes = (["fsa", "city", "region", "country"] as const).map((l) => geoCode(l, place)).filter((c): c is string => !!c);
  if (codes.length === 0) return [];
  const db = await supabaseServer();
  const { data } = await db.from("benchmarks").select("*").in("industry", [place.industry ?? "", "all"]).in("geo_code", codes);
  return (data ?? []) as BenchmarkRow[];
}

export interface NeedsYouItem {
  id: string;
  kind: "alert" | "check";
  severity: string;
  title: string;
  detail: string | null;
  href: string;
  action: string;
}

const RANK: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };

/**
 * Open alerts + problems from the latest tracking check, most urgent first.
 * (Ranking by money at stake arrives with leak dollars in Phase 5.)
 */
export async function needsYou(siteId: string): Promise<NeedsYouItem[]> {
  const db = await supabaseServer();
  const [{ data: alerts }, { data: check }] = await Promise.all([
    db.from("alerts").select("id, kind, severity, title, detail").eq("site_id", siteId).is("resolved_at", null),
    db.from("checks").select("id, check_problems(id, code, severity, title, detail)").eq("site_id", siteId).order("run_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const items: NeedsYouItem[] = [
    ...(alerts ?? []).map((a) => ({
      id: a.id as string, kind: "alert" as const, severity: a.severity as string, title: a.title as string, detail: (a.detail as string | null) ?? null,
      href: a.kind === "form_errors" ? `/${siteId}/site-health?tab=website` : a.kind === "tag_silent" ? `/${siteId}/site-health?tab=tracking` : `/${siteId}/customers`,
      action: a.kind === "tag_silent" ? "Check tracking" : "Review",
    })),
    ...(((check as { check_problems?: { id: string; code: string; severity: string; title: string; detail: string | null }[] } | null)?.check_problems) ?? []).map((p) => ({
      id: p.id, kind: "check" as const, severity: p.severity, title: p.title, detail: p.detail, href: `/${siteId}/site-health?tab=tracking`, action: "See how to fix",
    })),
  ];
  return items.sort((a, b) => (RANK[a.severity] ?? 9) - (RANK[b.severity] ?? 9));
}

export interface CheckRow {
  id: string;
  run_at: string;
  score: number | null;
  results: { items?: import("@hntn/sigmere").CheckItem[]; tags?: import("@hntn/sigmere").TagSeen[]; pages?: string[] };
}

export async function latestChecks(siteId: string, n = 10): Promise<CheckRow[]> {
  const db = await supabaseServer();
  const { data } = await db.from("checks").select("id, run_at, score, results").eq("site_id", siteId).order("run_at", { ascending: false }).limit(n);
  return (data ?? []) as CheckRow[];
}
