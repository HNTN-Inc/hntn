"use server";
import { supabaseAdmin } from "@hntn/core/supabase/admin";
import { sha256Hex } from "@hntn/sigmere";

export type AnswerResult = { ok: boolean; message: string };

/**
 * The owner's one-tap answer. Public (the email link is the key): the token is looked up by its hash,
 * works once per lead, and only sets that one lead's outcome. The amount, if given, is real revenue.
 */
export async function answer(token: string, _prev: AnswerResult | null, form: FormData): Promise<AnswerResult> {
  const a = String(form.get("a") ?? "");
  if (!["booked", "won", "not_a_fit"].includes(a)) return { ok: false, message: "Pick an answer." };
  let cents: number | null = null;
  const dollars = String(form.get("amount") ?? "").replace(/[$,\s]/g, "");
  if (a === "won" && dollars) {
    const v = Number(dollars);
    if (!Number.isFinite(v) || v < 0 || v > 10_000_000) return { ok: false, message: "Enter an amount in dollars, like 450." };
    cents = Math.round(v * 100);
  }
  const admin = supabaseAdmin();
  const { data: ask } = await admin.from("outcome_asks").select("id, site_id, lead_id, answered_at").eq("token_sha256", await sha256Hex(token)).maybeSingle();
  if (!ask) return { ok: false, message: "This link has expired. Use the latest email, or open the lead in Sigmere." };
  if (ask.answered_at) return { ok: true, message: "Already answered. Thanks!" };
  const now = new Date().toISOString();
  const status = a === "not_a_fit" ? "lost" : a;
  await admin.from("leads").update({ status, outcome_source: "owner", outcome_at: now, value_cents: a === "won" ? cents : null, value_state: null }).eq("id", ask.lead_id);
  await admin.from("outcomes").insert({ lead_id: ask.lead_id, site_id: ask.site_id, stage: status, value_cents: cents, source: "owner" });
  await admin.from("outcome_asks").update({ answered_at: now, answer: a }).eq("id", ask.id);
  return { ok: true, message: a === "won" ? "Saved as won. Thanks!" : a === "booked" ? "Saved as booked. Thanks!" : "Saved as not a fit. Thanks!" };
}
