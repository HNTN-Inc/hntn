import { siteDetail } from "@/lib/site-detail";
import { pageFilters } from "@/lib/filters";
import { areasData } from "@/lib/areas";

export const dynamic = "force-dynamic";

const cell = (v: unknown) => {
  const s = v == null ? "" : String(v);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; // keep spreadsheets from running formulas
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/**
 * Area map data by postal area (FSA), same filters as the page. JSON by default; `format=csv` for a file.
 * Read-only: drafting a budget shift goes through the Fix list, never the ad account.
 */
export async function GET(req: Request, { params }: { params: Promise<{ site: string }> }) {
  const { site: siteId } = await params;
  const site = await siteDetail(siteId);
  if (!site) return new Response("Not found", { status: 404 });
  const url = new URL(req.url);
  const { range, pf } = pageFilters(url.searchParams);
  let data;
  try {
    data = await areasData(site, range, pf, { drops: false });
  } catch {
    return Response.json({ error: "Couldn't load areas" }, { status: 500 });
  }
  const { report, raw, boundaries } = data;
  if (url.searchParams.get("format") === "csv") {
    const lines = [["area", "name", "spend", "spend_estimated", "impressions", "clicks", "visits", report.unit, "cost_each", "spend_share_pct", "customer_share_pct", "gap_pts", "action", "enough_visits"].join(",")];
    for (const a of report.areas) {
      lines.push([
        a.code, boundaries.get(a.code)?.name ?? "", (a.cents / 100).toFixed(2), a.est ? "yes" : "", a.impr, a.clicks, a.visits, a.customers,
        a.costEach != null ? (a.costEach / 100).toFixed(2) : "", (a.spendShare * 100).toFixed(1), (a.custShare * 100).toFixed(1), a.gap.toFixed(1), a.action, a.thin ? "no" : "yes",
      ].map(cell).join(","));
    }
    return new Response(lines.join("\n") + "\n", {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="sigmere-areas-${range.from.toISOString().slice(0, 10)}.csv"`,
        "cache-control": "no-store",
      },
    });
  }
  return Response.json({
    range: { from: range.from.toISOString(), to: range.to.toISOString(), days: range.days },
    unit: report.unit,
    total_cents: report.totalCents,
    total_customers: report.totalCustomers,
    waste: report.waste,
    areas: report.areas.map((a) => ({ ...a, name: boundaries.get(a.code)?.name ?? null })),
    location: { leads_total: raw.leads_total, no_location: raw.no_location, by_method: raw.by_method },
    spend_synced: raw.spend_synced,
  }, { headers: { "cache-control": "no-store" } });
}
