/**
 * Google Ads API over REST (no SDK). Server-only: needs the developer token and OAuth client secret.
 * Version is one setting (GOOGLE_ADS_API_VERSION, default v26; Google retires each version after ~1 year).
 *
 * Reads: account info, campaign spend by day, spend by postal area, search terms, click_view (gclid →
 * campaign / ad group / keyword / area). Writes (each only after the owner approves in Sigmere): create the
 * Sigmere conversion actions, turn on auto-tagging, upload click conversions and adjustments.
 */
export const GOOGLE_ADS_SCOPE = "https://www.googleapis.com/auth/adwords";

export interface GoogleAdsEnv {
  developerToken: string;
  clientId: string;
  clientSecret: string;
  /** manager account (MCC) used to reach client accounts, digits only */
  loginCustomerId?: string | null;
  version?: string;
}

export function googleAdsEnv(e: Record<string, string | undefined> = process.env): { env: GoogleAdsEnv | null; missing: string[] } {
  const need = ["GOOGLE_ADS_DEVELOPER_TOKEN", "GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET"];
  const missing = need.filter((k) => !e[k]);
  if (missing.length) return { env: null, missing };
  return {
    env: {
      developerToken: e.GOOGLE_ADS_DEVELOPER_TOKEN!,
      clientId: e.GOOGLE_OAUTH_CLIENT_ID!,
      clientSecret: e.GOOGLE_OAUTH_CLIENT_SECRET!,
      loginCustomerId: e.GOOGLE_ADS_LOGIN_CUSTOMER_ID ? digits(e.GOOGLE_ADS_LOGIN_CUSTOMER_ID) : null,
      version: e.GOOGLE_ADS_API_VERSION || "v26",
    },
    missing: [],
  };
}

export const digits = (s: string) => s.replace(/\D/g, "");
/** 951-192-9411 style */
export const formatCustomerId = (id: string) => digits(id).replace(/^(\d{3})(\d{3})(\d{4})$/, "$1-$2-$3");
export const microsToCents = (m: string | number | null | undefined) => Math.round(Number(m ?? 0) / 10_000);

