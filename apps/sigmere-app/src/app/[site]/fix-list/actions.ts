"use server";
import { revalidatePath } from "next/cache";
import { supabaseServer } from "@hntn/core/supabase/server";
import { supabaseAdmin } from "@hntn/core/supabase/admin";
import { planHash, type AppliedOp, type Plan } from "@hntn/sigmere";
import { siteDetail } from "@/lib/site-detail";
import { areasData } from "@/lib/areas";
import { adsFor, type AdsConfig } from "@/lib/loop/google";
import { applyPlan, dryRun, planAreaShift, undoApplied } from "@/lib/loop/apply-areas";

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

// ---------------------------------------------------------------------------
// Applying an approved Area map change in Google Ads: dry run → confirm → (undo).
// Workspace owner/admin only. Each step is a separate click; nothing runs on its own.
// ---------------------------------------------------------------------------
const CHECK_TTL_MS = 30 * 60_000;
export interface ApplyCheck { at: string; hash: string; ops: { kind: string; label: string }[]; skipped: Plan["skipped"]; error?: string }

async function adminGuard(siteId: string, id: string) {
  const site = await siteDetail(siteId);
  if (!site) return { error: "No such site." } as const;
  const db = await supabaseServer();
  const [{ data: ok }, { data: { user } }] = await Promise.all([db.rpc("can_admin", { ws: site.workspace_id }), db.auth.getUser()]);
  if (!ok || !user) return { error: "Only the workspace owner or an admin can change the ad account." } as const;
  const admin = supabaseAdmin();
  const [{ data: rec }, { data: conn }] = await Promise.all([
    admin.from("recommendations").select("id, kind, title, status, payload").eq("site_id", siteId).eq("id", id).maybeSingle(),
    admin.from("connections").select("id, status, config").eq("site_id", siteId).eq("provider", "google_ads").maybeSingle(),
  ]);
  if (!rec || !String(rec.kind).startsWith("area_shift")) return { error: "That recommendation is gone." } as const;
  const cfg = (conn?.config ?? {}) as AdsConfig;
  if (!conn || conn.status !== "active" || !cfg.customer_id) return { error: "Connect Google Ads and pick the account first (Settings › Connections)." } as const;
  return { site, user, admin, rec, conn: { id: conn.id as string, cfg } } as const;
}
const errText = (e: unknown) => ((e as Error)?.message || "Google Ads said no.").slice(0, 300);

/** Step 1: build the exact changes and have Google check them (validateOnly). Changes nothing. */
export async function checkInGoogleAds(siteId: string, id: string): Promise<{ ok: boolean; error?: string; check?: ApplyCheck }> {
  const g = await adminGuard(siteId, id);
  if ("error" in g) return { ok: false, error: g.error };
  if (g.rec.status !== "approved") return { ok: false, error: "Approve it first." };
  const payload = (g.rec.payload ?? {}) as Record<string, unknown>;
  // the numbers behind it must still hold: enough located customers to judge areas
  const rng = (payload.range ?? null) as { from: string; to: string } | null;
  if (rng) {
    const from = new Date(rng.from); const to = new Date(rng.to);
    const days = Math.max(1, Math.round((to.getTime() - from.getTime()) / 86_400_000));
    const fresh = await areasData(g.site, { from, to, days, prevFrom: from, prevTo: from, compare: false }, {}, { drops: false }).catch(() => null);
    if (!fresh?.report.ready) return { ok: false, error: "There aren't enough customers on the map to trust this change any more, so it won't be applied." };
  }
  let check: ApplyCheck;
  try {
    const { ads } = await adsFor(g.admin, g.conn.id);
    const plan = await planAreaShift(g.admin, ads, g.conn.cfg, siteId, payload as never);
    let error: string | undefined;
    try { await dryRun(ads, g.conn.cfg, plan); } catch (e) { error = errText(e); }
    check = { at: new Date().toISOString(), hash: planHash(plan), ops: plan.ops.map((o) => ({ kind: o.kind, label: o.label })), skipped: plan.skipped, ...(error ? { error } : {}) };
  } catch (e) { return { ok: false, error: errText(e) }; }
  await g.admin.from("recommendations").update({ payload: { ...payload, check } }).eq("id", id);
  revalidatePath(`/${siteId}/fix-list/rec/${id}`);
  return { ok: true, check };
}

