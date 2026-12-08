import "server-only";
import { supabaseServer } from "@hntn/core/supabase/server";
import type { DateRange } from "@hntn/sigmere";

export interface ConfirmedBookings {
  event: string;
  property: string | null;
  lastSync: string | null;
  total: number;
  prevTotal: number | null;
  byChannel: { channel: string; bookings: number; clicks: number | null }[];
  clicks: number;
  /** Google Ads spend in the period ÷ bookings GA4 credits to Google Ads; null when either is missing */
  googleAdsCostPer: number | null;
  googleAdsBookings: number;
}

const day = (d: Date, tz: string) => d.toLocaleDateString("en-CA", { timeZone: tz });

/** Confirmed bookings from Google Analytics for a period, or null when it isn't connected. */
export async function confirmedBookings(siteId: string, range: DateRange, tz: string): Promise<ConfirmedBookings | null> {
  const db = await supabaseServer();
  const { data: conn } = await db.from("connections").select("status, config, last_sync_at").eq("site_id", siteId).eq("provider", "google_analytics").maybeSingle();
  const cfg = (conn?.config ?? {}) as { booking_event?: string; property_name?: string };
  if (conn?.status !== "active" || !cfg.booking_event) return null;
  // GA4 days are in the property's time zone; the site's is the closest we have.
  const from = day(range.from, tz);
  const to = day(new Date(range.to.getTime() - 1), tz);
  const [{ data: rows }, { data: prevRows }, { data: clicks }, { data: spend }] = await Promise.all([
    db.from("ga4_bookings_daily").select("channel, bookings").eq("site_id", siteId).gte("day", from).lte("day", to),
    range.compare
      ? db.from("ga4_bookings_daily").select("bookings").eq("site_id", siteId).gte("day", day(range.prevFrom, tz)).lte("day", day(new Date(range.prevTo.getTime() - 1), tz))
      : Promise.resolve({ data: null }),
    db.rpc("booking_clicks_by_channel", { p_site: siteId, p_from: range.from.toISOString(), p_to: range.to.toISOString() }),
    db.from("ad_spend_daily").select("spend_cents").eq("site_id", siteId).eq("platform", "google_ads").gte("date", from).lte("date", to),
  ]);
  const by = new Map<string, number>();
  for (const r of (rows ?? []) as { channel: string; bookings: number }[]) by.set(r.channel, (by.get(r.channel) ?? 0) + r.bookings);
  const clickBy = new Map<string, number>();
  for (const r of (clicks ?? []) as { channel: string; clicks: number }[]) clickBy.set(r.channel, Number(r.clicks));
  const total = [...by.values()].reduce((a, n) => a + n, 0);
  const gaBookings = by.get("google_ads") ?? 0;
  const spendCents = ((spend ?? []) as { spend_cents: number }[]).reduce((a, r) => a + Number(r.spend_cents), 0);
  return {
    event: cfg.booking_event,
    property: cfg.property_name ?? null,
    lastSync: conn.last_sync_at as string | null,
    total,
    prevTotal: prevRows ? (prevRows as { bookings: number }[]).reduce((a, r) => a + r.bookings, 0) : null,
    byChannel: [...by.entries()].map(([channel, bookings]) => ({ channel, bookings, clicks: clickBy.get(channel) ?? null })).sort((a, b) => b.bookings - a.bookings),
    clicks: [...clickBy.values()].reduce((a, n) => a + n, 0),
    googleAdsCostPer: spendCents > 0 && gaBookings > 0 ? Math.round(spendCents / gaBookings) : null,
    googleAdsBookings: gaBookings,
  };
}