/** "2026-12-03 14:05:09+00:00", the format conversion uploads require. */
export function adsDateTime(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}+00:00`;
}
export const isoDay = (d: Date) => d.toISOString().slice(0, 10);
/** The calendar day in a time zone (Google Ads dates are in the account's own time zone). */
export function dayIn(d: Date, timeZone?: string | null): string {
  if (!timeZone) return isoDay(d);
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  } catch {
    return isoDay(d);
  }
}
/** The last n calendar days in the account's time zone, newest first (today included). */
export function lastDays(now: Date, n: number, timeZone?: string | null): string[] {
  const today = dayIn(now, timeZone);
  const base = Date.parse(`${today}T12:00:00Z`);
  return Array.from({ length: n }, (_, i) => isoDay(new Date(base - i * 86_400_000)));
}

// ---------------------------------------------------------------------------
// OAuth
// ---------------------------------------------------------------------------
export function authUrl(env: GoogleAdsEnv, redirectUri: string, state: string): string {
  const q = new URLSearchParams({
    client_id: env.clientId, redirect_uri: redirectUri, response_type: "code", scope: GOOGLE_ADS_SCOPE,
    access_type: "offline", prompt: "consent", include_granted_scopes: "true", state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

export async function exchangeCode(env: GoogleAdsEnv, code: string, redirectUri: string): Promise<{ refresh_token?: string; access_token: string; scope?: string }> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: env.clientId, client_secret: env.clientSecret, redirect_uri: redirectUri, grant_type: "authorization_code" }),
  });
  if (!res.ok) throw new GoogleAdsError(`token exchange failed (${res.status})`, res.status);
  return res.json();
}

export async function accessToken(env: GoogleAdsEnv, refreshToken: string): Promise<string> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ refresh_token: refreshToken, client_id: env.clientId, client_secret: env.clientSecret, grant_type: "refresh_token" }),
  });
  if (!res.ok) throw new GoogleAdsError(res.status === 400 ? "Google access was removed. Reconnect Google Ads." : `token refresh failed (${res.status})`, res.status);
  return ((await res.json()) as { access_token: string }).access_token;
}

// ---------------------------------------------------------------------------
// Client
// ---------------------------------------------------------------------------
export class GoogleAdsError extends Error {
  status?: number;
  details?: unknown;
  constructor(message: string, status?: number, details?: unknown) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

/** Plain-words message from a Google Ads error body. Never includes tokens. */
export function adsErrorMessage(body: unknown): string {
  const b = body as { error?: { message?: string; details?: { errors?: { message?: string; errorCode?: Record<string, string> }[] }[] } };
  const first = b?.error?.details?.[0]?.errors?.[0];
  const code = first?.errorCode ? Object.values(first.errorCode)[0] : null;
  return [first?.message ?? b?.error?.message ?? "Google Ads request failed", code ? `(${code})` : ""].filter(Boolean).join(" ");
}

export class GoogleAds {
  private env: GoogleAdsEnv;
  private token: string;
  constructor(env: GoogleAdsEnv, token: string) {
    this.env = env;
    this.token = token;
  }

  /** login: undefined = the env manager account (if set); null = no manager header; string = that manager. */
  private headers(login: string | null | undefined) {
    const h: Record<string, string> = { authorization: `Bearer ${this.token}`, "developer-token": this.env.developerToken, "content-type": "application/json" };
    const id = login === undefined ? this.env.loginCustomerId : login;
    if (id) h["login-customer-id"] = digits(id);
    return h;
  }
  private url(path: string) {
    return `https://googleads.googleapis.com/${this.env.version ?? "v26"}/${path}`;
  }
  private async call<T>(method: "GET" | "POST", path: string, body: unknown, login: string | null | undefined): Promise<T> {
    const res = await fetch(this.url(path), { method, headers: this.headers(login), body: body ? JSON.stringify(body) : undefined });
    const json = (await res.json().catch(() => ({}))) as T;
    if (!res.ok) throw new GoogleAdsError(adsErrorMessage(json), res.status, json);
    return json;
  }

  /** Accounts this login can reach directly (resource names → ids). */
  async listAccessibleCustomers(): Promise<string[]> {
    const r = await this.call<{ resourceNames?: string[] }>("GET", "customers:listAccessibleCustomers", undefined, null);
    return (r.resourceNames ?? []).map((n) => n.split("/")[1]!);
  }

  /** GAQL search, all pages, through a given manager login (or none). */
  async searchAs<T = Record<string, unknown>>(customerId: string, login: string | null | undefined, query: string): Promise<T[]> {
    const out: T[] = [];
    let pageToken: string | undefined;
    do {
      const r = await this.call<{ results?: T[]; nextPageToken?: string }>("POST", `customers/${digits(customerId)}/googleAds:search`, { query, pageToken }, login);
      out.push(...(r.results ?? []));
      pageToken = r.nextPageToken;
    } while (pageToken);
    return out;
  }
  search<T = Record<string, unknown>>(customerId: string, query: string): Promise<T[]> {
    return this.searchAs<T>(customerId, undefined, query);
  }

  /** POST customers/{id}{path}, e.g. ":uploadClickConversions" or "/conversionActions:mutate". */
  mutateAs<T>(customerId: string, login: string | null | undefined, path: string, body: unknown): Promise<T> {
    return this.call<T>("POST", `customers/${digits(customerId)}${path}`, body, login);
  }
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------
export const Q = {
  customer: `SELECT customer.id, customer.descriptive_name, customer.currency_code, customer.time_zone, customer.auto_tagging_enabled, customer.manager, customer.test_account FROM customer`,
  /** client accounts under a manager */
  children: `SELECT customer_client.id, customer_client.descriptive_name, customer_client.manager, customer_client.status, customer_client.level FROM customer_client WHERE customer_client.level <= 1`,
  spend: (from: string, to: string) =>
    `SELECT segments.date, campaign.id, campaign.name, metrics.cost_micros, metrics.impressions, metrics.clicks, metrics.conversions FROM campaign WHERE segments.date BETWEEN '${from}' AND '${to}' AND metrics.impressions > 0`,
  geo: (from: string, to: string) =>
    `SELECT segments.date, campaign.id, segments.geo_target_most_specific_location, metrics.cost_micros, metrics.impressions, metrics.clicks, metrics.conversions FROM geographic_view WHERE geographic_view.location_type = 'LOCATION_OF_PRESENCE' AND segments.date BETWEEN '${from}' AND '${to}' AND metrics.impressions > 0`,
  searchTerms: (from: string, to: string) =>
    `SELECT segments.date, campaign.id, ad_group.id, search_term_view.search_term, segments.keyword.info.text, metrics.cost_micros, metrics.impressions, metrics.clicks, metrics.conversions FROM search_term_view WHERE segments.date BETWEEN '${from}' AND '${to}' AND metrics.clicks > 0`,
  /** one day per query (API rule) */
  clicks: (day: string) =>
    `SELECT click_view.gclid, segments.date, campaign.id, campaign.name, ad_group.id, ad_group.name, click_view.keyword_info.text, click_view.keyword_info.match_type, click_view.area_of_interest.city, click_view.location_of_presence.city, click_view.location_of_presence.most_specific FROM click_view WHERE segments.date = '${day}'`,
  geoNames: (resourceNames: string[]) =>
    `SELECT geo_target_constant.resource_name, geo_target_constant.name, geo_target_constant.target_type, geo_target_constant.canonical_name FROM geo_target_constant WHERE geo_target_constant.resource_name IN (${resourceNames.map((r) => `'${r.replace(/'/g, "")}'`).join(", ")})`,
  sigmereActions: `SELECT conversion_action.resource_name, conversion_action.name, conversion_action.status, conversion_action.type FROM conversion_action WHERE conversion_action.name LIKE 'Sigmere%'`,
};

