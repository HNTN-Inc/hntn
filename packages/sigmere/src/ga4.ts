/**
 * Google Analytics 4: confirmed bookings from a booking tool (Jane, etc.) that reports to GA4.
 *
 * Read-only. Sigmere never writes to Analytics. Counts only: GA4 never gives us who booked, and
 * nothing personal is asked for. Booking tools like Jane strip personal and health details before
 * sending to GA4.
 */

export const GA4_SCOPE = "https://www.googleapis.com/auth/analytics.readonly";

export interface Ga4Env {
  clientId: string;
  clientSecret: string;
}

export function ga4Env(e: Record<string, string | undefined> = process.env): { env: Ga4Env | null; missing: string[] } {
  const need = ["GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET"];
  const missing = need.filter((k) => !e[k]);
  if (missing.length) return { env: null, missing };
  return { env: { clientId: e.GOOGLE_OAUTH_CLIENT_ID!, clientSecret: e.GOOGLE_OAUTH_CLIENT_SECRET! }, missing: [] };
}

export function ga4AuthUrl(env: Ga4Env, redirectUri: string, state: string): string {
  const q = new URLSearchParams({
    client_id: env.clientId, redirect_uri: redirectUri, response_type: "code", scope: GA4_SCOPE,
    access_type: "offline", prompt: "consent", include_granted_scopes: "true", state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

export class Ga4Error extends Error {
  status: number;
  constructor(message: string, status = 0) {
    super(message);
    this.status = status;
  }
}

async function token(env: Ga4Env, body: Record<string, string>) {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: env.clientId, client_secret: env.clientSecret, ...body }),
  });
  if (!res.ok) throw new Ga4Error(res.status === 400 && body.grant_type === "refresh_token" ? "Google Analytics access was removed. Reconnect it." : `Google sign-in failed (${res.status})`, res.status);
  return res.json() as Promise<{ access_token: string; refresh_token?: string; scope?: string }>;
}
export const ga4ExchangeCode = (env: Ga4Env, code: string, redirectUri: string) =>
  token(env, { code, redirect_uri: redirectUri, grant_type: "authorization_code" });
export const ga4AccessToken = async (env: Ga4Env, refreshToken: string) =>
  (await token(env, { refresh_token: refreshToken, grant_type: "refresh_token" })).access_token;

// ---------------------------------------------------------------------------
// Pure helpers (tested)
// ---------------------------------------------------------------------------

/** GA4 report row → numbers. GA4 returns dates as YYYYMMDD and "(not set)" for blanks. */
export interface Ga4Row { dimensionValues?: { value?: string }[]; metricValues?: { value?: string }[] }

export interface BookingRow {
  day: string; // YYYY-MM-DD
  source: string;
  medium: string;
  campaign: string;
  campaign_id: string | null;
  bookings: number;
}

const blank = (v: string | undefined) => (!v || v === "(not set)" || v === "(none)" ? "" : v);
export const ga4Day = (v: string) => (/^\d{8}$/.test(v) ? `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}` : null);

/** Rows from the bookings report (dimensions: date, source, medium, campaign name, campaign id). Same keys are summed. */
export function parseBookingRows(rows: Ga4Row[] | undefined): BookingRow[] {
  const out = new Map<string, BookingRow>();
  for (const r of rows ?? []) {
    const d = r.dimensionValues ?? [];
    const day = ga4Day(d[0]?.value ?? "");
    const n = Math.round(Number(r.metricValues?.[0]?.value ?? 0));
    if (!day || !Number.isFinite(n) || n <= 0) continue;
    const row: BookingRow = {
      day,
      source: blank(d[1]?.value).toLowerCase().slice(0, 200) || "(direct)",
      medium: blank(d[2]?.value).toLowerCase().slice(0, 100) || "(none)",
      campaign: blank(d[3]?.value).slice(0, 200),
      campaign_id: /^\d{3,20}$/.test(blank(d[4]?.value)) ? blank(d[4]?.value) : null,
      bookings: n,
    };
    const k = [row.day, row.source, row.medium, row.campaign, row.campaign_id ?? ""].join("\u0001");
    const prev = out.get(k);
    if (prev) prev.bookings += n;
    else out.set(k, row);
  }
  return [...out.values()];
}

/** Sigmere's channel names for GA4 source/medium, so bookings sit next to the same channels as visits. */
export function ga4Channel(source: string, medium: string): string {
  const s = source.toLowerCase();
  const m = medium.toLowerCase();
  const paid = /^(cpc|ppc|paid|paidsearch|paid_search|cpm|cpv|display|paid_social|paidsocial|retargeting)$/.test(m) || m.startsWith("paid");
  if (/google|adwords/.test(s)) return paid ? "google_ads" : /maps|business/.test(s) || /maps|gbp|business/.test(m) ? "google_maps" : m === "organic" ? "google_organic" : "referral";
  if (/bing|microsoft/.test(s)) return paid ? "bing_ads" : "bing_organic";
  if (/facebook|instagram|^fb$|^ig$|meta|messenger/.test(s)) return paid ? "meta_paid" : "meta_organic";
  if (/tiktok/.test(s)) return "tiktok";
  if (/linkedin|lnkd/.test(s)) return "linkedin";
  if (/chatgpt|openai|perplexity|claude|gemini|copilot/.test(s)) return "ai_assistant";
  if (m === "email" || /mail/.test(s)) return "email";
  if (s === "(direct)" && m === "(none)") return "direct";
  if (m === "referral") return "referral";
  return "other";
}

