import { areaChange } from "@hntn/sigmere";
import { siteDetail } from "@/lib/site-detail";
import { pageFilters } from "@/lib/filters";
import { areasData } from "@/lib/areas";
import { journeyData, sliceDropoff } from "@/lib/journey";

export const dynamic = "force-dynamic";

/** One area: numbers, StatCan context (or null), its drop-off and the suggested change in words. */
export async function GET(req: Request, { params }: { params: Promise<{ site: string; fsa: string }> }) {
  const { site: siteId, fsa } = await params;
  const code = fsa.toUpperCase();
  if (!/^[A-Z]\d[A-Z]$/.test(code)) return Response.json({ error: "Not a postal area (FSA)" }, { status: 400 });
  const site = await siteDetail(siteId);
  if (!site) return new Response("Not found", { status: 404 });
  const { range, pf } = pageFilters(new URL(req.url).searchParams);
  try {
    const data = await areasData(site, range, pf, { drops: false });
    const a = data.report.areas.find((x) => x.code === code);
    if (!a) return Response.json({ error: "No data for this area in this period" }, { status: 404 });
    const b = data.boundaries.get(code);
    const base = await journeyData(site, range, pf, "visited").catch(() => null);
    const flow = base ? await sliceDropoff(site, range, { ...pf, area: code }, base).catch(() => null) : null;
    return Response.json({
      area: { ...a, name: b?.name ?? null },
      context: b ? { households: b.households, median_income_cents: b.median_income_cents, source: b.source, as_of: b.as_of } : null,
      dropoff: flow ? { total: flow.total, stages: flow.stages, costliest: flow.costliest !== null ? flow.drops[flow.costliest] : null } : null,
      change: areaChange(a),
      unit: data.report.unit,
    }, { headers: { "cache-control": "no-store" } });
  } catch {
    return Response.json({ error: "Couldn't load this area" }, { status: 500 });
  }
}
