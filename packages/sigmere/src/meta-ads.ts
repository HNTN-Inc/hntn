/**
 * Meta Marketing API (Graph API) over REST (no SDK). Server-only.
 *
 * Access: HNTN's own Business Manager system user token (META_ADS_TOKEN, ads_read), the same kind
 * Hinton Ad uses. Sigmere reaches the ad accounts that token was given in Business Manager. When
 * META_APP_SECRET is set, every call carries appsecret_proof so a leaked token alone can't be used.
 * Version is one setting (META_GRAPH_VERSION, default v27.0).
 *
 * Reads only: the ad accounts the token reaches, one account's details, and spend per campaign per day.
 * Nothing here writes to Meta. Sending results back (Conversions API) is a later phase and asks first.
 */
import { createHmac } from "node:crypto";

export interface MetaEnv {
  token: string;
  appSecret?: string | null;
  version: string;
}

export function metaEnv(e: Record<string, string | undefined> = process.env): { env: MetaEnv | null; missing: string[] } {
  if (!e.META_ADS_TOKEN) return { env: null, missing: ["META_ADS_TOKEN"] };
  return { env: { token: e.META_ADS_TOKEN, appSecret: e.META_APP_SECRET || null, version: e.META_GRAPH_VERSION || "v27.0" }, missing: [] };
}

/** "act_123" or "123" → "123" */
export const metaAccountId = (id: string) => id.replace(/^act_/, "").replace(/\D/g, "");

/** Meta reports money as a decimal string in the account currency ("12.34"). */
export const metaMoneyToCents = (v: string | number | null | undefined) => Math.round(Number(v ?? 0) * 100);

/** Plain words for an account_status number (Graph API AdAccount.account_status). */
export const META_ACCOUNT_STATUS: Record<number, string> = {
  1: "active", 2: "disabled", 3: "unsettled (ads stopped until the balance is paid)", 7: "pending risk review",
  8: "pending settlement", 9: "in grace period", 100: "pending closure", 101: "closed",
};

export class MetaError extends Error {
  code?: number;
  status?: number;
  constructor(message: string, status?: number, code?: number) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** Plain-words message from a Graph API error body. Never includes tokens. */
export function metaErrorMessage(body: unknown, status?: number): string {
  const e = (body as { error?: { message?: string; code?: number; error_user_msg?: string } })?.error;
  if (e?.code === 190) return "Meta access expired or was removed. Put a new META_ADS_TOKEN in Sigmere's settings.";
  if (e?.code === 200 || e?.code === 10) return "Sigmere's Meta access doesn't include this ad account. Add the account to the system user in Business Manager.";
  if (e?.code === 17 || e?.code === 4 || e?.code === 80004) return "Meta says too many requests for now. Sigmere tries again later.";
  return (e?.error_user_msg || e?.message || `Meta request failed${status ? ` (${status})` : ""}`).slice(0, 300);
}

export interface MetaAccount {
  id: string;
  name: string;
  currency: string | null;
  time_zone: string | null;
  status: number | null;
  business: string | null;
}

export interface MetaSpendRow {
  date: string;
  campaign_id: string;
  campaign_name: string | null;
  spend_cents: number;
  impressions: number;
  clicks: number;
  platform_conversions: number;
}

/** Actions Meta counts as a result for a lead-gen or booking business (for the "platform says" column only). */
const RESULT_ACTIONS = new Set(["lead", "onsite_conversion.lead_grouped", "offsite_conversion.fb_pixel_lead", "complete_registration", "schedule", "offsite_conversion.fb_pixel_schedule", "contact", "purchase", "offsite_conversion.fb_pixel_purchase"]);

type InsightRow = {
  date_start?: string;
  campaign_id?: string;
  campaign_name?: string;
  spend?: string;
  impressions?: string;
  clicks?: string;
  actions?: { action_type?: string; value?: string }[];
};

export function spendRowsFromInsights(rows: InsightRow[]): MetaSpendRow[] {
  return rows
    .filter((r) => r.date_start && r.campaign_id)
    .map((r) => {
      // Meta lists both "lead" and its pixel/on-site parts; take the largest, never the sum, so one lead isn't counted twice.
      const results = (r.actions ?? []).filter((a) => RESULT_ACTIONS.has(a.action_type ?? "")).map((a) => Number(a.value ?? 0));
      return {
        date: r.date_start!,
        campaign_id: r.campaign_id!,
        campaign_name: r.campaign_name ?? null,
        spend_cents: metaMoneyToCents(r.spend),
        impressions: Number(r.impressions ?? 0),
        clicks: Number(r.clicks ?? 0),
        platform_conversions: results.length ? Math.max(...results) : 0,
      };
    });
}

type Fetch = typeof fetch;

export class MetaAds {
  private env: MetaEnv;
  private fetcher: Fetch;
  constructor(env: MetaEnv, fetcher: Fetch = fetch) {
    this.env = env;
    this.fetcher = fetcher;
  }

