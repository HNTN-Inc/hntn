import { CORS, SITE_KEY } from "@/lib/http";
import { TAG_HASH, TAG_JS } from "@/generated/tag";

export const runtime = "edge";

/**
 * Stable loader: tag.sigmere.com/s/{siteKey}.js — the one line customers paste.
 * The bundle is identical for every site except the key, so it's cached for 5 minutes with an
 * ETag: browsers revalidate cheaply and pick up a new version within 5 minutes of a deploy.
 */
export async function GET(req: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const key = file.replace(/\.js$/, "");
  const js = { "Content-Type": "application/javascript; charset=utf-8", ...CORS };
  if (!file.endsWith(".js") || !SITE_KEY.test(key)) return new Response("/* sigmere: unknown site */", { status: 404, headers: js });
  const etag = `"${TAG_HASH}-${key.slice(0, 8)}"`;
  const headers = { ...js, ETag: etag, "Cache-Control": "public, max-age=300, stale-while-revalidate=86400", "X-Content-Type-Options": "nosniff" };
  if (req.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
  return new Response(TAG_JS.replace("__SG_KEY__", key), { headers });
}
export { options as OPTIONS } from "@/lib/http";
