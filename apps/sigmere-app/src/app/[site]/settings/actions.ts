"use server";
import { revalidatePath } from "next/cache";
import { supabaseServer } from "@hntn/core/supabase/server";
import { SPEND_PLATFORMS } from "@hntn/sigmere";

export interface FormState {
  ok: boolean | null;
  message: string;
}

/** Monthly ad spend typed in by the owner (used until ad accounts are connected). */
export async function saveSpend(siteId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const month = String(form.get("month") ?? "");
  if (!/^\d{4}-\d{2}-01$/.test(month)) return { ok: false, message: "Pick a month." };
  const db = await supabaseServer();
  const { data: auth } = await db.auth.getUser();
  const rows: { site_id: string; month: string; platform: string; amount_cents: number; entered_by: string | null }[] = [];
  for (const p of SPEND_PLATFORMS) {
    const raw = String(form.get(p.key) ?? "").replace(/[$,\s]/g, "");
    if (raw === "") continue; // empty = leave as it was
    const v = Number(raw);
    if (!Number.isFinite(v) || v < 0 || v > 10_000_000) return { ok: false, message: `${p.label}: enter dollars, like 1500.` };
    rows.push({ site_id: siteId, month, platform: p.key, amount_cents: Math.round(v * 100), entered_by: auth.user?.id ?? null });
  }
  if (rows.length) {
    const { error } = await db.from("manual_spend").upsert(rows, { onConflict: "site_id,month,platform" });
    if (error) return { ok: false, message: "Couldn't save. You may not have edit access." };
  }
  revalidatePath(`/${siteId}`, "layout");
  return { ok: true, message: "Saved. Cost per lead and per booked job now use it." };
}

/** Other domains the business owns (booking tool, second site): visits that cross between them stay one journey. */
export async function saveCrossDomains(siteId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const list = String(form.get("domains") ?? "")
    .split(/[\s,]+/)
    .map((d) => d.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/^www\./, ""))
    .filter(Boolean);
  const bad = list.find((d) => !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d));
  if (bad) return { ok: false, message: `“${bad}” doesn't look like a domain.` };
  const db = await supabaseServer();
  const { error } = await db.from("sites").update({ cross_domains: [...new Set(list)].slice(0, 20) }).eq("id", siteId);
  if (error) return { ok: false, message: "Couldn't save. You may not have edit access." };
  revalidatePath(`/${siteId}/settings`);
  return { ok: true, message: "Saved. The tag picks this up within 5 minutes." };
}

const DOMAIN = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;
const cleanDomain = (d: string) => d.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/[/?#].*$/, "").replace(/:\d+$/, "").replace(/^www\./, "");

/**
 * Allowed domains for this site key: the main site, landing-page domains and subdomains, booking and shop
 * domains. Subdomains of a listed domain are included. The tag ignores everything else (it goes to the
 * "Unverified domain" queue instead).
 */
export async function saveAllowedDomains(siteId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const list = String(form.get("domains") ?? "").split(/[\s,]+/).map(cleanDomain).filter(Boolean);
  const bad = list.find((d) => !DOMAIN.test(d));
  if (bad) return { ok: false, message: `“${bad}” doesn't look like a domain.` };
  const db = await supabaseServer();
  const { data: site } = await db.from("sites").select("domain").eq("id", siteId).maybeSingle();
  if (!site) return { ok: false, message: "Couldn't find this site." };
  const main = cleanDomain(site.domain as string);
  const next = [...new Set([main, `www.${main}`, ...list])].slice(0, 30);
  const { error } = await db.from("sites").update({ allowed_origins: next }).eq("id", siteId);
  if (error) return { ok: false, message: "Couldn't save. You may not have edit access." };
  revalidatePath(`/${siteId}/settings`);
  return { ok: true, message: "Saved. The tag uses the new list within a minute." };
}

/** Add or ignore a hostname from the "Unverified domain" queue. The database checks edit rights. */
export async function decideDomain(siteId: string, host: string, approve: boolean): Promise<FormState> {
  const db = await supabaseServer();
  const { error } = await db.rpc("decide_unverified_domain", { p_site: siteId, p_host: host, p_approve: approve });
  if (error) return { ok: false, message: error.code === "42501" ? "You don't have edit access to this site." : "Couldn't update it." };
  revalidatePath(`/${siteId}/settings`);
  return { ok: true, message: approve ? `Added ${host}. Visits from it count from now on.` : `Ignored ${host}.` };
}

/** The business owner takes the workspace back from its agency. The database checks it's the owner. */
export async function leaveAgency(siteId: string): Promise<{ ok: boolean; message: string }> {
  const db = await supabaseServer();
  const { data: site } = await db.from("sites").select("workspace_id").eq("id", siteId).maybeSingle();
  if (!site) return { ok: false, message: "Not found." };
  const { error } = await db.rpc("detach_from_agency", { p_ws: site.workspace_id });
  if (error) return { ok: false, message: "Only this business's owner can do this." };
  revalidatePath(`/${siteId}`, "layout");
  return { ok: true, message: "Done. The agency's team no longer has access." };
}
