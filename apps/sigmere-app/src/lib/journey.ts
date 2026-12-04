import "server-only";
import { supabaseServer } from "@hntn/core/supabase/server";
import {
  benchmarkSource, buildDropoff, clientValue, formatBenchmark, industryByKey, kindOfIndustry, METRICS, ownHealthy, pickBenchmark, pickHealthy,
  STAGES, stageCounts, type BenchmarkRow, type DateRange, type Dropoff, type DropoffRaw, type Healthy, type ValueEstimateRow,
} from "@hntn/sigmere";
import { benchmarksFor, type PF } from "@/lib/report";
import type { SiteDetail } from "@/lib/site-detail";

const iso = (d: Date) => d.toISOString();

async function rawDropoff(siteId: string, from: Date, to: Date, pf: PF, kind: string): Promise<DropoffRaw> {
  const db = await supabaseServer();
  const { data, error } = await db.rpc("report_dropoff", { p_site: siteId, p_from: iso(from), p_to: iso(to), p_f: pf, p_kind: kind });
  if (error) throw new Error(`report_dropoff: ${error.message}`);
  return data as DropoffRaw;
}

/** The 6 calendar months before the window ends (oldest first), each with counts per stage. Own history only. */
export async function monthlyStages(site: SiteDetail, end: Date, pf: PF) {
  const kind = kindOfIndustry(site.industry);
  const months = Array.from({ length: 6 }, (_, i) => {
    const from = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - 5 + i, 1));
    const to = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - 4 + i, 1));
    return { from, to: to > end ? end : to, label: from.toLocaleDateString("en-CA", { month: "short", timeZone: "UTC" }), month: from.toISOString().slice(0, 7) };
  });
  const raws = await Promise.all(months.map((m) => rawDropoff(site.id, m.from, m.to, pf, kind)));
  return months.map((m, i) => ({ ...m, counts: stageCounts(raws[i]!, kind) }));
}

/** Network / PaidMedia / public rates for "continue into stage X", stored as metric step_<stage key>. */
function benchHealthy(bench: BenchmarkRow[], place: Parameters<typeof pickBenchmark>[2], key: string): (Healthy & { reference?: boolean }) | null {
  const row = pickBenchmark(bench, `step_${key}`, place) as (BenchmarkRow & { source_kind?: string | null }) | null;
  if (!row || row.p50 == null) return null;
  const kind = (row.source_kind ?? (row.source === "sigmere_network" ? "network" : row.source === "paidmedia" ? "paidmedia" : "public")) as string;
  return {
    rate: row.p50, source_kind: kind === "reference" ? "public" : (kind as Healthy["source_kind"]), reference: kind === "reference",
    label: benchmarkSource(row), as_of: row.as_of, n: row.n,
  };
}

export interface JourneyData {
  dropoff: Dropoff;
  monthly: Awaited<ReturnType<typeof monthlyStages>>;
  bench: BenchmarkRow[];
  valueLabel: string | null;
  googleAds: boolean;
  /** "clicked Search – Langley" / "came from your ads" / "visited" */
  who: string;
  /** the normal rate per stage and the customer value used for dollars (reused for per-campaign / per-area drop-offs) */
  healthy: Record<string, Healthy | null>;
  value: { cents: number; label: string; estimated: boolean } | null;
}

export async function journeyData(site: SiteDetail, range: DateRange, pf: PF, who: string): Promise<JourneyData> {
  const kind = kindOfIndustry(site.industry);
  const place = { industry: site.industry, city: site.city, region: site.region, country: site.country };
  const db = await supabaseServer();
  const [raw, monthly, bench, { data: est }, { data: conn }] = await Promise.all([
    rawDropoff(site.id, range.from, range.to, pf, kind),
    // Own history = the 6 months before this window starts, so a bad month doesn't lower its own bar.
    monthlyStages(site, range.from, pf),
    benchmarksFor(place),
    db.from("value_estimates").select("*").eq("industry", site.industry ?? ""),
    db.from("connections").select("status").eq("site_id", site.id).eq("provider", "google_ads").maybeSingle(),
  ]);
  const value = clientValue({
    ownerCents: site.avg_client_value_cents, ownerSource: site.value_source, estimates: (est ?? []) as ValueEstimateRow[], place,
    industryLabel: site.industry ? industryByKey(site.industry)?.label : null, estimateApproved: site.estimate_approved,
  });
  const defs = STAGES[kind];
  const healthy: Record<string, Healthy | null> = {};
  for (let i = 1; i < defs.length; i++) {
    const key = defs[i]!.key;
    const prevKey = defs[i - 1]!.key;
    const own = ownHealthy(monthly.map((m) => ({ entering: m.counts[prevKey] ?? 0, continued: m.counts[key] ?? 0, month: m.month })));
    const b = benchHealthy(bench, place, key);
    healthy[key] = pickHealthy([own, b].filter(Boolean) as (Healthy & { reference?: boolean })[]);
  }
  const v = value ? { cents: value.cents, label: value.label, estimated: value.state !== "real" } : null;
  const dropoff = buildDropoff(raw, { kind, days: range.days, healthy, value: v });
  return { dropoff, monthly, bench, valueLabel: value?.label ?? null, googleAds: conn?.status === "active", who, healthy, value: v };
}

