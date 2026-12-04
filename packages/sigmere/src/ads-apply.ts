/**
 * Turns an approved Area map recommendation into Google Ads location changes, safely.
 *
 * Rules (nothing widens who sees the ads):
 * - Cut      → add the postal area as an EXCLUDED location on each campaign that spent there.
 * - Reduce / Boost → change the bid adjustment, only where Google uses it (manual CPC bidding) and only
 *              on a postal area the campaign already targets on its own. Otherwise skipped, with why.
 * - Untapped → never applied automatically: adding a location widens targeting.
 * Every applied operation has its exact undo (remove what was added, restore the old bid adjustment).
 */

export interface PlanChange { code: string; action: string; gap_pts: number }
export interface CampaignInfo { id: string; name: string; status: string; channel: string; bidding: string }
export interface LocCriterion { campaignId: string; resourceName: string; geo: string; negative: boolean; bidModifier: number | null }

export type PlanOp =
  | { kind: "exclude"; code: string; campaignId: string; campaignName: string; geo: string; label: string }
  | { kind: "bid"; code: string; campaignId: string; campaignName: string; resourceName: string; before: number; after: number; label: string };
export interface Skip { code: string; campaignName: string | null; why: string }
export interface Plan { ops: PlanOp[]; skipped: Skip[] }

export const MAX_OPS = 50;
const BID_OK = new Set(["MANUAL_CPC", "ENHANCED_CPC"]);
const pctFor = (c: PlanChange) => (c.action === "reduce" ? -Math.min(50, Math.round(c.gap_pts * 5)) : Math.min(30, Math.round(-c.gap_pts * 3)));
const round2 = (n: number) => Math.round(n * 100) / 100;

export function buildPlan(input: {
  changes: PlanChange[];
  /** campaigns that spent in each postal area, most spend first */
  campaignsByCode: Map<string, string[]>;
  campaigns: Map<string, CampaignInfo>;
  criteria: LocCriterion[];
  /** postal area code → geoTargetConstants/NNN */
  geo: Map<string, string>;
}): Plan {
  const ops: PlanOp[] = [];
  const skipped: Skip[] = [];
  for (const c of input.changes) {
    if (c.action === "untapped") { skipped.push({ code: c.code, campaignName: null, why: "Adding an area widens who sees your ads, so Sigmere never does it for you. Add it in Google Ads if you want it." }); continue; }
    if (c.action === "hold") continue;
    const geo = input.geo.get(c.code);
    if (!geo) { skipped.push({ code: c.code, campaignName: null, why: "Google Ads has no postal-code target for this area." }); continue; }
    const ids = input.campaignsByCode.get(c.code) ?? [];
    if (!ids.length) { skipped.push({ code: c.code, campaignName: null, why: "No Google Ads campaign spent here in this period." }); continue; }
    for (const id of ids) {
      const camp = input.campaigns.get(id);
      if (!camp || camp.status === "REMOVED") { skipped.push({ code: c.code, campaignName: camp?.name ?? null, why: "The campaign was removed." }); continue; }
      const mine = input.criteria.filter((x) => x.campaignId === id && x.geo === geo);
      if (c.action === "cut") {
        if (mine.some((x) => x.negative)) { skipped.push({ code: c.code, campaignName: camp.name, why: "Already excluded." }); continue; }
        ops.push({ kind: "exclude", code: c.code, campaignId: id, campaignName: camp.name, geo, label: `Exclude ${c.code} from “${camp.name}”` });
        continue;
      }
      // reduce / boost
      if (!BID_OK.has(camp.bidding)) { skipped.push({ code: c.code, campaignName: camp.name, why: "This campaign uses automated bidding, which ignores location bid adjustments. Leave it, or exclude the area instead." }); continue; }
      const target = mine.find((x) => !x.negative);
      if (!target) { skipped.push({ code: c.code, campaignName: camp.name, why: "This area isn't a separate target in the campaign, so Google can't adjust its bid. Add it as a target in Google Ads first." }); continue; }
      // Google reports "no adjustment" as 0 (or leaves it out): that means ×1.0, never a real 0
      const before = target.bidModifier && target.bidModifier > 0 ? target.bidModifier : 1;
      const pct = pctFor(c);
      if (!pct) continue;
      const after = Math.min(10, Math.max(0.1, round2(before * (1 + pct / 100))));
      if (after === before) continue;
      ops.push({ kind: "bid", code: c.code, campaignId: id, campaignName: camp.name, resourceName: target.resourceName, before, after, label: `${pct < 0 ? "Lower" : "Raise"} the bid for ${c.code} in “${camp.name}” from ${fmtMod(before)} to ${fmtMod(after)}` });
    }
  }
  if (ops.length > MAX_OPS) {
    for (const o of ops.slice(MAX_OPS)) skipped.push({ code: o.code, campaignName: o.campaignName, why: `Over ${MAX_OPS} changes in one go; apply again after this batch.` });
    ops.length = MAX_OPS;
  }
  return { ops, skipped };
}

/** "+0%", "−20%", "+15%" */
export function fmtMod(m: number): string {
  const p = Math.round((m - 1) * 100);
  return `${p < 0 ? "−" : "+"}${Math.abs(p)}%`;
}

/** Google Ads campaignCriteria:mutate operations for a plan. */
export function planOperations(customerId: string, plan: Plan) {
  return plan.ops.map((o) =>
    o.kind === "exclude"
      ? { create: { campaign: `customers/${customerId}/campaigns/${o.campaignId}`, negative: true, location: { geoTargetConstant: o.geo } } }
      : { update: { resourceName: o.resourceName, bidModifier: o.after }, updateMask: "bidModifier" },
  );
}

/** A stable fingerprint, so "Apply" runs exactly what the dry run checked. */
export function planHash(plan: Plan): string {
  const s = plan.ops.map((o) => (o.kind === "exclude" ? `x|${o.campaignId}|${o.geo}` : `b|${o.resourceName}|${o.before}|${o.after}`)).sort().join(";");
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16);
}

export interface AppliedOp { kind: "exclude" | "bid"; label: string; resourceName: string; before?: number; after?: number }

/** The exact undo for what was applied: remove added exclusions, restore old bid adjustments. */
export function undoOperations(applied: AppliedOp[]) {
  return applied.map((a) =>
    a.kind === "exclude" ? { remove: a.resourceName } : { update: { resourceName: a.resourceName, bidModifier: a.before ?? 1 }, updateMask: "bidModifier" },
  );
}
