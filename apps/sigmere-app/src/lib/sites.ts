import { supabaseServer } from "@hntn/core/supabase/server";

export interface SiteRow {
  id: string;
  workspace_id: string;
  domain: string;
  site_key: string;
  status: "waiting_for_tag" | "live" | "silent" | "paused";
  industry: string | null;
  city: string | null;
  last_heartbeat_at: string | null;
  onboarded_at: string | null;
  platform: string | null;
  accuracy_state: "checking" | "accurate" | "degraded";
}

/** Sites the signed-in user can see. RLS does the filtering. */
export async function mySites(): Promise<SiteRow[]> {
  const db = await supabaseServer();
  const { data, error } = await db
    .from("sites")
    .select("id, workspace_id, domain, site_key, status, industry, city, last_heartbeat_at, onboarded_at, platform, accuracy_state")
    .order("created_at", { ascending: true });
  if (error) throw error;
  return (data ?? []) as SiteRow[];
}
