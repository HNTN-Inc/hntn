import { apiAuth, apiJson, handler } from "@/lib/api/http";

export const dynamic = "force-dynamic";

/** The workspaces this token reaches: its own and, for an agency, its clients. */
export const GET = handler("/api/v1/workspaces", async (req: Request) => {
  const a = await apiAuth(req, "read");
  if ("res" in a) return a.res;
  const { ctx } = a;
  const { data: ws } = await ctx.admin.from("workspaces").select("id, name, kind, parent_workspace_id, created_at").in("id", ctx.reach).order("created_at");
  const { data: sites } = await ctx.admin.from("sites").select("id, workspace_id, domain").in("workspace_id", ctx.reach).order("created_at");
  return apiJson({
    data: (ws ?? []).map((w) => ({
      id: w.id, name: w.name, kind: w.kind, agency_id: w.parent_workspace_id, created_at: w.created_at,
      sites: (sites ?? []).filter((s) => s.workspace_id === w.id).map((s) => ({ id: s.id, domain: s.domain })),
    })),
  });
});