  private auth(): Record<string, string> {
    const p: Record<string, string> = { access_token: this.env.token };
    if (this.env.appSecret) p.appsecret_proof = createHmac("sha256", this.env.appSecret).update(this.env.token).digest("hex");
    return p;
  }

  private async get<T>(pathOrUrl: string, params: Record<string, string> = {}): Promise<T> {
    const url = pathOrUrl.startsWith("https://") ? new URL(pathOrUrl) : new URL(`https://graph.facebook.com/${this.env.version}/${pathOrUrl}`);
    for (const [k, v] of Object.entries({ ...params, ...this.auth() })) url.searchParams.set(k, v);
    const res = await this.fetcher(url, { method: "GET" });
    const json = (await res.json().catch(() => ({}))) as T & { error?: { code?: number } };
    if (!res.ok || json?.error) throw new MetaError(metaErrorMessage(json, res.status), res.status, json?.error?.code);
    return json;
  }

  /** Follows Graph API paging (next links) up to a page cap. */
  private async all<T>(path: string, params: Record<string, string>, maxPages = 20): Promise<T[]> {
    const out: T[] = [];
    let page = await this.get<{ data?: T[]; paging?: { next?: string } }>(path, params);
    for (let i = 0; ; i++) {
      out.push(...(page.data ?? []));
      const next = page.paging?.next;
      if (!next || i + 1 >= maxPages) break;
      // the next link already carries the query; auth is set again by get()
      page = await this.get(next);
    }
    return out;
  }

  /** Ad accounts this token reaches (system user: the accounts assigned to it in Business Manager). */
  async listAccounts(): Promise<MetaAccount[]> {
    const rows = await this.all<{ account_id?: string; id?: string; name?: string; currency?: string; timezone_name?: string; account_status?: number; business?: { name?: string } }>(
      "me/adaccounts", { fields: "account_id,name,currency,timezone_name,account_status,business{name}", limit: "100" }, 5);
    return rows.map((r) => ({ id: metaAccountId(r.account_id ?? r.id ?? ""), name: r.name ?? "", currency: r.currency ?? null, time_zone: r.timezone_name ?? null, status: r.account_status ?? null, business: r.business?.name ?? null }));
  }

  async account(id: string): Promise<MetaAccount> {
    const r = await this.get<{ account_id?: string; name?: string; currency?: string; timezone_name?: string; account_status?: number; business?: { name?: string } }>(
      `act_${metaAccountId(id)}`, { fields: "account_id,name,currency,timezone_name,account_status,business{name}" });
    return { id: metaAccountId(r.account_id ?? id), name: r.name ?? "", currency: r.currency ?? null, time_zone: r.timezone_name ?? null, status: r.account_status ?? null, business: r.business?.name ?? null };
  }

  /** Spend per campaign per day, in the account's own time zone, inclusive dates (YYYY-MM-DD). */
  async campaignSpend(id: string, from: string, to: string): Promise<MetaSpendRow[]> {
    const rows = await this.all<InsightRow>(`act_${metaAccountId(id)}/insights`, {
      level: "campaign",
      time_increment: "1",
      time_range: JSON.stringify({ since: from, until: to }),
      fields: "date_start,campaign_id,campaign_name,spend,impressions,clicks,actions",
      limit: "500",
    });
    return spendRowsFromInsights(rows);
  }
}
