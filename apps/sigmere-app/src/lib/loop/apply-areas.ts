import "server-only";
import type { SupabaseClient } from "./types";
import { buildPlan, planOperations, undoOperations, type AppliedOp, type CampaignInfo, type LocCriterion, type Plan, type PlanChange } from "@hntn/sigmere";
import { digits, type GoogleAds } from "@hntn/sigmere/google-ads";
import type { AdsConfig } from "./google";

const ids = (xs: string[]) => xs.filter((x) => /^\d+$/.test(x)).join(", ");
const quote = (xs: string[]) => xs.filter((x) => /^[A-Z0-9]{3}$/.test(x)).map((x) => `'${x}'`).join(", ");

/** Reads what the plan needs from the account (read-only) and from synced spend, then builds the plan. */
export async function planAreaShift(admin: SupabaseClient, ads: GoogleAds, cfg: AdsConfig, siteId: string, payload: { changes?: PlanChange[]; range?: { from: string; to: string } }): Promise<Plan> {
  const changes = (payload.changes ?? []).filter((c) => /^[A-Z]\d[A-Z]$/.test(c.code));
  if (!changes.length) return { ops: [], skipped: [] };
  const cid = digits(cfg.customer_id ?? "");
  const login = cfg.login_customer_id ?? null;
  const codes = [...new Set(changes.map((c) => c.code))];
  const from = (payload.range?.from ?? new Date(Date.now() - 30 * 86_400_000).toISOString()).slice(0, 10);
  const to = (payload.range?.to ?? new Date().toISOString()).slice(0, 10);

  const { data: spend } = await admin.from("geo_spend_daily").select("campaign_id, geo_code, spend_cents")
    .eq("site_id", siteId).eq("platform", "google_ads").eq("geo_level", "fsa").gte("date", from).lte("date", to).in("geo_code", codes);
  const sum = new Map<string, Map<string, number>>();
  for (const r of (spend ?? []) as { campaign_id: string; geo_code: string; spend_cents: number }[]) {
    const m = sum.get(r.geo_code.toUpperCase()) ?? new Map<string, number>();
    m.set(r.campaign_id, (m.get(r.campaign_id) ?? 0) + Number(r.spend_cents));
    sum.set(r.geo_code.toUpperCase(), m);
  }
  const campaignsByCode = new Map([...sum].map(([code, m]) => [code, [...m].filter(([, c]) => c > 0).sort((a, b) => b[1] - a[1]).map(([id]) => id)]));
  const campIds = [...new Set([...campaignsByCode.values()].flat())];

  const [camps, crit, geos] = await Promise.all([
    campIds.length
      ? ads.searchAs<{ campaign: { id: string; name: string; status: string; advertisingChannelType: string; biddingStrategyType: string } }>(cid, login,
          `SELECT campaign.id, campaign.name, campaign.status, campaign.advertising_channel_type, campaign.bidding_strategy_type FROM campaign WHERE campaign.id IN (${ids(campIds)})`)
      : Promise.resolve([]),
    campIds.length
      ? ads.searchAs<{ campaign: { id: string }; campaignCriterion: { resourceName: string; negative?: boolean; bidModifier?: number; location?: { geoTargetConstant?: string } } }>(cid, login,
          `SELECT campaign.id, campaign_criterion.resource_name, campaign_criterion.negative, campaign_criterion.bid_modifier, campaign_criterion.location.geo_target_constant FROM campaign_criterion WHERE campaign_criterion.type = 'LOCATION' AND campaign.id IN (${ids(campIds)})`)
      : Promise.resolve([]),
    ads.searchAs<{ geoTargetConstant: { resourceName: string; name: string } }>(cid, login,
      `SELECT geo_target_constant.resource_name, geo_target_constant.name FROM geo_target_constant WHERE geo_target_constant.country_code = 'CA' AND geo_target_constant.target_type = 'Postal Code' AND geo_target_constant.status = 'ENABLED' AND geo_target_constant.name IN (${quote(codes)})`),
  ]);
  const campaigns = new Map<string, CampaignInfo>(camps.map((c) => [String(c.campaign.id), { id: String(c.campaign.id), name: c.campaign.name, status: c.campaign.status, channel: c.campaign.advertisingChannelType, bidding: c.campaign.biddingStrategyType }]));
  const criteria: LocCriterion[] = crit.filter((c) => c.campaignCriterion.location?.geoTargetConstant).map((c) => ({
    campaignId: String(c.campaign.id), resourceName: c.campaignCriterion.resourceName, geo: c.campaignCriterion.location!.geoTargetConstant!,
    negative: !!c.campaignCriterion.negative, bidModifier: c.campaignCriterion.bidModifier ?? null,
  }));
  const geo = new Map(geos.map((g) => [g.geoTargetConstant.name.toUpperCase(), g.geoTargetConstant.resourceName]));
  return buildPlan({ changes, campaignsByCode, campaigns, criteria, geo });
}

/** Google checks every operation without changing anything (validateOnly). */
export async function dryRun(ads: GoogleAds, cfg: AdsConfig, plan: Plan): Promise<void> {
  if (!plan.ops.length) return;
  await ads.mutateAs(digits(cfg.customer_id!), cfg.login_customer_id ?? null, "/campaignCriteria:mutate", { operations: planOperations(digits(cfg.customer_id!), plan), validateOnly: true });
}

/** Applies the plan (all or nothing) and returns what to undo. */
export async function applyPlan(ads: GoogleAds, cfg: AdsConfig, plan: Plan): Promise<AppliedOp[]> {
  const r = await ads.mutateAs<{ results?: { resourceName?: string }[] }>(digits(cfg.customer_id!), cfg.login_customer_id ?? null, "/campaignCriteria:mutate", { operations: planOperations(digits(cfg.customer_id!), plan) });
  return plan.ops.map((o, i) => ({
    kind: o.kind, label: o.label, resourceName: o.kind === "bid" ? o.resourceName : r.results?.[i]?.resourceName ?? "",
    ...(o.kind === "bid" ? { before: o.before, after: o.after } : {}),
  }));
}

export async function undoApplied(ads: GoogleAds, cfg: AdsConfig, applied: AppliedOp[]): Promise<void> {
  const ops = undoOperations(applied.filter((a) => a.resourceName));
  if (ops.length) await ads.mutateAs(digits(cfg.customer_id!), cfg.login_customer_id ?? null, "/campaignCriteria:mutate", { operations: ops });
}
