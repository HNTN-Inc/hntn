import { CORS, SITE_KEY } from "@/lib/http";

export const runtime = "edge";

/** Fix config: tag.sigmere.com/f/{siteKey}.json. Phase 0: no fixes. Phase 6 serves live fixes. */
export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  if (!file.endsWith(".json") || !SITE_KEY.test(file.replace(/\.json$/, ""))) return Response.json({ error: "unknown site" }, { status: 404, headers: CORS });
  return Response.json({ v: 0, fixes: [] }, { headers: { "Cache-Control": "public, max-age=300", ...CORS } });
}
export { options as OPTIONS } from "@/lib/http";
