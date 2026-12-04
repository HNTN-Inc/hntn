import { apiAuth, apiError, apiJson, brandsFor, handler, publicSite, readJson, siteInReach } from "@/lib/api/http";
import { normaliseDomain } from "@/lib/domain";

export const dynamic = "force-dynamic";

/**
 * Agency keys with write:clients: add a client (workspace + site) under the agency. Returns the site with its
 * tag snippet, ready to install. Each call creates a new client, so check GET /sites first to avoid doubles.
 */
export const POST = handler("/api/v1/clients", async (req: Request) => {
  const a = await apiAuth(req, "write:clients");
  if ("res" in a) return a.res;
  const { data: ws } = await a.ctx.admin.from("workspaces").select("kind").eq("id", a.ctx.workspaceId).single();
  if (ws?.kind !== "agency") return apiError(403, "not_an_agency", "Only an agency workspace's key can add clients.");
  const body = (await readJson(req)) as { name?: unknown; website?: unknown } | null;
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const domain = typeof body?.website === "string" ? normaliseDomain(body.website) : null;
  if (!name || name.length > 120) return apiError(400, "bad_request", "name is required (up to 120 characters).");
  if (!domain) return apiError(400, "bad_request", "website must be a website address, like neurologikrehab.com.");
  const { data: siteId, error } = await a.ctx.admin.rpc("create_client_as_service", { p_agency: a.ctx.workspaceId, p_name: name, p_domain: domain, p_by: null });
  if (error) throw error;
  a.ctx.reach.push((await a.ctx.admin.from("sites").select("workspace_id").eq("id", siteId as string).single()).data!.workspace_id as string);
  const site = await siteInReach(a.ctx, siteId as string);
  const brands = await brandsFor(a.ctx.admin, [site!.workspace_id]);
  return apiJson({ data: publicSite(site!, brands.get(site!.workspace_id)) }, 201);
});
