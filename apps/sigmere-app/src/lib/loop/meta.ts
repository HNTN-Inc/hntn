import "server-only";
import type { SupabaseClient } from "./types";
import { lastDays } from "@hntn/sigmere/google-ads";
import { MetaAds, metaEnv } from "@hntn/sigmere/meta-ads";

export interface MetaConfig {
  ad_account_id?: string;
  name?: string;
  currency?: string | null;
  time_zone?: string | null;
  business?: string | null;
}
export interface MetaConnection { id: string; site_id: string; status: string; config: MetaConfig; last_sync_at: string | null }

/** Sigmere's Meta client (HNTN's system user token from the server's settings). */
export function metaClient(): MetaAds {
  const { env, missing } = metaEnv();
  if (!env) throw new Error(`Meta isn't set up on Sigmere yet (${missing.join(", ")}).`);
  return new MetaAds(env);
}

const SYNC_EVERY_MS = 3 * 3600_000;
const DAYS = 30;

/**
 * Read-only: Meta spend per campaign per day for the last 30 days, into ad_spend_daily (platform "meta").
 * Meta revises recent days, so the window is rewritten each time. At most every 3 hours.
 */
export async function syncMeta(admin: SupabaseClient, conn: MetaConnection, force = false, now = new Date()) {
  const cfg = conn.config;
  if (!cfg.ad_account_id) return { skipped: "no ad account picked" };
  if (!force && conn.last_sync_at && Date.now() - Date.parse(conn.last_sync_at) < SYNC_EVERY_MS) return { skipped: "recent" };
  const days = lastDays(now, DAYS, cfg.time_zone);
  const to = days[0]!;
  const from = days[days.length - 1]!;
  const rows = await metaClient().campaignSpend(cfg.ad_account_id, from, to);
  const { error: delErr } = await admin.from("ad_spend_daily").delete().eq("site_id", conn.site_id).eq("platform", "meta").gte("date", from);
  if (delErr) throw new Error(`Couldn't save Meta spend (${delErr.message})`);
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await admin.from("ad_spend_daily").upsert(
      rows.slice(i, i + 500).map((r) => ({ ...r, site_id: conn.site_id, platform: "meta" })),
      { onConflict: "site_id,date,platform,campaign_id" },
    );
    if (error) throw new Error(`Couldn't save Meta spend (${error.message})`);
  }
  await admin.from("connections").update({ last_sync_at: new Date().toISOString(), last_error: null }).eq("id", conn.id);
  return { rows: rows.length, spend_cents: rows.reduce((a, r) => a + r.spend_cents, 0) };
}
