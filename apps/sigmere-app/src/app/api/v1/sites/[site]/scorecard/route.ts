import { MIN_TRUTH, TARGETS, WINDOW_DAYS } from "@hntn/sigmere/accuracy";
import { apiAuth, apiError, apiJson, handler, siteInReach } from "@/lib/api/http";

export const dynamic = "force-dynamic";

/** The accuracy scorecard: state, the latest 14-day metrics, the last 30 days of states, open missed leads, last test. */
export const GET = handler("/api/v1/sites/[site]/scorecard", async (req: Request, { params }: { params: Promise<{ site: string }> }) => {
  const a = await apiAuth(req, "read");
  if ("res" in a) return a.res;
  const site = await siteInReach(a.ctx, (await params).site);
  if (!site) return apiError(404, "not_found", "No site with that id for this key.");
  const db = a.ctx.admin;
  const [days, missed, test] = await Promise.all([
    db.from("accuracy_days").select("day, metrics, met, state").eq("site_id", site.id).order("day", { ascending: false }).limit(30),
    db.from("missed_leads").select("id", { count: "exact", head: true }).eq("site_id", site.id).eq("status", "open"),
    db.from("accuracy_tests").select("ran_at, ok, detail").eq("site_id", site.id).order("ran_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const latest = days.data?.[0] ?? null;
  return apiJson({
    data: {
      site_id: site.id,
      state: site.accuracy_state,
      degraded_since: site.accuracy_degraded_since,
      targets: { ...TARGETS, window_days: WINDOW_DAYS, min_ground_truth_leads: MIN_TRUTH },
      latest: latest ? { day: latest.day, met: latest.met, metrics: latest.metrics } : null,
      history: (days.data ?? []).map((d) => ({ day: d.day, state: d.state, met: d.met })),
      missed_leads_open: missed.count ?? 0,
      last_test: test.data ?? null,
    },
  });
});
