"use server";
import { revalidatePath } from "next/cache";
import { supabaseServer } from "@hntn/core/supabase/server";

export type Decision = "approve" | "skip" | "snooze" | "reopen";

/**
 * Decide on a drafted recommendation. Approving records the owner's OK in the change log; it does NOT
 * apply anything to an ad account (that needs the AI-changes phase and its own approval step).
 * "reopen" undoes an approval, skip or snooze.
 */
export async function decideRecommendation(siteId: string, id: string, decision: Decision): Promise<{ ok: boolean; error?: string }> {
  const db = await supabaseServer();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return { ok: false, error: "Please sign in again." };
  const { data: rec } = await db.from("recommendations").select("id, title, status, kind").eq("id", id).eq("site_id", siteId).maybeSingle();
  if (!rec) return { ok: false, error: "That recommendation is gone." };
  const now = new Date().toISOString();
  const next =
    decision === "approve" ? { status: "approved", decided_by: user.id, decided_at: now, snooze_until: null }
    : decision === "skip" ? { status: "skipped", decided_by: user.id, decided_at: now, snooze_until: null }
    : decision === "snooze" ? { status: "snoozed", decided_by: user.id, decided_at: now, snooze_until: new Date(Date.now() + 30 * 86_400_000).toISOString() }
    : { status: "open", decided_by: null, decided_at: null, snooze_until: null };
  if (decision === "reopen" && rec.status === "applied") return { ok: false, error: "This one was already applied; undo it from History." };
  const { error } = await db.from("recommendations").update(next).eq("id", id).eq("site_id", siteId);
  if (error) return { ok: false, error: "Couldn't save. You may not have edit access." };
  const title = String(rec.title).slice(0, 200);
  const summary =
    decision === "approve" ? `Approved: ${title}. Not applied to the ad account yet.`
    : decision === "skip" ? `Skipped: ${title}.`
    : decision === "snooze" ? `Snoozed for 30 days: ${title}.`
    : `Reopened: ${title}.`;
  if (decision === "reopen") {
    await db.from("changes").update({ undone_at: now }).eq("site_id", siteId).eq("kind", "recommendation").is("undone_at", null).contains("after", { recommendation_id: id });
  } else {
    await db.from("changes").insert({ site_id: siteId, actor: "user", approved_by: user.id, kind: "recommendation", summary: summary.slice(0, 280), before: { status: rec.status }, after: { status: next.status, recommendation_id: id } });
  }
  revalidatePath(`/${siteId}/fix-list`);
  revalidatePath(`/${siteId}/fix-list/rec/${id}`);
  return { ok: true };
}
