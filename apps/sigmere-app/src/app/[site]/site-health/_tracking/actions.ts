"use server";
import { revalidatePath } from "next/cache";
import { supabaseAdmin } from "@hntn/core/supabase/admin";
import { supabaseServer } from "@hntn/core/supabase/server";
import { runCheck, type CheckStats } from "@hntn/sigmere";
import { crawlSite } from "@hntn/sigmere/crawl";
import { siteDetail } from "@/lib/site-detail";
import { runTestLead } from "@/lib/accuracy/test-lead";

/**
 * Tracking check: read the site (same crawler as onboarding, read-only), join it with what the tag has
 * seen, score it and store the result. The user must be able to read the site (RLS); only the write of
 * the result uses the service role, because checks are system-written.
 */
export async function runTrackingCheck(siteId: string): Promise<{ ok: boolean; message: string }> {
  const site = await siteDetail(siteId);
  if (!site) return { ok: false, message: "Site not found." };
  const db = await supabaseServer();
  const admin = supabaseAdmin();

  const { data: last } = await db.from("checks").select("run_at").eq("site_id", siteId).order("run_at", { ascending: false }).limit(1).maybeSingle();
  if (last && Date.now() - new Date(last.run_at as string).getTime() < 60_000) return { ok: false, message: "A check just ran. Try again in a minute." };

  const [pages, { data: stats, error }, { data: gads }] = await Promise.all([
    crawlSite(site.domain, 16),
    db.rpc("check_stats", { p_site: siteId }),
    db.from("connections").select("status, config").eq("site_id", siteId).eq("provider", "google_ads").eq("status", "active").maybeSingle(),
  ]);
  const { data: health } = gads ? await db.rpc("loop_health", { p_site: siteId, p_days: 30 }) : { data: null };
  const h = health as { sent: number; failed: number; leads: number; matchable: number } | null;
  const loop = h ? { uploadsEnabled: !!(gads?.config as { uploads_enabled?: boolean })?.uploads_enabled, sent: h.sent, failed: h.failed, leads: h.leads, matchable: h.matchable } : null;
  if (error) return { ok: false, message: "Couldn't read your tag data." };
  const result = runCheck(pages, { siteKey: site.site_key, domain: site.domain, crossDomains: site.cross_domains ?? [], stats: { ...(stats as CheckStats), googleAdsConnected: !!gads, loop } });

  const { data: check, error: e1 } = await admin
    .from("checks")
    .insert({ site_id: siteId, url: `https://${site.domain}/`, score: result.score, results: { items: result.items, tags: result.tags, pages: result.pages, v: 1 } })
    .select("id")
    .single();
  if (e1 || !check) return { ok: false, message: "Couldn't save the check." };
  const problems = result.items.filter((i) => i.ok === false);
  if (problems.length) {
    await admin.from("check_problems").insert(problems.map((p) => ({ check_id: check.id, code: p.code, severity: p.severity ?? "medium", title: p.label, detail: [p.detail, p.fix].filter(Boolean).join(" ") })));
  }
  // "Conversion tag removed" alert: the tag used to be live and now isn't on the home page.
  const home = result.items.find((i) => i.code === "tag_all_pages");
  if (home?.ok === false && home.severity === "critical" && site.last_heartbeat_at) {
    await admin.rpc("open_alert", { p_site: siteId, p_kind: "tag_removed", p_sev: "critical", p_title: "Your Sigmere tag was removed", p_detail: home.detail });
  } else if (home?.ok) {
    await admin.rpc("resolve_alert", { p_site: siteId, p_kind: "tag_removed" });
  }
  revalidatePath(`/${siteId}/site-health`);
  return { ok: true, message: `Checked ${result.pages.length} page${result.pages.length === 1 ? "" : "s"}. Score ${result.score}.` };
}

/** Test lead, on demand (the same run happens automatically each week). */
export async function sendTestLead(siteId: string): Promise<{ ok: boolean; message: string }> {
  const site = await siteDetail(siteId);
  if (!site) return { ok: false, message: "Site not found." };
  const r = await runTestLead(supabaseAdmin(), site, "manual");
  revalidatePath(`/${siteId}/site-health`);
  return r;
}

/** Missed-lead status (open / explained / fixed). Editors only, enforced in the database. */
export async function setMissedStatus(id: string, status: string): Promise<{ ok: boolean }> {
  const db = await supabaseServer();
  const { error } = await db.rpc("set_missed_status", { p_id: id, p_status: status });
  return { ok: !error };
}
