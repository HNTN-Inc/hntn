import "server-only";
import { supabaseServer } from "@hntn/core/supabase/server";
import { areaReport, MIN_AREA_VISITS, type AreaIn, type AreaReport, type DateRange, type Drop } from "@hntn/sigmere";
import type { SiteDetail } from "@/lib/site-detail";
import type { PF } from "@/lib/report";
import { journeyData, sliceDropoff } from "@/lib/journey";

export interface AreasRaw {
  rows: AreaIn[];
  leads_total: number;
  no_location: number;
  by_method: Record<string, number>;
  outcomes_known: boolean;
  spend_synced: boolean;
}

export interface Boundary { code: string; name: string | null; geojson: { type: string; coordinates: unknown } | null; households: number | null; median_income_cents: number | null; as_of: string | null; source: string | null }

export interface AreasData {
  raw: AreasRaw;
  report: AreaReport;
  boundaries: Map<string, Boundary>;
  /** biggest drop per area (areas with 30+ visits, top 8 by money at stake) */
  drops: Map<string, Drop | null>;
  googleAds: boolean;
}

export async function areasData(site: SiteDetail, range: DateRange, pf: PF, opts: { drops?: boolean } = {}): Promise<AreasData> {
  const db = await supabaseServer();
  const [{ data, error }, { data: conn }] = await Promise.all([
    db.rpc("report_areas", { p_site: site.id, p_from: range.from.toISOString(), p_to: range.to.toISOString(), p_f: pf }),
    db.from("connections").select("status").eq("site_id", site.id).eq("provider", "google_ads").maybeSingle(),
  ]);
  if (error) throw new Error(`report_areas: ${error.message}`);
  const raw = data as AreasRaw;
  const report = areaReport(raw.rows, { days: range.days, outcomesKnown: raw.outcomes_known });
  const codes = report.areas.map((a) => a.code);
  const { data: b } = codes.length
    ? await db.from("fsa_boundaries").select("fsa, name, geojson, households, median_income_cents, as_of, source").in("fsa", codes)
    : { data: [] };
  const boundaries = new Map((b ?? []).map((x) => [x.fsa as string, { code: x.fsa as string, name: (x.name as string | null) ?? null, geojson: (x.geojson as Boundary["geojson"]) ?? null, households: (x.households as number | null) ?? null, median_income_cents: (x.median_income_cents as number | null) ?? null, as_of: (x.as_of as string | null) ?? null, source: (x.source as string | null) ?? null }]));
  const drops = new Map<string, Drop | null>();
  if (opts.drops !== false) {
    const top = report.areas.filter((a) => a.visits >= MIN_AREA_VISITS).slice(0, 8);
    if (top.length) {
      const base = await journeyData(site, range, pf, "visited").catch(() => null);
      if (base) {
        const res = await Promise.all(top.map((a) => sliceDropoff(site, range, { ...pf, area: a.code }, base).catch(() => null)));
        top.forEach((a, i) => {
          const d = res[i];
          drops.set(a.code, d && d.costliest !== null ? d.drops[d.costliest]! : null);
        });
      }
    }
  }
  return { raw, report, boundaries, drops, googleAds: conn?.status === "active" };
}
