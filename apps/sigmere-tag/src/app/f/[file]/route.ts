import { logError } from "@hntn/core/log";
import { CORS, SITE_KEY } from "@/lib/http";
import { siteByKey } from "@/lib/site";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Tag config: tag.sigmere.com/f/{siteKey}.json
 *   q: 1 when the visitor is in Quebec and the site hasn't turned our banner off (Law 25 opt-in)
 *   x: sister domains for cross-domain links
 *   fixes: live website fixes (Phase 6)
 * Depends on the visitor's region, so it is cached privately in the browser only.
 */
export async function GET(req: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const key = file.replace(/\.json$/, "");
  const headers = { ...CORS, "Cache-Control": "private, max-age=300" };
  if (!file.endsWith(".json") || !SITE_KEY.test(key)) return Response.json({ error: "unknown site" }, { status: 404, headers: CORS });
  try {
    const site = await siteByKey(key);
    if (!site) return Response.json({ error: "unknown site" }, { status: 404, headers: CORS });
    const h = req.headers;
    const quebec = h.get("x-vercel-ip-country") === "CA" && h.get("x-vercel-ip-country-region") === "QC";
    const bannerOff = site.consent_settings?.quebec_banner === false;
    return Response.json({ v: 1, q: quebec && !bannerOff ? 1 : 0, x: site.cross_domains, fixes: [] }, { headers });
  } catch (err) {
    await logError(err, { app: "sigmere-tag", route: "/f" });
    return Response.json({ v: 1, q: 0, x: [], fixes: [] }, { headers: { ...CORS, "Cache-Control": "no-store" } });
  }
}
export { options as OPTIONS } from "@/lib/http";
