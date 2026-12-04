import { NextResponse } from "next/server";
import { siteDetail } from "@/lib/site-detail";
import { pageFilters } from "@/lib/filters";
import { journeyData } from "@/lib/journey";

export const dynamic = "force-dynamic";

/** Stages, counts, lost, money (with its value state), reasons per drop, example visitor ids, fastest fix. Same filter params as the pages. */
export async function GET(req: Request, { params }: { params: Promise<{ site: string }> }) {
  const { site: siteId } = await params;
  const site = await siteDetail(siteId);
  if (!site) return NextResponse.json({ error: { code: "not_found", message: "No such site." } }, { status: 404 });
  const url = new URL(req.url);
  const { range, pf } = pageFilters(url.searchParams);
  try {
    const data = await journeyData(site, range, pf, "visited");
    return NextResponse.json({ data: { ...data.dropoff, value_label: data.valueLabel, google_ads: data.googleAds } }, { headers: { "cache-control": "no-store" } });
  } catch {
    return NextResponse.json({ error: { code: "server_error", message: "Couldn't load the drop-off." } }, { status: 500 });
  }
}