/** Step 2: apply exactly what the dry run checked (same fingerprint, checked in the last 30 minutes). All or nothing. */
export async function applyInGoogleAds(siteId: string, id: string, hash: string): Promise<{ ok: boolean; error?: string }> {
  const g = await adminGuard(siteId, id);
  if ("error" in g) return { ok: false, error: g.error };
  const payload = (g.rec.payload ?? {}) as Record<string, unknown> & { check?: ApplyCheck };
  const check = payload.check;
  if (g.rec.status !== "approved" || !check || check.error || check.hash !== hash || Date.now() - new Date(check.at).getTime() > CHECK_TTL_MS) {
    return { ok: false, error: "Run the check with Google again first (it's only good for 30 minutes)." };
  }
  // claim it, so a double click can't apply twice
  const { data: claimed } = await g.admin.from("recommendations").update({ status: "applied" }).eq("id", id).eq("status", "approved").select("id");
  if (!claimed?.length) return { ok: false, error: "Someone already applied this." };
  try {
    const { ads } = await adsFor(g.admin, g.conn.id);
    const plan = await planAreaShift(g.admin, ads, g.conn.cfg, siteId, payload as never);
    if (planHash(plan) !== hash) throw new Error("The account changed since the check. Run the check again.");
    if (!plan.ops.length) throw new Error("Nothing left to change.");
    const applied = await applyPlan(ads, g.conn.cfg, plan);
    const at = new Date().toISOString();
    const { data: change } = await g.admin.from("changes").insert({
      site_id: siteId, actor: "user", approved_by: g.user.id, kind: "google_ads_locations",
      summary: `Applied ${applied.length} location change${applied.length === 1 ? "" : "s"} in Google Ads: ${String(g.rec.title)}`.slice(0, 280),
      before: { ops: applied.map((a) => ({ label: a.label, resourceName: a.resourceName, before: a.before ?? null })) },
      after: { recommendation_id: id, ops: applied },
      external_op_id: applied.map((a) => a.resourceName).join(",").slice(0, 500),
    }).select("id").single();
    await g.admin.from("recommendations").update({ payload: { ...payload, applied: { at, by: g.user.id, ops: applied, change_id: change?.id ?? null } }, decided_at: at }).eq("id", id);
  } catch (e) {
    await g.admin.from("recommendations").update({ status: "approved" }).eq("id", id).eq("status", "applied");
    return { ok: false, error: errText(e) };
  }
  revalidatePath(`/${siteId}/fix-list`);
  revalidatePath(`/${siteId}/fix-list/rec/${id}`);
  return { ok: true };
}

/** Undo: remove the exclusions that were added and restore old bid adjustments. */
export async function undoInGoogleAds(siteId: string, id: string): Promise<{ ok: boolean; error?: string }> {
  const g = await adminGuard(siteId, id);
  if ("error" in g) return { ok: false, error: g.error };
  const payload = (g.rec.payload ?? {}) as Record<string, unknown> & { applied?: { ops: AppliedOp[]; change_id?: string | null } };
  if (g.rec.status !== "applied" || !payload.applied?.ops?.length) return { ok: false, error: "Nothing to undo." };
  try {
    const { ads } = await adsFor(g.admin, g.conn.id);
    await undoApplied(ads, g.conn.cfg, payload.applied.ops);
  } catch (e) { return { ok: false, error: errText(e) }; }
  const now = new Date().toISOString();
  await g.admin.from("recommendations").update({ status: "undone", payload: { ...payload, undone: { at: now, by: g.user.id } } }).eq("id", id);
  if (payload.applied.change_id) await g.admin.from("changes").update({ undone_at: now }).eq("id", payload.applied.change_id);
  await g.admin.from("changes").insert({ site_id: siteId, actor: "user", approved_by: g.user.id, kind: "google_ads_locations", summary: `Undid ${payload.applied.ops.length} location change${payload.applied.ops.length === 1 ? "" : "s"} in Google Ads.`, after: { recommendation_id: id, undo: true } });
  revalidatePath(`/${siteId}/fix-list`);
  revalidatePath(`/${siteId}/fix-list/rec/${id}`);
  return { ok: true };
}
