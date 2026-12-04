import { apiAuth, apiJson, brandsFor, handler, publicSite, sitesInReach } from "@/lib/api/http";

export const dynamic = "force-dynamic";

/** Sites (one per website) with their tag snippet, tag status and accuracy state. ?workspace_id= narrows it. */
export const GET = handler("/api/v1/sites", async (req: Request) => {
  const a = await apiAuth(req, "read");
  if ("res" in a) return a.res;
  const ws = new URL(req.url).searchParams.get("workspace_id");
  const sites = await sitesInReach(a.ctx, ws);
  const brands = await brandsFor(a.ctx.admin, [...new Set(sites.map((s) => s.workspace_id))]);
  return apiJson({ data: sites.map((s) => publicSite(s, brands.get(s.workspace_id))) });
});
