import "server-only";
import { supabaseAdmin } from "@hntn/core/supabase/admin";
import type { SiteForIngest } from "@hntn/sigmere";

export interface TagSite extends SiteForIngest {
  status: string;
  consent_settings: Record<string, unknown>;
}

// Per-instance cache: a busy site does one lookup a minute, not one per beacon.
const cache = new Map<string, { at: number; site: TagSite | null }>();
const TTL = 60_000;

export async function siteByKey(key: string): Promise<TagSite | null> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.site;
  const { data, error } = await supabaseAdmin()
    .from("sites")
    .select("id, domain, allowed_origins, cross_domains, excluded_paths, test_mode, status, consent_settings")
    .eq("site_key", key)
    .maybeSingle();
  if (error) throw new Error(`site lookup failed: ${error.message}`);
  const site = (data as TagSite | null) ?? null;
  if (site && site.status === "paused") return null;
  if (cache.size > 5000) cache.clear();
  cache.set(key, { at: Date.now(), site });
  return site;
}