/**
 * The drop-off for a slice (one campaign, one area) with the site's own normal rates and customer value,
 * so the dollars are comparable with the site-wide Journey Map. One query per slice.
 */
export async function sliceDropoff(site: SiteDetail, range: DateRange, pf: PF, base: Pick<JourneyData, "healthy" | "value">): Promise<Dropoff> {
  const kind = kindOfIndustry(site.industry);
  const raw = await rawDropoff(site.id, range.from, range.to, pf, kind);
  return buildDropoff(raw, { kind, days: range.days, healthy: base.healthy, value: base.value });
}

export interface DeepData {
  compare: { measure: string; you: string; bench: string; source: string; worse: boolean }[];
  trend: { label: string; rate: number | null; entering: number }[];
  notes: { when: string; summary: string }[];
  math: string | null;
  market: { label: string; value: string; source: string }[];
}

const pct = (r: number | null) => (r === null ? "—" : `${Math.round(r * 100)}%`);

/** Go deeper for one drop: compare, 6-month trend with change-log notes, the dollar math, the local market. */
export async function deepData(site: SiteDetail, data: JourneyData, dropIdx: number, currency: string): Promise<DeepData | null> {
  const d = data.dropoff.drops[dropIdx];
  if (!d) return null;
  const place = { industry: site.industry, city: site.city, region: site.region, country: site.country };
  const compare: DeepData["compare"] = [];
  const row = pickBenchmark(data.bench, `step_${d.toKey}`, place);
  compare.push({
    measure: "Kept going at this step",
    you: pct(d.rate),
    bench: row ? formatBenchmark(row, currency) : "—",
    source: row ? benchmarkSource(row) : "Not enough data for your area yet",
    worse: !!row && row.p25 != null && d.rate !== null && d.rate < row.p25,
  });
  if (d.healthy?.source_kind === "own") compare.push({ measure: "Your normal for this step", you: pct(d.rate), bench: pct(d.healthy.rate), source: d.healthy.label, worse: d.rate !== null && d.rate < d.healthy.rate });
  compare.push({ measure: "Phones kept going", you: pct(d.phone.rate), bench: pct(d.desktop.rate), source: "Your desktop visitors, same step", worse: d.phone.rate !== null && d.desktop.rate !== null && d.phone.rate < d.desktop.rate - 0.05 });

  const prevKey = d.fromKey;
  const trend = data.monthly.map((m) => {
    const entering = m.counts[prevKey] ?? 0;
    return { label: m.label, entering, rate: entering ? (m.counts[d.toKey] ?? 0) / entering : null };
  });
  const db = await supabaseServer();
  const since = data.monthly[0]?.from ?? new Date(Date.now() - 180 * 86_400_000);
  const { data: changes } = await db.from("changes").select("summary, created_at").eq("site_id", site.id).gte("created_at", since.toISOString()).is("undone_at", null).order("created_at", { ascending: false }).limit(5);
  const notes = (changes ?? []).map((c) => ({ when: new Date(c.created_at as string).toLocaleDateString("en-CA", { month: "short", day: "numeric" }), summary: c.summary as string }));

  let math: string | null = null;
  if (d.math && d.healthy) {
    const m = d.math;
    const money = (c: number) => new Intl.NumberFormat("en-CA", { style: "currency", currency, maximumFractionDigits: 0 }).format(c / 100);
    math = `(${pct(m.healthy)} normal − ${pct(m.actual)} yours) × ${m.entering.toLocaleString("en-CA")} people × ${pct(m.later)} who book after this step × ${money(m.valueCents)} a customer ÷ ${m.months.toFixed(1)} months. Normal: ${d.healthy.label}. Value: ${data.valueLabel ?? "—"}.`;
  }

  const market: DeepData["market"] = [];
  for (const metric of ["monthly_searches", "cpc", "competitors", "competitor_rating", "cpl"]) {
    const r = pickBenchmark(data.bench, metric, place);
    market.push({ label: METRICS[metric]?.label ?? metric, value: r ? formatBenchmark(r, currency) : "—", source: r ? benchmarkSource(r) : METRICS[metric]?.unlock ?? "" });
  }
  return { compare, trend, notes, math, market };
}

/** Where each reason's action goes. Every link keeps the filters. */
export const REASON_ACTION: Record<string, string> = {
  slow_phone: "site-health?tab=website#speed",
  outside: "sources?tab=map",
  bot: "site-health?tab=tracking",
  low_scroll: "fix-list?tab=todo",
  broken: "site-health?tab=website#clicks",
  price_hunt: "fix-list?tab=todo",
  field_quit: "site-health?tab=website#forms",
  booking_issue: "site-health?tab=tracking",
};

