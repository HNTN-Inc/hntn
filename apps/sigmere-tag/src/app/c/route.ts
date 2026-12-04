import { prepareBatch, unverifiedHost } from "@hntn/sigmere";
import { supabaseAdmin } from "@hntn/core/supabase/admin";
import { logError } from "@hntn/core/log";
import { CORS, SITE_KEY } from "@/lib/http";
import { siteByKey } from "@/lib/site";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY = 64 * 1024;
const done = (status = 204) => new Response(null, { status, headers: CORS });

/**
 * Collect endpoint. The tag posts text/plain JSON (sendBeacon) so there is no CORS preflight.
 * Validates key + origin, drops bots, keeps only safe fields, classifies the source, then one RPC
 * writes events, session, source/touch and leads.
 */
export async function POST(req: Request) {
  let raw: { k?: unknown };
  try {
    const text = await req.text();
    if (text.length > MAX_BODY) return done(413);
    raw = JSON.parse(text);
  } catch {
    return done(400);
  }
  if (typeof raw?.k !== "string" || !SITE_KEY.test(raw.k)) return done(400);

  try {
    const site = await siteByKey(raw.k);
    if (!site) return done(404);
    const h = req.headers;
    const result = await prepareBatch(raw, {
      site,
      ua: h.get("user-agent") ?? "",
      origin: h.get("origin") ?? h.get("referer"),
      geo: {
        country: h.get("x-vercel-ip-country"),
        region: h.get("x-vercel-ip-country-region"),
        city: h.get("x-vercel-ip-city"),
        postal: h.get("x-vercel-ip-postal-code"),
      },
      now: Date.now(),
    });
    if (!result.ok) {
      // Tag running on a hostname that isn't allowed: count nothing, but queue it so the owner can add it.
      if (result.reason === "origin") await noteUnverified(site.id, h.get("origin") ?? h.get("referer"));
      return done(result.status);
    }
    const { error } = await supabaseAdmin().rpc("ingest", { p: result.batch });
    if (error) throw new Error(`ingest failed: ${error.message}`);
    return done(204);
  } catch (err) {
    await logError(err, { app: "sigmere-tag", route: "/c" });
    return done(500);
  }
}
export { options as OPTIONS } from "@/lib/http";

// One note per site + hostname per instance every 10 minutes is plenty for the queue.
const noted = new Map<string, number>();
async function noteUnverified(siteId: string, origin: string | null) {
  const host = unverifiedHost(origin);
  if (!host) return;
  const key = `${siteId}|${host.host}`;
  const last = noted.get(key);
  if (last && Date.now() - last < 600_000) return;
  if (noted.size > 5000) noted.clear();
  noted.set(key, Date.now());
  const { error } = await supabaseAdmin().rpc("note_unverified_domain", { p_site: siteId, p_host: host.host, p_path: host.path });
  if (error) await logError(new Error(`note_unverified_domain: ${error.message}`), { app: "sigmere-tag", route: "/c" });
}
