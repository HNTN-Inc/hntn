import "server-only";
import { supabaseServer } from "@hntn/core/supabase/server";
import type { BusinessProfile } from "@hntn/sigmere";

export interface SiteDetail {
  id: string;
  workspace_id: string;
  domain: string;
  site_key: string;
  status: "waiting_for_tag" | "live" | "silent" | "paused";
  last_heartbeat_at: string | null;
  business_profile: BusinessProfile | Record<string, never>;
  profile_read_at: string | null;
  onboarded_at: string | null;
  industry: string | null;
  city: string | null;
  region: string | null;
  country: string | null;
  currency: string;
  timezone: string;
  cross_domains: string[];
  allowed_origins: string[];
  platform: string | null;
  avg_client_value_cents: number | null;
  value_source: "crm" | "owner" | "local_estimate" | null;
  estimate_approved: boolean;
}

/** One site the signed-in user can see (RLS), or null. */
export async function siteDetail(siteId: string): Promise<SiteDetail | null> {
  if (!/^[0-9a-f-]{36}$/.test(siteId)) return null;
  const db = await supabaseServer();
  const { data } = await db
    .from("sites")
    .select("id, workspace_id, domain, site_key, status, last_heartbeat_at, business_profile, profile_read_at, onboarded_at, industry, city, region, country, currency, timezone, cross_domains, allowed_origins, platform, avg_client_value_cents, value_source, estimate_approved")
    .eq("id", siteId)
    .maybeSingle();
  return (data as SiteDetail | null) ?? null;
}

export const tagUrl = (key: string) => `${process.env.NEXT_PUBLIC_TAG_URL ?? "https://tag.sigmere.com"}/s/${key}.js`;
export const snippetFor = (key: string) => `<script async src="${tagUrl(key)}"></script>`;
