import { supabaseAdmin } from "@hntn/core/supabase/admin";
import { logError } from "@hntn/core/log";
import { CORS, SITE_KEY } from "@/lib/http";
import { siteByKey } from "@/lib/site";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * "Is the tag installed?" ping: tag.sigmere.com/hb?k={siteKey}. Used by the install check and by
 * platform plugins (WordPress, Shopify) that load the tag server-side. Pageviews also mark a site live.
 */
async function handle(req: Request) {
  const k = new URL(req.url).searchParams.get("k") ?? "";
  if (!SITE_KEY.test(k)) return new Response(null, { status: 400, headers: CORS });
  try {
    const site = await siteByKey(k);
    if (!site) return new Response(null, { status: 404, headers: CORS });
    const { error } = await supabaseAdmin().rpc("heartbeat", { p_site_id: site.id });
    if (error) throw new Error(`heartbeat failed: ${error.message}`);
    return new Response(null, { status: 204, headers: { ...CORS, "Cache-Control": "no-store" } });
  } catch (err) {
    await logError(err, { app: "sigmere-tag", route: "/hb" });
    return new Response(null, { status: 500, headers: CORS });
  }
}
export const GET = handle;
export const POST = handle;
export { options as OPTIONS } from "@/lib/http";
