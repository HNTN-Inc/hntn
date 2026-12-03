/**
 * The money loop, as pure functions: which results go to Google Ads, how, and what to take back.
 *
 * Rules (spec 7.4, ground rules 4–6):
 * - Test leads, spam and duplicates are never uploaded. If one was already sent, it is retracted.
 * - Match by click id (gclid / gbraid / wbraid) first; otherwise enhanced conversions with hashed
 *   email/phone, and only when the visitor didn't refuse consent. Nothing to match → skipped, with the reason.
 * - Values: the owner's or the CRM's amount is real and is sent. Estimates are only sent once approved.
 * - Each stage is uploaded once (order id = lead:stage). A changed won amount is restated; a lost/cancelled job retracted.
 */
import { adsDateTime, type UploadStage } from "./google-ads.ts";

export type ClickIdType = "gclid" | "gbraid" | "wbraid";
export type Consent = "granted" | "denied" | "unknown";

export interface LoopLead {
  lead_id: string;
  ts: string;
  is_test: boolean;
  is_spam: boolean;
  dedupe_of: string | null;
  status: string;
  outcome_source: string;
  value_cents: number | null;
  value_state: string | null;
  booked_at: string | null;
  won_at: string | null;
  lost_at: string | null;
  click_id_type: string | null;
  click_id: string | null;
  click_at: string | null;
  email_sha256: string | null;
  phone_sha256: string | null;
  consent: string | null;
}

export interface PriorUpload {
  lead_id: string;
  action: string;
  kind: "upload" | "retract" | "restate";
  status: string;
  value_cents: number | null;
}

export type MatchType = "click_id" | "enhanced" | "none";

export interface PlannedUpload {
  lead_id: string;
  stage: UploadStage;
  kind: "upload";
  order_id: string;
  conversion_at: string;
  outcome_at: string;
  value_cents: number | null;
  value_state: string | null;
  match_type: Exclude<MatchType, "none">;
  click_id_type: ClickIdType | null;
}
export interface PlannedAdjustment {
  lead_id: string;
  stage: UploadStage;
  kind: "retract" | "restate";
  order_id: string;
  value_cents: number | null;
  reason: string;
}
export interface Skipped {
  lead_id: string;
  stage: UploadStage;
  reason: string;
}

export const CLICK_WINDOW_DAYS = 90;
const DAY = 86_400_000;

export const orderId = (leadId: string, stage: UploadStage) => `${leadId}:${stage}`;

/** Is this lead's value real money we may send? */
export function valueIsReal(l: Pick<LoopLead, "value_cents" | "value_state" | "outcome_source">): boolean {
  if (l.value_cents == null) return false;
  if (l.value_state === "local_estimate") return false;
  return l.value_state === "crm" || l.value_state === "owner" || l.outcome_source === "owner" || l.outcome_source === "crm";
}

export function matchFor(l: LoopLead, now: Date): { match: MatchType; click: ClickIdType | null; reason?: string } {
  if (l.consent === "denied") return { match: "none", click: null, reason: "Visitor said no to tracking" };
  const t = l.click_id_type as ClickIdType | null;
  if (l.click_id && t && ["gclid", "gbraid", "wbraid"].includes(t)) {
    const at = l.click_at ? Date.parse(l.click_at) : Date.parse(l.ts);
    if (now.getTime() - at <= CLICK_WINDOW_DAYS * DAY) return { match: "click_id", click: t };
  }
  if (l.email_sha256 || l.phone_sha256) return { match: "enhanced", click: null };
  return { match: "none", click: null, reason: l.click_id ? "Ad click older than 90 days, and no email or phone to match" : "Not from a Google ad click, and no email or phone to match" };
}

function stagesReached(l: LoopLead): { stage: UploadStage; at: string }[] {
  const out: { stage: UploadStage; at: string }[] = [{ stage: "lead", at: l.ts }];
  if (l.booked_at) out.push({ stage: "booked", at: l.booked_at });
  if (l.won_at) out.push({ stage: "won", at: l.won_at });
  return out;
}