// ---------------------------------------------------------------------------
// Row mapping (REST returns camelCase; int64 come back as strings)
// ---------------------------------------------------------------------------
export type Row = Record<string, Record<string, unknown> | undefined>;
const s = (v: unknown) => (v == null ? null : String(v));

export function spendRows(rows: Row[]) {
  return rows.map((r) => ({
    date: s(r.segments?.date)!,
    campaign_id: s(r.campaign?.id)!,
    campaign_name: s(r.campaign?.name),
    spend_cents: microsToCents(r.metrics?.costMicros as string),
    impressions: Number(r.metrics?.impressions ?? 0),
    clicks: Number(r.metrics?.clicks ?? 0),
    platform_conversions: Number(r.metrics?.conversions ?? 0),
  }));
}

export function clickRows(rows: Row[]) {
  return rows
    .map((r) => {
      const cv = (r.clickView ?? {}) as { gclid?: string; keywordInfo?: { text?: string; matchType?: string }; areaOfInterest?: { city?: string }; locationOfPresence?: { city?: string; mostSpecific?: string } };
      return {
        gclid: cv.gclid ?? null,
        date: s(r.segments?.date),
        campaign_id: s(r.campaign?.id),
        campaign_name: s(r.campaign?.name),
        adgroup_id: s(r.adGroup?.id),
        adgroup_name: s(r.adGroup?.name),
        keyword: cv.keywordInfo?.text ?? null,
        match_type: cv.keywordInfo?.matchType ?? null,
        city_ref: cv.locationOfPresence?.city ?? cv.areaOfInterest?.city ?? null,
        postal_ref: cv.locationOfPresence?.mostSpecific ?? null,
      };
    })
    .filter((c) => c.gclid);
}

/** Canadian postal geo targets are forward sortation areas, named like "L6J". */
export function fsaFromGeoName(name: string | null | undefined): string | null {
  const m = (name ?? "").toUpperCase().match(/^([A-Z]\d[A-Z])\b/);
  return m ? m[1]! : null;
}

// ---------------------------------------------------------------------------
// Conversion actions Sigmere creates (on approval)
// ---------------------------------------------------------------------------
export const SIGMERE_ACTIONS = [
  { stage: "lead", name: "Sigmere · Lead", category: "SUBMIT_LEAD_FORM", primary: false },
  { stage: "booked", name: "Sigmere · Booked", category: "BOOK_APPOINTMENT", primary: true },
  { stage: "won", name: "Sigmere · Won", category: "PURCHASE", primary: false },
] as const;
export type UploadStage = (typeof SIGMERE_ACTIONS)[number]["stage"];

export function conversionActionOps(currency: string) {
  return SIGMERE_ACTIONS.map((a) => ({
    create: {
      name: a.name,
      type: "UPLOAD_CLICKS",
      category: a.category,
      status: "ENABLED",
      primaryForGoal: a.primary,
      countingType: "ONE_PER_CLICK",
      clickThroughLookbackWindowDays: 90,
      valueSettings: { defaultValue: 0, defaultCurrencyCode: currency, alwaysUseDefaultValue: false },
    },
  }));
}
