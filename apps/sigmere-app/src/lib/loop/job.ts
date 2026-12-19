import "server-only";
import type { SupabaseClient } from "./types";
import { adsFor, sendResults, syncAds, type AdsConnection } from "./google";
import { syncGhl, type GhlConnection } from "./ghl";
import { runOwnerAsks } from "./asks";
import { syncGa4, type Ga4Connection } from "./ga4";
import { syncMeta, type MetaConnection } from "./meta";

/** Every 15 min (pg_cron → /api/jobs/loop): sync ad data (Google, Meta), pull CRM outcomes, send results back, ask owners. */
export async function runLoopJob(admin: SupabaseClient, opts: { siteId?: string; deadlineMs?: number } = {}) {
  const deadline = Date.now() + (opts.deadlineMs ?? 50_000);
  const report: Record<string, unknown> = {};
  let q = admin.from("connections").select("id, workspace_id, site_id, provider, status, external_account_id, config, last_sync_at").in("provider", ["google_ads", "ghl", "google_analytics", "meta"]).eq("status", "active");
  if (opts.siteId) q = q.eq("site_id", opts.siteId);
  const { data: conns } = await q;
  // CRM first, so outcomes it brings in go to Google in the same run
  const ordered = [...(conns ?? [])].sort((a, b) => (a.provider === "ghl" ? -1 : 1) - (b.provider === "ghl" ? -1 : 1));
  for (const c of ordered) {
    if (Date.now() > deadline) break;
    try {
      if (c.provider === "meta") {
        report[`meta:${c.site_id}`] = await syncMeta(admin, c as MetaConnection, !!opts.siteId);
      } else if (c.provider === "google_analytics") {
        report[`google_analytics:${c.site_id}`] = await syncGa4(admin, c as Ga4Connection, !!opts.siteId);
      } else if (c.provider === "ghl") {
        const { data: token } = await admin.rpc("read_connection_secret", { p_connection: c.id });
        if (!token) throw new Error("GoHighLevel token missing. Reconnect.");
        report[`ghl:${c.site_id}`] = await syncGhl(admin, c as GhlConnection, token as string);
      } else {
        const conn = c as AdsConnection;
        if (!conn.config?.customer_id) continue;
        const { ads } = await adsFor(admin, conn.id);
        const synced = await syncAds(admin, conn, ads);
        const { data: site } = await admin.from("sites").select("estimate_approved").eq("id", conn.site_id).single();
        const { data: accuracyOk } = await admin.rpc("accuracy_gate", { p_site: conn.site_id });
        const results = await sendResults(admin, conn, ads, { estimateApproved: !!site?.estimate_approved, accuracyOk: accuracyOk === true });
        await admin.from("connections").update({ last_sync_at: new Date().toISOString(), last_error: null }).eq("id", conn.id);
        report[`google_ads:${c.site_id}`] = { ...synced, ...results };
      }
    } catch (e) {
      const msg = (e as Error).message.slice(0, 300);
      await admin.from("connections").update({ last_error: msg }).eq("id", c.id);
      report[`${c.provider}:${c.site_id}`] = { error: msg };
    }
  }
  if (!opts.siteId && Date.now() < deadline) {
    try { report.asks = await runOwnerAsks(admin); } catch (e) { report.asks = { error: (e as Error).message }; }
  }
  return report;
}
