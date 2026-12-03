"use server";
import { revalidatePath } from "next/cache";
import { supabaseAdmin } from "@hntn/core/supabase/admin";
import { supabaseServer } from "@hntn/core/supabase/server";
import { runCheck, type CheckStats } from "@hntn/sigmere";
import { crawlSite } from "@hntn/sigmere/crawl";
import { siteDetail } from "@/lib/site-detail";

const TAG_BASE = process.env.NEXT_PUBLIC_TAG_URL ?? "https://tag.sigmere.com";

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
  revalidatePath(`/${siteId}/tracking`);
  return { ok: true, message: `Checked ${result.pages.length} page${result.pages.length === 1 ? "" : "s"}. Score ${result.score}.` };
}

const rid = () => crypto.randomUUID().replace(/-/g, "").slice(0, 22);

/**
 * Test lead: send a marked test form through the real collect endpoint (exactly as a browser would),
 * wait until it lands, then remove the test visit so it never counts. The lead stays as is_test proof.
 * Google Ads and CRM legs of the test arrive when those connect (Phase 4).
 */
export async function sendTestLead(siteId: string): Promise<{ ok: boolean; message: string }> {
  const site = await siteDetail(siteId);
  if (!site) return { ok: false, message: "Site not found." };
  const admin = supabaseAdmin();
  const v = `sgtest_${rid()}`;
  const s = `sgtest_${rid()}`;
  const t0 = Date.now();
  const url = `https://${site.domain}/`;
  const body = {
    k: site.site_key, v, s, n: 1, c: "u", wd: 0, lt: t0 - 9000, tv: "test", a: { q: {}, r: "" },
    e: [
      { t: "pageview", ts: t0 - 9000, u: url, p: { title: "Sigmere test lead" } },
      { t: "form_submit", ts: t0 - 1000, u: url, p: { f: "sigmere-test", fn: ["name"], hp: 0, ms: 7000, test: 1, fields: { name: "Sigmere test lead" } } },
    ],
  };
  const res = await fetch(`${TAG_BASE}/c`, {
    method: "POST",
    headers: {
      "content-type": "text/plain;charset=UTF-8",
      origin: `https://${site.domain}`,
      "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
    },
    body: JSON.stringify(body),
  }).catch(() => null);
  if (!res || res.status >= 400) return { ok: false, message: `The collect endpoint refused the test (${res?.status ?? "no answer"}).` };

  for (let i = 0; i < 12; i++) {
    const { data } = await admin.from("leads").select("id").eq("site_id", siteId).eq("visitor_id", v).eq("is_test", true).maybeSingle();
    if (data) {
      const secs = ((Date.now() - t0) / 1000).toFixed(1);
      await admin.rpc("retract_test_visit", { p_site: siteId, p_visitor: v });
      revalidatePath(`/${siteId}/tracking`);
      return { ok: true, message: `Test lead reached Sigmere in ${secs} s, then its visit was removed so it doesn't count.` };
    }
    await new Promise((r) => setTimeout(r, 750));
  }
  return { ok: false, message: "The test lead didn't arrive within 10 seconds. The tag endpoint may be down; we'll flag it." };
}
