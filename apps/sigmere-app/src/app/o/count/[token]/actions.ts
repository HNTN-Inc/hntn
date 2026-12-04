"use server";
import { supabaseAdmin } from "@hntn/core/supabase/admin";
import { sha256Hex } from "@hntn/sigmere";

export type CountResult = { ok: boolean; message: string };

/** The owner's weekly total. Public (the email link is the key), looked up by hash, answered once. */
export async function answerCount(token: string, _prev: CountResult | null, form: FormData): Promise<CountResult> {
  const raw = String(form.get("n") ?? "").trim();
  const n = Number(raw);
  if (!/^\d{1,4}$/.test(raw) || !Number.isInteger(n)) return { ok: false, message: "Enter a whole number, like 6." };
  const admin = supabaseAdmin();
  const { data: row } = await admin.from("owner_counts").select("site_id, week_start, answered_at").eq("token_sha256", await sha256Hex(token)).maybeSingle();
  if (!row) return { ok: false, message: "This link has expired." };
  if (row.answered_at) return { ok: true, message: "Already answered. Thanks!" };
  await admin.from("owner_counts").update({ said: n, answered_at: new Date().toISOString() }).eq("site_id", row.site_id).eq("week_start", row.week_start);
  return { ok: true, message: "Saved. Thanks! This checks Sigmere's count against yours." };
}
