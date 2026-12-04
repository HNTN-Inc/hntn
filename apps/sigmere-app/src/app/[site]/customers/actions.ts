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
