import { clampLimit, decodeCursor, encodeCursor, parseTime } from "@hntn/sigmere/integration";
import { apiAuth, apiError, apiJson, handler, siteInReach } from "@/lib/api/http";

export const dynamic = "force-dynamic";

/**
 * Leads, newest first. ?since= &until= (ISO), ?limit= (≤200), ?cursor= (from next_cursor),
 * ?include_test=true, ?include_spam=true. Duplicates are included with duplicate_of set.
 */
export const GET = handler("/api/v1/sites/[site]/leads", async (req: Request, { params }: { params: Promise<{ site: string }> }) => {
  const a = await apiAuth(req, "read");
  if ("res" in a) return a.res;
  const site = await siteInReach(a.ctx, (await params).site);
  if (!site) return apiError(404, "not_found", "No site with that id for this key.");
  const q = new URL(req.url).searchParams;
  const since = parseTime(q.get("since")), until = parseTime(q.get("until"));
  if ((q.get("since") && !since) || (q.get("until") && !until)) return apiError(400, "bad_request", "since and until must be ISO dates or times.");
  const cursor = q.get("cursor") ? decodeCursor(q.get("cursor")) : null;
  if (q.get("cursor") && !cursor) return apiError(400, "bad_request", "That cursor isn't one we gave out.");
  const limit = clampLimit(q.get("limit"));
  const { data, error } = await a.ctx.admin.rpc("api_leads", {
    p_site: site.id, p_since: since?.toISOString() ?? null, p_until: until?.toISOString() ?? null,
    p_after_ts: cursor?.ts ?? null, p_after_id: cursor?.id ?? null, p_limit: limit,
    p_test: q.get("include_test") === "true", p_spam: q.get("include_spam") === "true",
  });
  if (error) throw error;
  const rows = (data as { id: string; ts: string }[] | null) ?? [];
  const last = rows.at(-1);
  return apiJson({ data: rows, next_cursor: rows.length === limit && last ? encodeCursor(last.ts, last.id) : null });
});
