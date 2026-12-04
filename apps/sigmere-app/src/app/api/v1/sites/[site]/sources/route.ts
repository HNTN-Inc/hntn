import { parseTime } from "@hntn/sigmere/integration";
import { apiAuth, apiError, apiJson, handler, siteInReach } from "@/lib/api/http";

export const dynamic = "force-dynamic";

/**
 * Visits and leads by channel for a period (?from= &to=, default the last 30 days, at most 400 days).
 * Real leads only (no test, spam or duplicates). Won value counts only amounts from the CRM or the owner.
 */
export const GET = handler("/api/v1/sites/[site]/sources", async (req: Request, { params }: { params: Promise<{ site: string }> }) => {
  const a = await apiAuth(req, "read");
  if ("res" in a) return a.res;
  const site = await siteInReach(a.ctx, (await params).site);
  if (!site) return apiError(404, "not_found", "No site with that id for this key.");
  const q = new URL(req.url).searchParams;
  const to = parseTime(q.get("to")) ?? new Date();
  const from = parseTime(q.get("from")) ?? new Date(to.getTime() - 30 * 86_400_000);
  if (from >= to || to.getTime() - from.getTime() > 400 * 86_400_000) return apiError(400, "bad_request", "from must be before to, at most 400 days apart.");
  const { data, error } = await a.ctx.admin.rpc("report_sources", { p_site: site.id, p_from: from.toISOString(), p_to: to.toISOString() });
  if (error) throw error;
  const r = data as { channels: unknown[]; ai_assistants: unknown[]; spend: Record<string, number> };
  return apiJson({ data: { site_id: site.id, from: from.toISOString(), to: to.toISOString(), currency: site.currency, channels: r.channels, ai_assistants: r.ai_assistants, spend_cents: r.spend } });
});