/** Event names that look like a finished booking, best first. Used to suggest which event to count. */
export function suggestBookingEvents(events: { name: string; count: number }[]): string[] {
  const score = (n: string) => {
    const x = n.toLowerCase();
    if (/(booking|appointment|book)_?(complete|completed|confirmed|confirm|success|made)/.test(x)) return 0;
    if (x === "purchase") return 1;
    if (/thank|confirm/.test(x)) return 2;
    if (/book|appoint|schedul/.test(x) && !/click|start|view|open|begin/.test(x)) return 3;
    return 9;
  };
  return events
    .filter((e) => score(e.name) < 9)
    .sort((a, b) => score(a.name) - score(b.name) || b.count - a.count)
    .map((e) => e.name);
}

/** GA4's automatic events never mean "a booking"; hidden from the picker to keep it short. */
export const GA4_AUTO_EVENTS = new Set([
  "page_view", "session_start", "first_visit", "user_engagement", "scroll", "click", "view_search_results",
  "file_download", "video_start", "video_progress", "video_complete", "form_start", "form_submit",
]);

// ---------------------------------------------------------------------------
// Client
// ---------------------------------------------------------------------------

export interface Ga4Property { id: string; name: string; account: string }

export class Ga4 {
  private readonly accessToken: string;
  constructor(accessToken: string) {
    this.accessToken = accessToken;
  }

  private async call<T>(url: string, body?: unknown): Promise<T> {
    const res = await fetch(url, {
      method: body ? "POST" : "GET",
      headers: { authorization: `Bearer ${this.accessToken}`, ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      let msg = `Google Analytics error ${res.status}`;
      try {
        const j = (await res.json()) as { error?: { message?: string; status?: string } };
        if (j.error?.status === "PERMISSION_DENIED" && /has not been used|is disabled/.test(j.error.message ?? "")) msg = "The Google Analytics APIs aren't switched on in Sigmere's Google Cloud project yet.";
        else if (j.error?.status === "PERMISSION_DENIED") msg = "This Google login can't read that Analytics property.";
        else if (j.error?.message) msg = `Google Analytics: ${j.error.message.slice(0, 200)}`;
      } catch { /* keep the generic message */ }
      throw new Ga4Error(msg, res.status);
    }
    return res.json() as Promise<T>;
  }

  /** Every GA4 property this login can read. */
  async listProperties(): Promise<Ga4Property[]> {
    const out: Ga4Property[] = [];
    let page = "";
    for (let i = 0; i < 10; i++) {
      const j = await this.call<{ accountSummaries?: { displayName?: string; propertySummaries?: { property: string; displayName?: string }[] }[]; nextPageToken?: string }>(
        `https://analyticsadmin.googleapis.com/v1beta/accountSummaries?pageSize=200${page ? `&pageToken=${encodeURIComponent(page)}` : ""}`,
      );
      for (const a of j.accountSummaries ?? []) for (const p of a.propertySummaries ?? []) out.push({ id: p.property.replace(/^properties\//, ""), name: p.displayName ?? "", account: a.displayName ?? "" });
      if (!j.nextPageToken) break;
      page = j.nextPageToken;
    }
    return out;
  }

  private report(propertyId: string, body: unknown) {
    if (!/^\d{3,20}$/.test(propertyId)) throw new Ga4Error("Bad property id");
    return this.call<{ rows?: Ga4Row[] }>(`https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`, body);
  }

  /** Event names in the last 90 days with counts (for the "which event is a booking?" picker). */
  async eventNames(propertyId: string): Promise<{ name: string; count: number }[]> {
    const j = await this.report(propertyId, {
      dateRanges: [{ startDate: "90daysAgo", endDate: "today" }],
      dimensions: [{ name: "eventName" }], metrics: [{ name: "eventCount" }],
      orderBys: [{ metric: { metricName: "eventCount" }, desc: true }], limit: 200,
    });
    return (j.rows ?? []).map((r) => ({ name: r.dimensionValues?.[0]?.value ?? "", count: Number(r.metricValues?.[0]?.value ?? 0) })).filter((e) => e.name);
  }

  /** Confirmed bookings per day and session source/medium/campaign. */
  async bookings(propertyId: string, eventName: string, startDate: string, endDate = "today"): Promise<BookingRow[]> {
    const j = await this.report(propertyId, {
      dateRanges: [{ startDate, endDate }],
      dimensions: [{ name: "date" }, { name: "sessionSource" }, { name: "sessionMedium" }, { name: "sessionCampaignName" }, { name: "sessionCampaignId" }],
      metrics: [{ name: "eventCount" }],
      dimensionFilter: { filter: { fieldName: "eventName", stringFilter: { matchType: "EXACT", value: eventName } } },
      limit: 10000,
    });
    return parseBookingRows(j.rows);
  }
}
