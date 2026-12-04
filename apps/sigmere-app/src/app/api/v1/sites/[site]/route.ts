import { apiAuth, apiError, apiJson, brandsFor, handler, publicSite, siteInReach } from "@/lib/api/http";

export const dynamic = "force-dynamic";

export const GET = handler("/api/v1/sites/[site]", async (req: Request, { params }: { params: Promise<{ site: string }> }) => {
  const a = await apiAuth(req, "read");
  if ("res" in a) return a.res;
  const site = await siteInReach(a.ctx, (await params).site);
  if (!site) return apiError(404, "not_found", "No site with that id for this key.");
  const brands = await brandsFor(a.ctx.admin, [site.workspace_id]);
  return apiJson({ data: publicSite(site, brands.get(site.workspace_id)) });
});
