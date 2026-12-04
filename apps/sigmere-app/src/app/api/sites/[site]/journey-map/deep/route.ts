import { NextResponse } from "next/server";
import { siteDetail } from "@/lib/site-detail";
import { pageFilters } from "@/lib/filters";
import { deepData, journeyData } from "@/lib/journey";

export const dynamic = "force-dynamic";

/** Go deeper for one drop (?stage=<stage key the drop leads into>): compare rows, 6-month trend + change-log notes, math, market. */
export async function GET(req: Request, { params }: { params: Promise<{ site: string }> }) {
  const { site: siteId } = await params;
  const site = await siteDetail(siteId);
  if (!site) return NextResponse.json({ error: { code: "not_found", message: "No such site." } }, { status: 404 });
  const url = new URL(req.url);
  const { range, pf } = pageFilters(url.searchParams);
  try {
    const data = await journeyData(site, range, pf, "visited");
    const idx = data.dropoff.drops.findIndex((d) => d.toKey === url.searchParams.get("stage"));
    if (idx < 0) return NextResponse.json({ error: { code: "bad_request", message: "Unknown stage." } }, { status: 400 });
    const deep = await deepData(site, data, idx, site.currency);
    return NextResponse.json({ data: deep }, { headers: { "cache-control": "no-store" } });
  } catch {
    return NextResponse.json({ error: { code: "server_error", message: "Couldn't load the deeper look." } }, { status: 500 });
  }
}
