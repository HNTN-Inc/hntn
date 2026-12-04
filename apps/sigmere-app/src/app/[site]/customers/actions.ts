"use server";
import { revalidatePath } from "next/cache";
import { supabaseServer } from "@hntn/core/supabase/server";

export type Outcome = "booked" | "showed" | "won" | "lost" | "new";

/**
 * The owner marks what happened to a lead. Runs as the signed-in user, so RLS decides who may.
 * "Won $" with an amount is real revenue (outcome_source = owner). If the owner approved sending results
 * to Google Ads, the next loop run (≤15 min) uploads the new stage; changed amounts are restated.
 */
export async function setOutcome(siteId: string, leadId: string, outcome: Outcome, dollars?: string): Promise<{ ok: boolean; error?: string }> {
  const db = await supabaseServer();
  let cents: number | null = null;
  if (outcome === "won" && dollars && dollars.trim()) {
    const v = Number(dollars.replace(/[$,\s]/g, ""));
    if (!Number.isFinite(v) || v < 0 || v > 10_000_000) return { ok: false, error: "Enter an amount in dollars, like 450." };
    cents = Math.round(v * 100);
  }
  const now = new Date().toISOString();
  const { error } = await db
    .from("leads")
    .update({
      status: outcome,
      outcome_source: outcome === "new" ? "none" : "owner",
      outcome_at: outcome === "new" ? null : now,
      value_cents: outcome === "won" ? cents : null,
      value_state: null,
    })
    .eq("id", leadId)
    .eq("site_id", siteId);
  if (error) return { ok: false, error: "Couldn't save. You may not have edit access." };
  if (outcome !== "new") {
    await db.from("outcomes").insert({ lead_id: leadId, site_id: siteId, stage: outcome, value_cents: cents, source: "owner" });
  }
  revalidatePath(`/${siteId}/customers`);
  return { ok: true };
}

/** Mark or unmark spam. A spam lead leaves every count; if it was already sent to Google Ads, the next loop run retracts it. */
export async function setSpam(siteId: string, leadId: string, spam: boolean): Promise<{ ok: boolean }> {
  const db = await supabaseServer();
  const { error } = await db.from("leads").update({ is_spam: spam, spam_reason: spam ? "marked by owner" : null }).eq("id", leadId).eq("site_id", siteId);
  revalidatePath(`/${siteId}/customers`);
  return { ok: !error };
}

const OFFLINE = ["walk_in", "referral", "repeat", "phone", "other"];

/**
 * Add a customer who came in offline (walk-in, referral...) so their journey and the totals are complete.
 * Minimal on purpose: source, date, outcome, optional name/value/postal code. Not a contact record.
 */
export async function addOfflineCustomer(siteId: string, form: { source: string; name?: string; date: string; status: string; dollars?: string; postal?: string }): Promise<{ ok: boolean; id?: string; error?: string }> {
  if (!OFFLINE.includes(form.source)) return { ok: false, error: "Pick where they came from." };
  if (!["new", "booked", "showed", "won"].includes(form.status)) return { ok: false, error: "Pick what happened." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.date)) return { ok: false, error: "Pick a date." };
  let cents: number | null = null;
  if (form.status === "won" && form.dollars && form.dollars.trim()) {
    const v = Number(form.dollars.replace(/[$,\s]/g, ""));
    if (!Number.isFinite(v) || v < 0 || v > 10_000_000) return { ok: false, error: "Enter an amount in dollars, like 450." };
    cents = Math.round(v * 100);
  }
  const db = await supabaseServer();
  const { data, error } = await db.rpc("add_offline_customer", {
    p_site: siteId, p_source: form.source, p_name: form.name?.slice(0, 80) || null, p_on: form.date, p_status: form.status,
    p_value_cents: cents, p_postal: form.postal?.slice(0, 10) || null,
  });
  if (error) return { ok: false, error: error.code === "42501" ? "You need edit access to add customers." : "Couldn't save. Check the date (within the last 2 years)." };
  revalidatePath(`/${siteId}/customers`);
  return { ok: true, id: data as string };
}
