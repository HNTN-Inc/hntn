import "server-only";
import type { SupabaseClient } from "./types";
import { Ga4, ga4AccessToken, ga4Channel, ga4Env } from "@hntn/sigmere/ga4";

export interface Ga4Config {
  property_id?: string;
  property_name?: string;
  booking_event?: string;
}
export interface Ga4Connection { id: string; site_id: string; status: string; config: Ga4Config; last_sync_at: string | null }

/** A ready client for one connection: refresh token from Vault → access token. Never logs tokens. */
export async function ga4For(admin: SupabaseClient, connectionId: string): Promise<Ga4> {
  const { env, missing } = ga4Env();
  if (!env) throw new Error(`Missing ${missing.join(", ")}`);
  const { data: refresh, error } = await admin.rpc("read_connection_secret", { p_connection: connectionId });
  if (error || !refresh) throw new Error("Google Analytics isn't connected (no saved access). Reconnect.");
  return new Ga4(await ga4AccessToken(env, refresh as string));
}

const SYNC_EVERY_MS = 3 * 3600_000;
const DAYS = 90;

/**
 * Pulls confirmed bookings (the chosen GA4 event) for the last 90 days and replaces that window.
 * GA4 revises recent days, so the whole window is rewritten each time. Runs at most every 3 hours.
 */
export async function syncGa4(admin: SupabaseClient, conn: Ga4Connection, force = false) {
  const cfg = conn.config;
  if (!cfg.property_id || !cfg.booking_event) return { skipped: "not set up" };
  if (!force && conn.last_sync_at && Date.now() - Date.parse(conn.last_sync_at) < SYNC_EVERY_MS) return { skipped: "recent" };
  const ga = await ga4For(admin, conn.id);
  const rows = await ga.bookings(cfg.property_id, cfg.booking_event, `${DAYS}daysAgo`);
  const from = new Date(Date.now() - DAYS * 86_400_000).toISOString().slice(0, 10);
  const { error: delErr } = await admin.from("ga4_bookings_daily").delete().eq("site_id", conn.site_id).gte("day", from);
  if (delErr) throw new Error(`Couldn't save GA4 bookings (${delErr.message})`);
  if (rows.length) {
    const { error } = await admin.from("ga4_bookings_daily").upsert(
      rows.filter((r) => r.day >= from).map((r) => ({
        site_id: conn.site_id, day: r.day, source: r.source, medium: r.medium, campaign: r.campaign, campaign_id: r.campaign_id ?? "",
        channel: ga4Channel(r.source, r.medium), bookings: r.bookings, event_name: cfg.booking_event!,
      })),
      { onConflict: "site_id,day,source,medium,campaign,campaign_id" },
    );
    if (error) throw new Error(`Couldn't save GA4 bookings (${error.message})`);
  }
  await admin.from("connections").update({ last_sync_at: new Date().toISOString(), last_error: null }).eq("id", conn.id);
  return { rows: rows.length, bookings: rows.reduce((a, r) => a + r.bookings, 0) };
}