export function planLoop(leads: LoopLead[], prior: PriorUpload[], opts: { now: Date; approvedEstimates?: Set<string> }) {
  const uploads: PlannedUpload[] = [];
  const adjustments: PlannedAdjustment[] = [];
  const skipped: Skipped[] = [];
  const key = (lead: string, action: string, kind: string) => `${lead}|${action}|${kind}`;
  const priorBy = new Map<string, PriorUpload[]>();
  for (const p of prior) {
    const k = key(p.lead_id, p.action, p.kind);
    priorBy.set(k, [...(priorBy.get(k) ?? []), p]);
  }
  const sentUpload = (lead: string, stage: string) => (priorBy.get(key(lead, stage, "upload")) ?? []).find((p) => p.status === "sent");
  // "retry" = the whole request failed (network, auth): try again next run. "failed" = Google rejected it: shown, not retried.
  const anyUpload = (lead: string, stage: string) => (priorBy.get(key(lead, stage, "upload")) ?? []).some((p) => p.status !== "retry");
  const retracted = (lead: string, stage: string) => (priorBy.get(key(lead, stage, "retract")) ?? []).some((p) => p.status !== "retry");

  for (const l of leads) {
    const junk = l.is_test ? "test lead" : l.is_spam ? "spam" : l.dedupe_of ? "duplicate" : null;
    const gone = l.status === "lost" && l.lost_at ? "lost or cancelled" : null;

    // Take back anything already sent for a lead that turned out to be junk (or a won job later cancelled).
    for (const stage of ["lead", "booked", "won"] as UploadStage[]) {
      const sent = sentUpload(l.lead_id, stage);
      if (!sent || retracted(l.lead_id, stage)) continue;
      const why = junk ?? (gone && stage !== "lead" ? gone : null);
      if (why) adjustments.push({ lead_id: l.lead_id, stage, kind: "retract", order_id: orderId(l.lead_id, stage), value_cents: null, reason: why });
    }
    if (junk) continue;

    const real = valueIsReal(l);
    const approved = opts.approvedEstimates?.has(l.lead_id) ?? false;
    const wonValue = real || (l.value_state === "local_estimate" && approved) ? l.value_cents : null;

    // A changed won amount is restated (only for values we may send).
    const wonSent = sentUpload(l.lead_id, "won");
    if (wonSent && !gone && wonValue != null && wonSent.value_cents !== wonValue) {
      const lastRestate = (priorBy.get(key(l.lead_id, "won", "restate")) ?? []).filter((p) => p.status !== "retry").at(-1);
      if (!lastRestate || lastRestate.value_cents !== wonValue)
        adjustments.push({ lead_id: l.lead_id, stage: "won", kind: "restate", order_id: orderId(l.lead_id, "won"), value_cents: wonValue, reason: "amount changed" });
    }

    const reached = stagesReached(l).filter((s) => !anyUpload(l.lead_id, s.stage));
    if (!reached.length) continue;
    const m = matchFor(l, opts.now);
    for (const s of reached) {
      if (gone && s.stage !== "lead" && !l.won_at) continue;
      if (m.match === "none") {
        skipped.push({ lead_id: l.lead_id, stage: s.stage, reason: m.reason! });
        continue;
      }
      if (s.stage === "won" && l.value_cents != null && l.value_state === "local_estimate" && !approved) {
        skipped.push({ lead_id: l.lead_id, stage: s.stage, reason: "Estimated value waits for your approval" });
        continue;
      }
      uploads.push({
        lead_id: l.lead_id,
        stage: s.stage,
        kind: "upload",
        order_id: orderId(l.lead_id, s.stage),
        conversion_at: s.at,
        outcome_at: s.at,
        value_cents: s.stage === "won" ? wonValue : null,
        value_state: s.stage === "won" && wonValue != null ? (l.value_state ?? l.outcome_source) : null,
        match_type: m.match,
        click_id_type: m.click,
      });
    }
  }
  return { uploads, adjustments, skipped };
}

// ---------------------------------------------------------------------------
// Google Ads request bodies
// ---------------------------------------------------------------------------
export interface UploadContext {
  actions: Record<UploadStage, string>; // conversion action resource names
  currency: string;
  leads: Map<string, LoopLead>;
}

export function clickConversion(u: PlannedUpload, ctx: UploadContext) {
  const l = ctx.leads.get(u.lead_id)!;
  const c: Record<string, unknown> = {
    conversionAction: ctx.actions[u.stage],
    conversionDateTime: adsDateTime(new Date(u.conversion_at)),
    orderId: u.order_id,
    currencyCode: ctx.currency,
  };
  if (u.value_cents != null) c.conversionValue = u.value_cents / 100;
  if (u.match_type === "click_id" && u.click_id_type) {
    c[u.click_id_type] = l.click_id;
  } else {
    const ids: Record<string, string>[] = [];
    if (l.email_sha256) ids.push({ hashedEmail: l.email_sha256 });
    if (l.phone_sha256) ids.push({ hashedPhoneNumber: l.phone_sha256 });
    c.userIdentifiers = ids;
  }
  if (l.consent === "granted") c.consent = { adUserData: "GRANTED" };
  return c;
}

export function conversionAdjustment(a: PlannedAdjustment, ctx: UploadContext, now: Date) {
  const adj: Record<string, unknown> = {
    conversionAction: ctx.actions[a.stage],
    adjustmentType: a.kind === "retract" ? "RETRACTION" : "RESTATEMENT",
    adjustmentDateTime: adsDateTime(now),
    orderId: a.order_id,
  };
  if (a.kind === "restate") adj.restatementValue = { adjustedValue: (a.value_cents ?? 0) / 100, currencyCode: ctx.currency };
  return adj;
}

/** partialFailureError → message per operation index. */
export function partialFailures(body: unknown): Map<number, string> {
  const out = new Map<number, string>();
  const pf = (body as { partialFailureError?: { details?: { errors?: { message?: string; location?: { fieldPathElements?: { fieldName?: string; index?: number }[] } }[] }[] } })?.partialFailureError;
  for (const d of pf?.details ?? []) {
    for (const e of d.errors ?? []) {
      const idx = e.location?.fieldPathElements?.find((f) => f.fieldName === "conversions" || f.fieldName === "conversion_adjustments" || f.fieldName === "conversionAdjustments")?.index;
      if (idx != null) out.set(idx, e.message ?? "Rejected by Google Ads");
    }
  }
  return out;
}
